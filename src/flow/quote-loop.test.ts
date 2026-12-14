import { describe, expect, it } from 'vitest'
import type { Quote, QuoteAnswer, QuoteRequest } from '../model/quote.ts'
import { PLACEHOLDER_TAKER } from '../model/quote.ts'
import { SOL, USDC } from '../model/tokens.ts'
import { fakeClock } from '../test-clock.ts'
import { createQuoteLoop, type QuoteSource } from './quote-loop.ts'

const START = Date.UTC(2026, 11, 14, 12)

const quoteOf = (outAmount: bigint): Quote => ({
  inputMint: SOL.mint,
  outputMint: USDC.mint,
  inAmount: 1_000_000_000n,
  outAmount,
  otherAmountThreshold: (outAmount * 995n) / 1000n,
  slippageBps: 50,
  priceImpactPct: 0,
  taker: PLACEHOLDER_TAKER,
  routePlan: [],
  instructions: {
    computeBudgetInstructions: [],
    setupInstructions: [],
    swapInstruction: {
      programId: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
      accounts: [],
      data: '',
    },
    cleanupInstruction: null,
    otherInstructions: [],
    tipInstruction: null,
  },
  addressesByLookupTableAddress: {},
  blockhash: { value: [], lastValidBlockHeight: 1 },
})

/** A fake Jupiter adapter that gives the queued answers in turn and logs each request. */
function fakeSource(...answers: QuoteAnswer[]) {
  const asked: { request: QuoteRequest; at: number; signal?: AbortSignal }[] = []
  const clock = fakeClock(START)
  const source: QuoteSource = {
    async quote(request, call) {
      asked.push({ request, at: clock.now(), signal: call.signal })
      return answers.shift() ?? { kind: 'failed', reason: 'network' }
    },
  }
  return { source, asked, clock }
}

describe('Quote loop', () => {
  it('opens on a live 1 SOL to USDC Quote for the placeholder Quote taker', async () => {
    const { source, asked, clock } = fakeSource({ kind: 'quote', quote: quoteOf(57_991_873n) })
    const loop = createQuoteLoop({ source, clock })
    expect(loop.store.getState()).toMatchObject({ status: 'loading', quote: null })
    loop.start()
    await clock.advance(0)
    expect(asked.map((a) => a.request)).toEqual([
      {
        inputMint: SOL.mint,
        outputMint: USDC.mint,
        amount: 1_000_000_000n,
        slippageBps: 50,
        taker: PLACEHOLDER_TAKER,
      },
    ])
    expect(loop.store.getState()).toMatchObject({
      status: 'live',
      pay: SOL,
      receive: USDC,
      payAmount: 1_000_000_000n,
      quotedAt: START,
    })
    expect(loop.store.getState().quote?.outAmount).toBe(57_991_873n)
  })

  it('refreshes the best Quote every 20 s', async () => {
    const { source, asked, clock } = fakeSource(
      { kind: 'quote', quote: quoteOf(57_991_873n) },
      { kind: 'quote', quote: quoteOf(58_004_100n) },
    )
    const loop = createQuoteLoop({ source, clock })
    loop.start()
    await clock.advance(19_999)
    expect(asked).toHaveLength(1)
    await clock.advance(1)
    expect(asked.map((a) => a.at)).toEqual([START, START + 20_000])
    expect(loop.store.getState().quote?.outAmount).toBe(58_004_100n)
  })

  it('keeps the last Quote, marked paused, while rate-limited, and retries at the reset', async () => {
    const { source, asked, clock } = fakeSource(
      { kind: 'quote', quote: quoteOf(57_991_873n) },
      { kind: 'rate-limited', resetAt: START + 20_000 + 9000 },
      { kind: 'quote', quote: quoteOf(58_004_100n) },
    )
    const loop = createQuoteLoop({ source, clock })
    loop.start()
    await clock.advance(20_000)
    expect(loop.store.getState()).toMatchObject({ status: 'paused', retryAt: START + 29_000 })
    expect(loop.store.getState().quote?.outAmount).toBe(57_991_873n)
    await clock.advance(9000)
    expect(asked.map((a) => a.at)).toEqual([START, START + 20_000, START + 29_000])
    expect(loop.store.getState()).toMatchObject({ status: 'live', retryAt: null })
  })

  it('marks the Quote stale when a refresh fails, and backs off to 30 s', async () => {
    const { source, asked, clock } = fakeSource({ kind: 'quote', quote: quoteOf(57_991_873n) })
    const loop = createQuoteLoop({ source, clock })
    loop.start()
    await clock.advance(20_000)
    expect(loop.store.getState().status).toBe('stale')
    expect(loop.store.getState().quote?.outAmount).toBe(57_991_873n)
    await clock.advance(5000 + 10_000 + 20_000 + 30_000 + 30_000)
    const gaps = asked.slice(1).map((a, i) => a.at - asked[i]!.at)
    expect(gaps).toEqual([20_000, 5000, 10_000, 20_000, 30_000, 30_000])
  })

  it('says there is no route, without a Quote', async () => {
    const { source, clock } = fakeSource({ kind: 'no-route' })
    const loop = createQuoteLoop({ source, clock })
    loop.start()
    await clock.advance(0)
    expect(loop.store.getState()).toMatchObject({ status: 'no-route', quote: null })
  })

  it('stops: aborts the call in flight and asks no more', async () => {
    const { source, asked, clock } = fakeSource({ kind: 'quote', quote: quoteOf(57_991_873n) })
    const loop = createQuoteLoop({ source, clock })
    loop.start()
    loop.stop()
    await clock.advance(60_000)
    expect(asked).toHaveLength(1)
    expect(asked[0]!.signal?.aborted).toBe(true)
  })

  it('asks at once for a new Pay amount, dropping the call in flight and the old Quote', async () => {
    const { source, asked, clock } = fakeSource(
      { kind: 'quote', quote: quoteOf(57_991_873n) },
      { kind: 'quote', quote: quoteOf(289_928_027_683n) },
    )
    const loop = createQuoteLoop({ source, clock })
    loop.start()
    await clock.advance(5000)
    loop.setPayAmount(5_000_000_000_000n)
    expect(loop.store.getState()).toMatchObject({
      payAmount: 5_000_000_000_000n,
      status: 'loading',
      quote: null,
    })
    await clock.advance(0)
    expect(asked.map((a) => [a.request.amount, a.at])).toEqual([
      [1_000_000_000n, START],
      [5_000_000_000_000n, START + 5000],
    ])
    expect(loop.store.getState().quote?.outAmount).toBe(289_928_027_683n)
    await clock.advance(19_999)
    expect(asked).toHaveLength(2)
    await clock.advance(1)
    expect(asked.at(-1)).toMatchObject({ at: START + 25_000 })
  })

  it('aborts a call still in flight when the Pay amount changes', async () => {
    const { source, asked, clock } = fakeSource({ kind: 'quote', quote: quoteOf(57_991_873n) })
    const loop = createQuoteLoop({ source, clock })
    loop.start()
    loop.setPayAmount(250_000_000_000n)
    expect(asked[0]!.signal?.aborted).toBe(true)
    expect(asked[1]!.request.amount).toBe(250_000_000_000n)
  })
})
