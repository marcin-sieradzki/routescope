import { describe, expect, it } from 'vitest'
import oneSol from '../../../fixtures/jupiter/build-1-sol-usdc.json'
import fiveThousandSol from '../../../fixtures/jupiter/build-5000-sol-usdc.json'
import noRoute from '../../../fixtures/jupiter/build-no-route.json'
import limited from '../../../fixtures/jupiter/build-429.json'
import solJupPrices from '../../../fixtures/jupiter/price-sol-jup.json'
import { fakeClock } from '../../test-clock.ts'
import { createBudget, Priority } from './budget.ts'
import { createJupiter, type QuoteRequest } from './jupiter.ts'
import { replay, type SavedAnswer } from './replay.ts'

const SOL = 'So11111111111111111111111111111111111111112'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'
const TAKER = '2UviS61zvbaMAAGRbU23HrDiGwS64Hj59D95KaPn7GR1'
const START = Date.UTC(2026, 11, 14, 12)

const request = (amount: bigint): QuoteRequest => ({
  inputMint: SOL,
  outputMint: USDC,
  amount,
  slippageBps: 50,
  taker: TAKER,
})
const best = { priority: Priority.bestQuote }

/** A Jupiter adapter whose calls are answered by `answer`, through a real budget on a fake clock. */
function jupiterAnswering(answer: (url: string) => Response | Promise<Response>) {
  const clock = fakeClock(START)
  const calls: { url: string; at: number }[] = []
  const fetch = (async (url: string) => {
    calls.push({ url, at: clock.now() })
    return answer(url)
  }) as typeof globalThis.fetch
  const jupiter = createJupiter({ budget: createBudget({ fetch, clock }) })
  return { jupiter, calls, clock }
}

const answering = (saved: SavedAnswer) => jupiterAnswering(() => replay(saved))

describe('Jupiter adapter', () => {
  it('asks /swap/v2/build for the Pay amount in base units, for the Quote taker', async () => {
    const { jupiter, calls } = answering(oneSol)
    await jupiter.quote({ ...request(1_000_000_000n), dexes: 'Raydium CLMM' }, best)
    const url = new URL(calls[0]!.url)
    expect(url.origin + url.pathname).toBe('https://api.jup.ag/swap/v2/build')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      inputMint: SOL,
      outputMint: USDC,
      amount: '1000000000',
      taker: TAKER,
      slippageBps: '50',
      dexes: 'Raydium CLMM',
    })
  })

  it('parses a /build answer into a Quote with bigint base-unit amounts (ADR 0006)', async () => {
    const { jupiter } = answering(oneSol)
    const answer = await jupiter.quote(request(1_000_000_000n), best)
    expect(answer.kind).toBe('quote')
    if (answer.kind !== 'quote') return
    const { quote } = answer
    expect(quote.inAmount).toBe(1_000_000_000n)
    expect(quote.outAmount).toBe(57_991_873n)
    expect(quote.otherAmountThreshold).toBe(57_701_913n)
    expect(quote.slippageBps).toBe(50)
    expect(quote.priceImpactPct).toBeCloseTo(0.0000172)
    expect(quote.taker).toBe(TAKER)
    expect(quote.routePlan).toHaveLength(1)
    expect(quote.routePlan[0]!.swapInfo.label).toBe('BisonFi')
    expect(quote.blockhash.lastValidBlockHeight).toBe(362184519)
    expect(quote.blockhash.value).toHaveLength(32)
    expect(quote.instructions.swapInstruction.programId).toBe(
      'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
    )
    expect(quote.instructions.setupInstructions).toHaveLength(4)
    expect(Object.values(quote.addressesByLookupTableAddress)[0]).toHaveLength(12)
  })

  it('keeps every unit of a 5,000 SOL Split with a Hop', async () => {
    const { jupiter } = answering(fiveThousandSol)
    const answer = await jupiter.quote(request(5_000_000_000_000n), best)
    if (answer.kind !== 'quote') throw new Error(`expected a Quote, got ${answer.kind}`)
    expect(answer.quote.inAmount).toBe(5_000_000_000_000n)
    expect(answer.quote.outAmount).toBe(289_928_027_683n)
    expect(
      answer.quote.routePlan.map(({ swapInfo, bps }) => [
        swapInfo.label,
        swapInfo.inputMint,
        swapInfo.outputMint,
        swapInfo.inAmount,
        swapInfo.outAmount,
        bps,
      ]),
    ).toEqual([
      ['BisonFi', SOL, USDC, 2_611_000_000_000n, 151_412_023_456n, 5222],
      ['Scorch', SOL, USDC, 1_213_500_000_000n, 70_346_612_345n, 2427],
      ['Raydium CLMM', USDT, USDC, 68_176_231_004n, 68_169_391_882n, 10000],
      ['Whirlpool', SOL, USDT, 1_175_500_000_000n, 68_176_231_004n, 2351],
    ])
  })

  it('answers no route when Jupiter finds none', async () => {
    const { jupiter } = answering(noRoute)
    expect(await jupiter.quote(request(1n), best)).toEqual({ kind: 'no-route' })
  })

  it('answers rate-limited with the reset time after a 429', async () => {
    const { jupiter } = answering(limited)
    const { date, 'x-ratelimit-reset': reset } = limited.response.headers
    // The reset is read against Jupiter's Date, then counted on the local clock.
    expect(await jupiter.quote(request(1_000_000_000n), best)).toEqual({
      kind: 'rate-limited',
      resetAt: START + Number(reset) * 1000 - Date.parse(date),
    })
  })

  it('answers failed for a server error, an unreadable body and a lost network', async () => {
    const server = jupiterAnswering(() => new Response('Bad Gateway', { status: 502 }))
    expect(await server.jupiter.quote(request(1n), best)).toEqual({
      kind: 'failed',
      reason: 'server',
      status: 502,
    })
    const garbled = jupiterAnswering(() => new Response('{"outAmount": "12"}', { status: 200 }))
    expect(await garbled.jupiter.quote(request(1n), best)).toEqual({
      kind: 'failed',
      reason: 'bad-response',
      status: 200,
    })
    const offline = jupiterAnswering(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(await offline.jupiter.quote(request(1n), best)).toEqual({
      kind: 'failed',
      reason: 'network',
    })
  })

  it('rejects with an AbortError when the Flow aborts the call', async () => {
    const { jupiter } = answering(oneSol)
    const call = jupiter.quote(request(1n), { ...best, signal: AbortSignal.abort() })
    await expect(call).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('sends every call through the budget', async () => {
    const { jupiter, calls, clock } = answering(oneSol)
    void jupiter.quote(request(1_000_000_000n), best)
    void jupiter.quote(request(2_000_000_000n), best)
    await clock.advance(5000)
    expect(calls.map((c) => c.at)).toEqual([START, START + 2200])
  })
})

describe('Jupiter adapter: Price v3', () => {
  const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
  const prices = { priority: Priority.prices }

  it('asks /price/v3 for the mints and answers USD per whole token', async () => {
    const { jupiter, calls } = answering(solJupPrices)
    const answer = await jupiter.prices([SOL, JUP], prices)
    const url = new URL(calls[0]!.url)
    expect(url.origin + url.pathname).toBe('https://api.jup.ag/price/v3')
    expect(url.searchParams.get('ids')).toBe(`${SOL},${JUP}`)
    expect(answer).toEqual({ kind: 'prices', prices: { [SOL]: 57.98412, [JUP]: 0.41207 } })
  })

  it('leaves out a mint Jupiter has no price for', async () => {
    const { jupiter } = jupiterAnswering(() =>
      Response.json({ [SOL]: { usdPrice: 57.98, decimals: 9 }, [JUP]: null }),
    )
    expect(await jupiter.prices([SOL, JUP], prices)).toEqual({
      kind: 'prices',
      prices: { [SOL]: 57.98 },
    })
  })

  it('answers rate-limited after a 429 and failed for a lost network', async () => {
    const { jupiter } = answering(limited)
    expect(await jupiter.prices([SOL], prices)).toMatchObject({ kind: 'rate-limited' })
    const offline = jupiterAnswering(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(await offline.jupiter.prices([SOL], prices)).toEqual({
      kind: 'failed',
      reason: 'network',
    })
  })

  it('goes through the same budget, after a best Quote waiting with it', async () => {
    const { jupiter, calls, clock } = jupiterAnswering((url) =>
      url.includes('/price/') ? replay(solJupPrices) : replay(oneSol),
    )
    void jupiter.quote(request(1n), best)
    void jupiter.prices([SOL], prices)
    void jupiter.quote(request(2n), best)
    await clock.advance(5000)
    expect(calls.map((c) => [new URL(c.url).pathname, c.at])).toEqual([
      ['/swap/v2/build', START],
      ['/swap/v2/build', START + 2200],
      ['/price/v3', START + 4400],
    ])
  })
})
