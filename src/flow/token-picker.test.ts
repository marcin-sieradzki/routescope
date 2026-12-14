import { describe, expect, it } from 'vitest'
import type { TokenSearchAnswer } from '../model/tokens.ts'
import { LISTED, type Token } from '../model/tokens.ts'
import { fakeClock } from '../test-clock.ts'
import { createTokenPicker, type TokenSearchSource } from './token-picker.ts'

const START = Date.UTC(2026, 11, 14, 12)
const PYUSD: Token = {
  mint: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo',
  symbol: 'PYUSD',
  name: 'PayPal USD',
  decimals: 6,
  token2022: true,
}
const LOOKALIKE: Token = {
  mint: '6eDtDghBiAUrtjt4Ct1nr391vSnqRwxv1qKiSySLfHVS',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 6,
  unverified: true,
}
const USDC = LISTED[1]!
const POPCAT: Token = {
  mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr',
  symbol: 'POPCAT',
  name: 'Popcat',
  decimals: 9,
}

/** A fake Tokens v2 search that answers with `answer(query)` after `delayMs`. */
function fakeSearch(answer: (query: string) => TokenSearchAnswer, delayMs = 0) {
  const clock = fakeClock(START)
  const asked: { query: string; at: number; priority: number; signal?: AbortSignal }[] = []
  const source: TokenSearchSource = {
    search(query, call) {
      asked.push({ query, at: clock.now(), priority: call.priority, signal: call.signal })
      return new Promise((resolve, reject) => {
        const cancel = clock.after(delayMs, () => resolve(answer(query)))
        call.signal?.addEventListener('abort', () => {
          cancel()
          reject(new DOMException('aborted', 'AbortError'))
        })
      })
    },
  }
  const picker = createTokenPicker({ source, clock })
  return { picker, asked, clock }
}

const found = (...tokens: Token[]): TokenSearchAnswer => ({ kind: 'tokens', tokens })
const symbols = (tokens: Token[]) => tokens.map((t) => t.symbol)

describe('token picker', () => {
  it('opens on the Listed tokens, with nothing asked', () => {
    const { picker, asked } = fakeSearch(() => found())
    expect(picker.store.getState()).toMatchObject({ query: '', status: 'idle', found: [] })
    expect(symbols(picker.store.getState().listed)).toHaveLength(12)
    expect(asked).toEqual([])
  })

  it('filters the Listed tokens at once and searches Tokens v2 after a 400 ms pause', async () => {
    const { picker, asked, clock } = fakeSearch(() => found(USDC, PYUSD, LOOKALIKE))
    picker.setQuery('u')
    await clock.advance(200)
    picker.setQuery('us')
    await clock.advance(200)
    picker.setQuery('usd')
    expect(symbols(picker.store.getState().listed)).toEqual(['USDC', 'USDT'])
    expect(picker.store.getState().status).toBe('waiting')
    await clock.advance(399)
    expect(asked).toEqual([])
    await clock.advance(1)
    expect(asked.map((a) => [a.query, a.at - START, a.priority])).toEqual([['usd', 800, 2]])
    expect(picker.store.getState().status).toBe('done')
    // Listed tokens are not shown twice; Unverified and Token-2022 tokens keep their marks.
    expect(picker.store.getState().found).toEqual([PYUSD, LOOKALIKE])
  })

  it('searches a pasted mint at once', async () => {
    const { picker, asked, clock } = fakeSearch(() => found(POPCAT))
    picker.setQuery(` ${POPCAT.mint} `)
    expect(picker.store.getState().status).toBe('searching')
    await clock.advance(0)
    expect(asked.map((a) => [a.query, a.at])).toEqual([[POPCAT.mint, START]])
    expect(picker.store.getState()).toMatchObject({ status: 'done', listed: [], found: [POPCAT] })
  })

  it("asks nothing for a Listed token's mint or a single letter", async () => {
    const { picker, asked, clock } = fakeSearch(() => found())
    picker.setQuery(USDC.mint)
    await clock.advance(1000)
    expect(symbols(picker.store.getState().listed)).toEqual(['USDC'])
    expect(picker.store.getState().status).toBe('done')
    picker.setQuery('b')
    await clock.advance(1000)
    expect(symbols(picker.store.getState().listed)).toEqual(['BONK'])
    expect(asked).toEqual([])
  })

  it('aborts the search in flight when the text changes, and keeps only the latest results', async () => {
    const { picker, asked, clock } = fakeSearch(
      (query) => (query === 'pop' ? found(POPCAT) : found(PYUSD)),
      1000,
    )
    picker.setQuery('py')
    await clock.advance(400 + 500)
    picker.setQuery('pop')
    expect(asked[0]!.signal?.aborted).toBe(true)
    await clock.advance(400 + 1000)
    expect(asked.map((a) => a.query)).toEqual(['py', 'pop'])
    expect(picker.store.getState().found).toEqual([POPCAT])
  })

  it('remembers answers, so going back to a text asks nothing more', async () => {
    const { picker, asked, clock } = fakeSearch(() => found(POPCAT))
    picker.setQuery('popc')
    await clock.advance(400)
    picker.setQuery('popca')
    await clock.advance(400)
    picker.setQuery('popc')
    expect(picker.store.getState()).toMatchObject({ status: 'done', found: [POPCAT] })
    await clock.advance(400)
    expect(asked.map((a) => a.query)).toEqual(['popc', 'popca'])
  })

  it('says when Jupiter rate-limits the search, and tries again at the reset', async () => {
    let limited = true
    const { picker, asked, clock } = fakeSearch(() => {
      if (!limited) return found(POPCAT)
      limited = false
      return { kind: 'rate-limited', resetAt: START + 400 + 6000 }
    })
    picker.setQuery('pop')
    await clock.advance(400)
    expect(picker.store.getState()).toMatchObject({ status: 'paused', retryAt: START + 6400 })
    await clock.advance(6000)
    expect(asked.map((a) => a.at - START)).toEqual([400, 6400])
    expect(picker.store.getState()).toMatchObject({ status: 'done', found: [POPCAT] })
  })

  it('says when the search failed, keeping the Listed matches', async () => {
    const { picker, clock } = fakeSearch(() => ({ kind: 'failed' }))
    picker.setQuery('sol')
    await clock.advance(400)
    expect(picker.store.getState().status).toBe('failed')
    expect(symbols(picker.store.getState().listed)).toEqual(['SOL', 'JitoSOL', 'mSOL'])
  })

  it('clears: back to the Listed tokens, aborting any search', async () => {
    const { picker, asked, clock } = fakeSearch(() => found(POPCAT), 1000)
    picker.setQuery('pop')
    await clock.advance(500)
    picker.clear()
    expect(asked[0]!.signal?.aborted).toBe(true)
    expect(picker.store.getState()).toMatchObject({ query: '', status: 'idle', found: [] })
    expect(picker.store.getState().listed).toHaveLength(12)
  })
})
