import { describe, expect, it } from 'vitest'
import type { Quote, QuoteAnswer, QuoteRequest } from '../model/quote.ts'
import { PLACEHOLDER_TAKER } from '../model/quote.ts'
import { LISTED, SOL, USDC } from '../model/tokens.ts'
import { fakeClock } from '../test-clock.ts'
import { createQuoteLoop, type QuoteSource } from './quote-loop.ts'

const START = Date.UTC(2026, 11, 14, 12)
const JUP = LISTED.find((t) => t.symbol === 'JUP')!
const BONK = LISTED.find((t) => t.symbol === 'BONK')!

const quoteFor = (request: QuoteRequest): Quote => ({
  inputMint: request.inputMint,
  outputMint: request.outputMint,
  inAmount: request.amount,
  outAmount: 1n,
  otherAmountThreshold: 1n,
  slippageBps: request.slippageBps,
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

/** A fake Jupiter adapter that answers every request with a Quote after `delayMs`. */
function quotingSource(delayMs = 0) {
  const clock = fakeClock(START)
  const asked: { request: QuoteRequest; at: number; signal?: AbortSignal }[] = []
  const source: QuoteSource = {
    quote(request, call) {
      asked.push({ request, at: clock.now(), signal: call.signal })
      return new Promise<QuoteAnswer>((resolve) =>
        clock.after(delayMs, () => resolve({ kind: 'quote', quote: quoteFor(request) })),
      )
    },
    prices: async () => ({ kind: 'prices', prices: {} }),
  }
  return { source, asked, clock }
}

const pairs = (asked: { request: QuoteRequest }[]) =>
  asked.map(({ request }) => `${request.inputMint.slice(0, 4)}>${request.outputMint.slice(0, 4)}`)

describe('Quote loop: choosing a token in the token picker', () => {
  it('re-quotes at once for the new Receive token, dropping the old Quote', async () => {
    const { source, asked, clock } = quotingSource()
    const loop = createQuoteLoop({ source, clock })
    loop.start()
    await clock.advance(5000)
    loop.chooseToken('receive', JUP)
    expect(loop.store.getState()).toMatchObject({
      pay: SOL,
      receive: JUP,
      status: 'loading',
      quote: null,
    })
    await clock.advance(0)
    expect(pairs(asked)).toEqual(['So11>EPjF', 'So11>JUPy'])
    expect(asked[1]!.at).toBe(START + 5000)
    expect(loop.store.getState()).toMatchObject({ status: 'live', receive: JUP })
  })

  it("swaps the tokens when the other side's token is picked, keeping the Pay amount typed", async () => {
    const { source, asked, clock } = quotingSource()
    const loop = createQuoteLoop({ source, clock })
    loop.start()
    await clock.advance(0)
    loop.chooseToken('pay', USDC)
    await clock.advance(0)
    expect(loop.store.getState()).toMatchObject({
      pay: USDC,
      receive: SOL,
      payText: '1',
      payAmount: 1_000_000n,
    })
    expect(pairs(asked)).toEqual(['So11>EPjF', 'EPjF>So11'])
    expect(asked[1]!.request.amount).toBe(1_000_000n)
  })

  it('aborts the Quote in flight and keeps to the 20 s refresh from the new Quote', async () => {
    const { source, asked, clock } = quotingSource(300)
    const loop = createQuoteLoop({ source, clock })
    loop.start()
    await clock.advance(100)
    loop.chooseToken('receive', BONK)
    await clock.advance(300)
    expect(asked[0]!.signal?.aborted).toBe(true)
    expect(loop.store.getState().quote?.outputMint).toBe(BONK.mint)
    await clock.advance(20_000)
    expect(asked.map((a) => a.at - START)).toEqual([0, 100, 20_400])
  })

  it('asks nothing when the same token is picked again', async () => {
    const { source, asked, clock } = quotingSource()
    const loop = createQuoteLoop({ source, clock })
    loop.start()
    await clock.advance(0)
    loop.chooseToken('pay', SOL)
    await clock.advance(0)
    expect(asked).toHaveLength(1)
    expect(loop.store.getState().status).toBe('live')
  })
})
