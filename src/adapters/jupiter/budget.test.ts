import { describe, expect, it } from 'vitest'
import { fakeClock, settle } from '../../test-clock.ts'
import { createBudget, Priority, RateLimited } from './budget.ts'

/** A fake fetch that answers each URL with `answer(url)` and logs when each call was made. */
function fakeFetch(clock: { now(): number }, answer: (url: string) => Response = () => ok()) {
  const calls: { url: string; at: number }[] = []
  const fetch = async (url: string | URL | Request) => {
    calls.push({ url: String(url), at: clock.now() })
    return answer(String(url))
  }
  return { fetch: fetch as typeof globalThis.fetch, calls }
}

const ok = (headers: Record<string, string> = {}) => new Response('{}', { status: 200, headers })
const START = Date.UTC(2026, 11, 14, 12)

describe('Jupiter budget (ADR 0007)', () => {
  it('spaces calls one per 2.2 s', async () => {
    const clock = fakeClock(START)
    const { fetch, calls } = fakeFetch(clock)
    const budget = createBudget({ fetch, clock })
    for (const url of ['a', 'b', 'c']) void budget.fetch(url, { priority: Priority.bestQuote })
    await clock.advance(10_000)
    expect(calls).toEqual([
      { url: 'a', at: START },
      { url: 'b', at: START + 2200 },
      { url: 'c', at: START + 4400 },
    ])
  })

  it('makes the waiting call with the highest priority next', async () => {
    const clock = fakeClock(START)
    const { fetch, calls } = fakeFetch(clock)
    const budget = createBudget({ fetch, clock })
    void budget.fetch('first', { priority: Priority.prices })
    void budget.fetch('price', { priority: Priority.prices })
    void budget.fetch('alternative', { priority: Priority.alternatives })
    void budget.fetch('search', { priority: Priority.tokenSearch })
    void budget.fetch('quote', { priority: Priority.bestQuote })
    void budget.fetch('review', { priority: Priority.review })
    await clock.advance(20_000)
    expect(calls.map((c) => c.url)).toEqual([
      'first',
      'review',
      'quote',
      'search',
      'alternative',
      'price',
    ])
  })

  it('drops a waiting call whose signal aborts, and never makes it', async () => {
    const clock = fakeClock(START)
    const { fetch, calls } = fakeFetch(clock)
    const budget = createBudget({ fetch, clock })
    const input = new AbortController()
    void budget.fetch('first', { priority: Priority.bestQuote })
    const dropped = budget.fetch('old alternative', {
      priority: Priority.alternatives,
      signal: input.signal,
    })
    void budget.fetch('next', { priority: Priority.prices })
    input.abort()
    await expect(dropped).rejects.toMatchObject({ name: 'AbortError' })
    await clock.advance(10_000)
    expect(calls).toEqual([
      { url: 'first', at: START },
      { url: 'next', at: START + 2200 },
    ])
  })

  it('refuses a call whose signal is already aborted', async () => {
    const clock = fakeClock(START)
    const { fetch, calls } = fakeFetch(clock)
    const budget = createBudget({ fetch, clock })
    const call = budget.fetch('a', { priority: Priority.bestQuote, signal: AbortSignal.abort() })
    await expect(call).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toEqual([])
  })

  it('after a 429, rejects with the reset time and makes no call until then', async () => {
    const clock = fakeClock(START)
    const resetSeconds = START / 1000 + 9
    const { fetch, calls } = fakeFetch(clock, (url) =>
      url === 'limited'
        ? new Response('Too Many Requests', {
            status: 429,
            headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(resetSeconds) },
          })
        : ok(),
    )
    const budget = createBudget({ fetch, clock })
    const limited = budget.fetch('limited', { priority: Priority.bestQuote })
    const rejected = expect(limited).rejects.toEqual(new RateLimited(resetSeconds * 1000))
    await settle()
    await rejected
    void budget.fetch('after', { priority: Priority.bestQuote })
    await clock.advance(20_000)
    expect(calls).toEqual([
      { url: 'limited', at: START },
      { url: 'after', at: resetSeconds * 1000 },
    ])
  })

  it('after a 429 without headers, waits a fallback time', async () => {
    const clock = fakeClock(START)
    const { fetch, calls } = fakeFetch(clock, (url) =>
      url === 'limited' ? new Response('', { status: 429 }) : ok(),
    )
    const budget = createBudget({ fetch, clock })
    await expect(budget.fetch('limited', { priority: Priority.bestQuote })).rejects.toEqual(
      new RateLimited(START + 10_000),
    )
    void budget.fetch('after', { priority: Priority.bestQuote })
    await clock.advance(20_000)
    expect(calls.at(-1)).toEqual({ url: 'after', at: START + 10_000 })
  })

  it('waits for the reset when the headers say no calls remain', async () => {
    const clock = fakeClock(START)
    const resetSeconds = START / 1000 + 6
    const { fetch, calls } = fakeFetch(clock, (url) =>
      url === 'last'
        ? ok({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(resetSeconds) })
        : ok({ 'x-ratelimit-remaining': '5' }),
    )
    const budget = createBudget({ fetch, clock })
    const answer = await budget.fetch('last', { priority: Priority.bestQuote })
    expect(answer.status).toBe(200)
    void budget.fetch('next', { priority: Priority.bestQuote })
    await clock.advance(20_000)
    expect(calls.at(-1)).toEqual({ url: 'next', at: resetSeconds * 1000 })
  })
  it('reads the reset against Jupiter’s Date header, so a skewed clock waits the right time', async () => {
    // The local clock runs an hour ahead of Jupiter's.
    const clock = fakeClock(START + 3_600_000)
    const jupiterNow = START
    const { fetch, calls } = fakeFetch(clock, (url) =>
      url === 'limited'
        ? new Response('', {
            status: 429,
            headers: {
              date: new Date(jupiterNow).toUTCString(),
              'x-ratelimit-reset': String(jupiterNow / 1000 + 9),
            },
          })
        : ok(),
    )
    const budget = createBudget({ fetch, clock })
    await expect(budget.fetch('limited', { priority: Priority.bestQuote })).rejects.toEqual(
      new RateLimited(clock.now() + 9000),
    )
    void budget.fetch('after', { priority: Priority.bestQuote })
    await clock.advance(20_000)
    expect(calls.at(-1)).toEqual({ url: 'after', at: START + 3_600_000 + 9000 })
  })

  it('never holds calls more than 60 s, whatever the reset says', async () => {
    const clock = fakeClock(START)
    const { fetch, calls } = fakeFetch(clock, (url) =>
      url === 'limited'
        ? new Response('', {
            status: 429,
            headers: { 'x-ratelimit-reset': String(START / 1000 + 3 * 3600) },
          })
        : ok(),
    )
    const budget = createBudget({ fetch, clock })
    await expect(budget.fetch('limited', { priority: Priority.bestQuote })).rejects.toEqual(
      new RateLimited(START + 60_000),
    )
    void budget.fetch('after', { priority: Priority.bestQuote })
    await clock.advance(120_000)
    expect(calls.at(-1)).toEqual({ url: 'after', at: START + 60_000 })
  })

  it('waits the fallback time after a 429 whose reset has already passed by the local clock', async () => {
    const clock = fakeClock(START)
    const { fetch } = fakeFetch(
      clock,
      () =>
        new Response('', {
          status: 429,
          headers: { 'x-ratelimit-reset': String(START / 1000 - 3600) },
        }),
    )
    const budget = createBudget({ fetch, clock })
    await expect(budget.fetch('limited', { priority: Priority.bestQuote })).rejects.toEqual(
      new RateLimited(START + 10_000),
    )
  })
})
