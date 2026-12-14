import { describe, expect, it } from 'vitest'
import type { PriceAnswer, Quote, QuoteAnswer, QuoteRequest } from '../model/quote.ts'
import { PLACEHOLDER_TAKER, Priority } from '../model/quote.ts'
import { SOL, USDC, type Token } from '../model/tokens.ts'
import { fakeClock } from '../test-clock.ts'
import { canReview, createQuoteLoop, type QuoteSource } from './quote-loop.ts'

const START = Date.UTC(2026, 11, 14, 12)
const JUP: Token = {
  symbol: 'JUP',
  name: 'Jupiter',
  mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  decimals: 6,
}

/** A Quote at 58 USDC per SOL whose Minimum received follows the request's Slippage limit. */
function quoteFor(request: QuoteRequest, outAmount = (request.amount * 58n) / 1000n): Quote {
  return {
    inputMint: request.inputMint,
    outputMint: request.outputMint,
    inAmount: request.amount,
    outAmount,
    otherAmountThreshold: (outAmount * BigInt(10_000 - request.slippageBps)) / 10_000n,
    slippageBps: request.slippageBps,
    priceImpactPct: 0,
    taker: request.taker,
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
  }
}

/** A 1 SOL to USDC Quote with the given Receive amount. */
const quoteOf = (outAmount: bigint): Quote =>
  quoteFor(
    {
      inputMint: SOL.mint,
      outputMint: USDC.mint,
      amount: 1_000_000_000n,
      slippageBps: 50,
      taker: PLACEHOLDER_TAKER,
    },
    outAmount,
  )

/** A 2-DEX Split: 60% through BisonFi, 40% through Whirlpool. */
function splitQuoteFor(request: QuoteRequest): Quote {
  const quote = quoteFor(request)
  const step = (label: string, bps: number, ammKey: string) => ({
    swapInfo: {
      ammKey,
      label,
      inputMint: request.inputMint,
      outputMint: request.outputMint,
      inAmount: (request.amount * BigInt(bps)) / 10_000n,
      outAmount: (quote.outAmount * BigInt(bps)) / 10_000n,
    },
    bps,
  })
  return {
    ...quote,
    routePlan: [
      step('BisonFi', 6000, '7UMKUWrpV9oYJf5JqcX1SP4VLnMQvAUHp8n9fc2qMLF6'),
      step('Whirlpool', 4000, 'Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE'),
    ],
  }
}

type Scripted = QuoteAnswer | 'quote' | 'split' | 'hang'
type AltScripted = QuoteAnswer | 'quote' | 'hang'

/**
 * A fake Jupiter adapter. Each call takes the next scripted answer: an answer as given, 'quote'
 * for a Quote made from the request, or 'hang' for a call that never answers. When the script
 * runs out it answers with a Quote. Every request is logged with its time and signal.
 */
function fakeSource(...script: Scripted[]) {
  const clock = fakeClock(START)
  const asked: { request: QuoteRequest; at: number; priority: number; signal?: AbortSignal }[] = []
  const priced: { mints: string[]; at: number; priority: number }[] = []
  const priceAnswers: PriceAnswer[] = []
  /** Answers for Single-DEX alternatives by DEX; a DEX not here answers with a Quote 1% short. */
  const alternativeAnswers: Record<string, AltScripted> = {}
  const source: QuoteSource = {
    quote(request, call) {
      asked.push({ request, at: clock.now(), priority: call.priority, signal: call.signal })
      if (request.dexes) {
        const alt = alternativeAnswers[request.dexes] ?? 'quote'
        if (alt === 'hang') return new Promise(() => {})
        if (alt !== 'quote') return Promise.resolve(alt)
        const best = quoteFor(request)
        return Promise.resolve({
          kind: 'quote',
          quote: quoteFor(request, (best.outAmount * 99n) / 100n),
        })
      }
      const next = script.shift() ?? 'quote'
      if (next === 'hang') return new Promise(() => {})
      if (next === 'split') return Promise.resolve({ kind: 'quote', quote: splitQuoteFor(request) })
      return Promise.resolve(next === 'quote' ? { kind: 'quote', quote: quoteFor(request) } : next)
    },
    async prices(mints, call) {
      priced.push({ mints, at: clock.now(), priority: call.priority })
      return (
        priceAnswers.shift() ?? { kind: 'prices', prices: { [SOL.mint]: 58, [JUP.mint]: 0.41 } }
      )
    },
  }
  return { source, asked, priced, priceAnswers, alternativeAnswers, clock }
}

function started(...script: Scripted[]) {
  const fake = fakeSource(...script)
  const loop = createQuoteLoop({ source: fake.source, clock: fake.clock })
  loop.start()
  return { ...fake, loop, state: () => loop.store.getState() }
}

const amounts = (asked: { request: QuoteRequest }[]) => asked.map((a) => a.request.amount)
const bestAsked = <T extends { request: QuoteRequest }>(asked: T[]) =>
  asked.filter((a) => !a.request.dexes)
const altAsked = <T extends { request: QuoteRequest }>(asked: T[]) =>
  asked.filter((a) => a.request.dexes)

describe('Quote loop: asking', () => {
  it('opens on a live 1 SOL to USDC Quote for the placeholder Quote taker', async () => {
    const { asked, clock, state } = started()
    expect(state()).toMatchObject({ status: 'loading', quote: null })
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
    expect(asked[0]!.priority).toBe(Priority.bestQuote)
    expect(state()).toMatchObject({
      status: 'live',
      pay: SOL,
      receive: USDC,
      payText: '1',
      payAmount: 1_000_000_000n,
      quotedAt: START,
    })
    expect(state().quote?.outAmount).toBe(58_000_000n)
  })

  it('waits 400 ms after the last keystroke before asking', async () => {
    const { asked, clock, state } = started()
    await clock.advance(0)
    state().typePayAmount('2')
    await clock.advance(200)
    state().typePayAmount('25')
    await clock.advance(200)
    state().typePayAmount('250')
    await clock.advance(399)
    expect(amounts(asked)).toEqual([1_000_000_000n])
    await clock.advance(1)
    expect(amounts(asked)).toEqual([1_000_000_000n, 250_000_000_000n])
    expect(asked[1]!.at).toBe(START + 800)
    expect(state()).toMatchObject({ status: 'live', payText: '250' })
    expect(state().quote?.outAmount).toBe(14_500_000_000n)
  })

  it('asks nothing for an empty or unreadable amount', async () => {
    const { asked, clock, state } = started()
    await clock.advance(0)
    for (const text of ['', '0', '1.2.3']) {
      state().typePayAmount(text)
      await clock.advance(30_000)
      expect(state()).toMatchObject({ status: 'empty', quote: null, nextQuoteAt: null })
    }
    expect(asked).toHaveLength(1)
  })

  it('aborts the call in flight when the input changes, and ignores its answer', async () => {
    const { asked, clock, state } = started('hang')
    await clock.advance(0)
    state().typePayAmount('3')
    expect(asked[0]!.signal?.aborted).toBe(true)
    await clock.advance(400)
    expect(amounts(asked)).toEqual([1_000_000_000n, 3_000_000_000n])
    expect(state().quote?.inAmount).toBe(3_000_000_000n)
  })

  it('refreshes the best Quote every 20 s, and says when the next one comes', async () => {
    const { asked, clock, state } = started()
    await clock.advance(0)
    expect(state().nextQuoteAt).toBe(START + 20_000)
    await clock.advance(19_999)
    expect(asked).toHaveLength(1)
    await clock.advance(1)
    expect(asked.map((a) => a.at)).toEqual([START, START + 20_000])
    expect(state()).toMatchObject({ quotedAt: START + 20_000, nextQuoteAt: START + 40_000 })
  })

  it('flips Pay and Receive, paying the Receive amount, and asks at once', async () => {
    const { asked, clock, state } = started()
    await clock.advance(0)
    state().flip()
    expect(state()).toMatchObject({ pay: USDC, receive: SOL, payText: '58', quote: null })
    await clock.advance(0)
    expect(asked[1]!.request).toMatchObject({
      inputMint: USDC.mint,
      outputMint: SOL.mint,
      amount: 58_000_000n,
    })
  })

  it('takes new tokens from the token picker and asks at once', async () => {
    const { asked, clock, state } = started()
    await clock.advance(0)
    state().setTokens({ receive: JUP })
    expect(state()).toMatchObject({ pay: SOL, receive: JUP, quote: null, status: 'loading' })
    await clock.advance(0)
    expect(asked[1]!.request).toMatchObject({ inputMint: SOL.mint, outputMint: JUP.mint })
  })

  it('re-quotes when the Slippage limit changes, which changes Minimum received', async () => {
    const { asked, clock, state } = started()
    await clock.advance(0)
    expect(state().quote?.otherAmountThreshold).toBe(57_710_000n)
    state().setSlippage(100)
    await clock.advance(0)
    expect(asked[1]!.request.slippageBps).toBe(100)
    expect(state()).toMatchObject({ slippageBps: 100, status: 'live' })
    expect(state().quote?.otherAmountThreshold).toBe(57_420_000n)
  })
})

describe('Quote loop: cache', () => {
  it('reuses a Quote for 30 s by Quote taker, pair, amount and Slippage limit', async () => {
    const { asked, clock, state, loop } = started()
    await clock.advance(0)
    state().typePayAmount('2')
    await clock.advance(400)
    state().typePayAmount('1')
    await clock.advance(400)
    expect(amounts(asked)).toEqual([1_000_000_000n, 2_000_000_000n])
    expect(state()).toMatchObject({ status: 'live', quotedAt: START })
    expect(state().nextQuoteAt).toBe(START + 20_000)

    state().setSlippage(100)
    await clock.advance(0)
    expect(asked).toHaveLength(3)

    loop.setTaker('7Fq3xQmPKGsR5Y4mUaVqR4H8wZb3rDQ9bVnU2yHpVrB1')
    await clock.advance(0)
    expect(asked).toHaveLength(4)
    expect(asked[3]!.request.taker).toBe('7Fq3xQmPKGsR5Y4mUaVqR4H8wZb3rDQ9bVnU2yHpVrB1')
  })

  it('asks again once the cached Quote is 30 s old', async () => {
    const { asked, clock, state } = started()
    await clock.advance(0)
    state().typePayAmount('2')
    await clock.advance(400)
    await clock.advance(19_600 + 10_000)
    const before = asked.length
    state().typePayAmount('1')
    await clock.advance(400)
    expect(asked.length).toBe(before + 1)
    expect(asked.at(-1)!.request.amount).toBe(1_000_000_000n)
  })
})

describe('Quote loop: pausing', () => {
  it('asks nothing while the tab is hidden, and asks at once when it shows an old Quote', async () => {
    const { asked, clock, state, loop } = started()
    await clock.advance(5000)
    loop.setVisible(false)
    await clock.advance(60_000)
    expect(asked).toHaveLength(1)
    expect(state().nextQuoteAt).toBeNull()
    loop.setVisible(true)
    expect(state().status).toBe('stale')
    await clock.advance(0)
    expect(asked.map((a) => a.at)).toEqual([START, START + 65_000])
    expect(state().status).toBe('live')
  })

  it('aborts the call in flight when the tab hides', async () => {
    const { asked, clock, loop } = started('hang')
    await clock.advance(0)
    loop.setVisible(false)
    expect(asked[0]!.signal?.aborted).toBe(true)
  })

  it('keeps a fresh Quote when the tab shows again and refreshes on time', async () => {
    const { asked, clock, loop, state } = started()
    await clock.advance(5000)
    loop.setVisible(false)
    await clock.advance(5000)
    loop.setVisible(true)
    expect(state()).toMatchObject({ status: 'live', nextQuoteAt: START + 20_000 })
    await clock.advance(10_000)
    expect(asked.map((a) => a.at)).toEqual([START, START + 20_000])
  })

  it('says offline and asks nothing until the network is back', async () => {
    const { asked, clock, loop, state } = started()
    await clock.advance(0)
    loop.setOnline(false)
    expect(state()).toMatchObject({ status: 'offline', nextQuoteAt: null })
    expect(state().quote).not.toBeNull()
    await clock.advance(60_000)
    expect(asked).toHaveLength(1)
    loop.setOnline(true)
    await clock.advance(0)
    expect(asked).toHaveLength(2)
    expect(state().status).toBe('live')
  })

  it('stops: aborts the call in flight and asks no more', async () => {
    const { asked, clock, loop } = started('hang')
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
      payText: '5000',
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

describe('Quote loop: errors', () => {
  it('keeps the last Quote, paused and stale, while rate-limited, and retries at the reset', async () => {
    const { asked, clock, state } = started('quote', {
      kind: 'rate-limited',
      resetAt: START + 29_000,
    })
    await clock.advance(20_000)
    expect(state()).toMatchObject({ status: 'paused', retryAt: START + 29_000, nextQuoteAt: null })
    expect(state().quote?.outAmount).toBe(58_000_000n)
    expect(canReview(state())).toBe(false)
    await clock.advance(9000)
    expect(asked.map((a) => a.at)).toEqual([START, START + 20_000, START + 29_000])
    expect(state()).toMatchObject({ status: 'live', retryAt: null })
  })

  it('marks the Quote stale when a refresh fails, and backs off to 30 s', async () => {
    const network: QuoteAnswer = { kind: 'failed', reason: 'network' }
    const server: QuoteAnswer = { kind: 'failed', reason: 'server', status: 502 }
    const { asked, clock, state } = started('quote', network, server, network, network, network)
    await clock.advance(20_000)
    expect(state().status).toBe('stale')
    expect(state().quote?.outAmount).toBe(58_000_000n)
    await clock.advance(5000 + 10_000 + 20_000 + 30_000 + 30_000)
    const gaps = asked.slice(1).map((a, i) => a.at - asked[i]!.at)
    expect(gaps).toEqual([20_000, 5000, 10_000, 20_000, 30_000, 30_000])
    expect(state().status).toBe('live')
  })

  it('keeps a Stale quote visible but not reviewable, with no countdown', async () => {
    const { clock, state } = started('quote', { kind: 'failed', reason: 'network' })
    await clock.advance(0)
    expect(canReview(state())).toBe(true)
    await clock.advance(20_000)
    expect(state()).toMatchObject({ status: 'stale', nextQuoteAt: null })
    expect(state().quote).not.toBeNull()
    expect(canReview(state())).toBe(false)
  })

  it('says there is no route, without a Quote', async () => {
    const { clock, state } = started({ kind: 'no-route' })
    await clock.advance(0)
    expect(state()).toMatchObject({ status: 'no-route', quote: null })
    expect(canReview(state())).toBe(false)
  })
})

describe('Quote loop: USD prices', () => {
  it('asks no prices when a side is USDC or USDT', async () => {
    const { priced, clock } = started()
    await clock.advance(120_000)
    expect(priced).toEqual([])
  })

  it('asks Price v3 at the prices priority on token change and every 60 s', async () => {
    const { priced, clock, state } = started()
    await clock.advance(0)
    state().setTokens({ receive: JUP })
    await clock.advance(0)
    expect(priced).toEqual([{ mints: [SOL.mint, JUP.mint], at: START, priority: Priority.prices }])
    expect(state().prices).toEqual({ [SOL.mint]: 58, [JUP.mint]: 0.41 })
    state().typePayAmount('2')
    await clock.advance(59_999)
    expect(priced).toHaveLength(1)
    await clock.advance(1)
    expect(priced.map((p) => p.at)).toEqual([START, START + 60_000])
  })

  it('also prices the wallet’s held tokens, at once when one is new, then every 60 s', async () => {
    const { priced, clock, loop, state } = started()
    await clock.advance(0)
    loop.watchPrices([SOL.mint, JUP.mint])
    await clock.advance(0)
    expect(priced).toEqual([{ mints: [SOL.mint, JUP.mint], at: START, priority: Priority.prices }])
    expect(state().prices).toEqual({ [SOL.mint]: 58, [JUP.mint]: 0.41 })
    loop.watchPrices([JUP.mint, SOL.mint])
    await clock.advance(59_999)
    expect(priced).toHaveLength(1)
    await clock.advance(1)
    expect(priced).toHaveLength(2)
    state().setTokens({ receive: JUP })
    await clock.advance(0)
    expect(priced[2]!.mints).toEqual([SOL.mint, JUP.mint])
    loop.watchPrices([])
    state().setTokens({ receive: USDC })
    await clock.advance(120_000)
    expect(priced).toHaveLength(3)
  })
})

describe('Quote loop: Single-DEX alternatives', () => {
  it('asks the two biggest DEXes of the Route after the best Quote, at the lowest Quote priority', async () => {
    const { asked, clock, state } = started('split')
    await clock.advance(0)
    expect(bestAsked(asked)).toHaveLength(1)
    expect(altAsked(asked).map((a) => [a.request, a.priority, a.at])).toEqual([
      [{ ...asked[0]!.request, dexes: 'BisonFi' }, Priority.alternatives, START],
      [{ ...asked[0]!.request, dexes: 'Whirlpool' }, Priority.alternatives, START],
    ])
    // 1 SOL at 58 USDC, each alternative 1% short.
    expect(state().alternatives).toEqual([
      { dex: 'BisonFi', kind: 'quote', outAmount: 57_420_000n },
      { dex: 'Whirlpool', kind: 'quote', outAmount: 57_420_000n },
    ])
  })

  it('asks Whirlpool, Raydium CLMM and Meteora DLMM when the Route uses one DEX', async () => {
    const onePool = quoteOf(58_000_000n)
    const [bisonFi] = splitQuoteFor({ ...onePool, amount: onePool.inAmount }).routePlan
    const { asked, clock } = started({
      kind: 'quote',
      quote: { ...onePool, routePlan: [{ ...bisonFi!, bps: 10_000 }] },
    })
    await clock.advance(0)
    expect(altAsked(asked).map((a) => a.request.dexes)).toEqual([
      'Whirlpool',
      'Raydium CLMM',
      'Meteora DLMM',
    ])
  })

  it('shows "no route" for a DEX that has none at this size, and loading until it answers', async () => {
    const fake = fakeSource('split')
    fake.alternativeAnswers['BisonFi'] = { kind: 'no-route' }
    fake.alternativeAnswers['Whirlpool'] = 'hang'
    const loop = createQuoteLoop({ source: fake.source, clock: fake.clock })
    loop.start()
    await fake.clock.advance(0)
    expect(loop.store.getState().alternatives).toEqual([
      { dex: 'BisonFi', kind: 'no-route' },
      { dex: 'Whirlpool', kind: 'loading' },
    ])
  })

  it('marks a DEX unavailable when Jupiter does not answer it', async () => {
    const fake = fakeSource('split')
    fake.alternativeAnswers['Whirlpool'] = { kind: 'rate-limited', resetAt: START + 10_000 }
    const loop = createQuoteLoop({ source: fake.source, clock: fake.clock })
    loop.start()
    await fake.clock.advance(0)
    expect(loop.store.getState().alternatives[1]).toEqual({ dex: 'Whirlpool', kind: 'unavailable' })
  })

  it('drops the alternatives on input change, aborting those in flight, and asks for the new input', async () => {
    const fake = fakeSource('split', 'split')
    fake.alternativeAnswers['Whirlpool'] = 'hang'
    const loop = createQuoteLoop({ source: fake.source, clock: fake.clock })
    loop.start()
    await fake.clock.advance(0)
    const hanging = altAsked(fake.asked)[1]!
    loop.store.getState().typePayAmount('2')
    expect(hanging.signal?.aborted).toBe(true)
    expect(loop.store.getState().alternatives).toEqual([])
    delete fake.alternativeAnswers['Whirlpool']
    await fake.clock.advance(400)
    expect(altAsked(fake.asked).map((a) => [a.request.dexes, a.request.amount])).toEqual([
      ['BisonFi', 1_000_000_000n],
      ['Whirlpool', 1_000_000_000n],
      ['BisonFi', 2_000_000_000n],
      ['Whirlpool', 2_000_000_000n],
    ])
    expect(loop.store.getState().alternatives.map((a) => a.kind)).toEqual(['quote', 'quote'])
  })

  it('drops the alternatives when the new input has no route', async () => {
    const { clock, state } = started('split', { kind: 'no-route' })
    await clock.advance(0)
    state().typePayAmount('2')
    await clock.advance(400)
    expect(state()).toMatchObject({ status: 'no-route', alternatives: [] })
  })

  it('does not ask them again on the 20 s refresh, only every 60 s', async () => {
    const { asked, clock } = started('split', 'split', 'split', 'split')
    await clock.advance(0)
    await clock.advance(40_000)
    expect(bestAsked(asked)).toHaveLength(3)
    expect(altAsked(asked)).toHaveLength(2)
    await clock.advance(20_000)
    expect(altAsked(asked).map((a) => a.at)).toEqual([START, START, START + 60_000, START + 60_000])
  })

  it('asks nothing while the tab is hidden, and asks again on return once 60 s have passed', async () => {
    const { asked, clock, loop } = started('split', 'split')
    await clock.advance(0)
    loop.setVisible(false)
    await clock.advance(90_000)
    expect(altAsked(asked)).toHaveLength(2)
    loop.setVisible(true)
    await clock.advance(0)
    expect(altAsked(asked).map((a) => a.at)).toEqual([START, START, START + 90_000, START + 90_000])
  })
})
