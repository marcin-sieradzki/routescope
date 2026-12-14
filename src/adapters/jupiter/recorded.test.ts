import { describe, expect, it } from 'vitest'
import fiveThousandSol from '../../../fixtures/jupiter/build-5000-sol-usdc.json'
import whirlpoolOnly from '../../../fixtures/jupiter/build-5000-sol-usdc-whirlpool.json'
import scorchNoRoute from '../../../fixtures/jupiter/build-5000-sol-usdc-scorch-no-route.json'
import { fakeClock } from '../../test-clock.ts'
import { Priority } from './budget.ts'
import type { Jupiter, QuoteAnswer, QuoteRequest } from './jupiter.ts'
import { withRecordedQuotes } from './recorded.ts'
import type { SavedAnswer } from './replay.ts'

const SOL = 'So11111111111111111111111111111111111111112'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const DEMO = '2UviS61zvbaMAAGRbU23HrDiGwS64Hj59D95KaPn7GR1'
const best = { priority: Priority.bestQuote }

const request = (amount: bigint, extra: Partial<QuoteRequest> = {}): QuoteRequest => ({
  inputMint: SOL,
  outputMint: USDC,
  amount,
  slippageBps: 50,
  taker: DEMO,
  ...extra,
})

/** A Jupiter adapter that answers every Quote with `answer`, counting the asks. */
function jupiterAnswering(answer: QuoteAnswer) {
  const asked: QuoteRequest[] = []
  const jupiter: Jupiter = {
    async quote(req) {
      asked.push(req)
      return answer
    },
    prices: async () => ({ kind: 'prices', prices: {} }),
  }
  return { jupiter, asked }
}

const recordings = [fiveThousandSol, whirlpoolOnly, scorchNoRoute] as SavedAnswer[]

function setup(answer: QuoteAnswer) {
  const clock = fakeClock()
  const live = jupiterAnswering(answer)
  let loads = 0
  const source = withRecordedQuotes({
    live: live.jupiter,
    clock,
    load: async () => {
      loads += 1
      return recordings
    },
  })
  return { source, asked: live.asked, clock, loads: () => loads }
}

describe('Recorded quotes, when Jupiter cannot answer in demo', () => {
  it('passes a live answer through, unlabelled, without loading the Captures', async () => {
    const { source, loads } = setup({ kind: 'no-route' })
    expect(await source.quote(request(5_000_000_000_000n), best)).toEqual({ kind: 'no-route' })
    expect(loads()).toBe(0)
  })

  it('answers a failed Quote from the Capture for the same pair and size, labelled with its date', async () => {
    const { source, loads } = setup({ kind: 'failed', reason: 'network' })
    const answer = await source.quote(request(5_000_000_000_000n), best)
    expect(answer.kind).toBe('quote')
    if (answer.kind !== 'quote') return
    expect(answer.quote.recorded).toEqual({ capturedAt: 'hand-made' })
    expect(answer.quote.outAmount).toBe(BigInt(fiveThousandSol.response.body.outAmount))
    expect(answer.quote.routePlan.map((s) => s.swapInfo.label)).toEqual([
      'BisonFi',
      'Scorch',
      'Raydium CLMM',
      'Whirlpool',
    ])
    // Loaded once, on the first failure.
    await source.quote(request(5_000_000_000_000n), best)
    expect(loads()).toBe(1)
  })

  it('answers a Single-DEX alternative from its own Capture, by DEX label', async () => {
    const { source } = setup({ kind: 'failed', reason: 'server', status: 503 })
    const whirlpool = await source.quote(request(5_000_000_000_000n, { dexes: 'Whirlpool' }), best)
    expect(whirlpool.kind === 'quote' && whirlpool.quote.outAmount).toBe(
      BigInt(whirlpoolOnly.response.body.outAmount),
    )
    expect(whirlpool.kind === 'quote' && whirlpool.quote.recorded).toEqual({
      capturedAt: 'hand-made',
    })
    const scorch = await source.quote(request(5_000_000_000_000n, { dexes: 'Scorch' }), best)
    expect(scorch).toEqual({ kind: 'no-route' })
  })

  it('keeps the failure when no Capture matches the pair, size and Slippage limit', async () => {
    const { source } = setup({ kind: 'failed', reason: 'network' })
    expect(await source.quote(request(7_000_000_000n), best)).toEqual({
      kind: 'failed',
      reason: 'network',
    })
    expect(await source.quote(request(5_000_000_000_000n, { slippageBps: 100 }), best)).toEqual({
      kind: 'failed',
      reason: 'network',
    })
  })

  it('while rate-limited, answers from the Captures without asking Jupiter until the reset', async () => {
    const { source, asked, clock } = setup({
      kind: 'rate-limited',
      resetAt: Date.UTC(2026, 11, 14, 12, 0, 30),
    })
    const first = await source.quote(request(5_000_000_000_000n), best)
    expect(first.kind === 'quote' && first.quote.recorded).toBeTruthy()
    await source.quote(request(5_000_000_000_000n, { dexes: 'Whirlpool' }), best)
    expect(asked).toHaveLength(1)
    // A size with no Capture still asks, and gets the rate limit.
    expect((await source.quote(request(7_000_000_000n), best)).kind).toBe('rate-limited')
    await clock.advance(30_000)
    await source.quote(request(5_000_000_000_000n), best)
    expect(asked).toHaveLength(3)
  })
  it('keeps the failure when the Captures fail to load, and loads them again next time', async () => {
    const live = jupiterAnswering({ kind: 'failed', reason: 'network' })
    let loads = 0
    const source = withRecordedQuotes({
      live: live.jupiter,
      clock: fakeClock(),
      load: async () => {
        loads += 1
        if (loads === 1) throw new TypeError('Failed to fetch dynamically imported module')
        return recordings
      },
    })
    expect(await source.quote(request(5_000_000_000_000n), best)).toEqual({
      kind: 'failed',
      reason: 'network',
    })
    const second = await source.quote(request(5_000_000_000_000n), best)
    expect(second.kind === 'quote' && second.quote.recorded).toEqual({ capturedAt: 'hand-made' })
    expect(loads).toBe(2)
  })
})
