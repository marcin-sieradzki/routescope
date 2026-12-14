import { describe, expect, it } from 'vitest'
import build429 from '../fixtures/jupiter/build-429.json'
import oneSol from '../fixtures/jupiter/build-1-sol-usdc.json'
import twoFiftySol from '../fixtures/jupiter/build-250-sol-usdc.json'
import bisonFiOnly from '../fixtures/jupiter/build-5000-sol-usdc-bisonfi.json'
import raydiumOnly from '../fixtures/jupiter/build-5000-sol-usdc-raydium-clmm.json'
import scorchNoRoute from '../fixtures/jupiter/build-5000-sol-usdc-scorch-no-route.json'
import whirlpoolOnly from '../fixtures/jupiter/build-5000-sol-usdc-whirlpool.json'
import fiveThousandSol from '../fixtures/jupiter/build-5000-sol-usdc.json'
import noRoute from '../fixtures/jupiter/build-no-route.json'
import prices from '../fixtures/jupiter/price-sol-jup.json'
import jupMint from '../fixtures/jupiter/tokens-search-jup-mint.json'
import usd from '../fixtures/jupiter/tokens-search-usd.json'
import forWallet from '../fixtures/review/build-1-sol-usdc-for-wallet.json'
import before from '../fixtures/review/get-multiple-accounts-1-sol-usdc.json'
import slippage from '../fixtures/review/simulate-1-sol-usdc-slippage.json'
import simulation from '../fixtures/review/simulate-1-sol-usdc.json'
import balance from '../fixtures/rpc/get-balance.json'
import blockHeight from '../fixtures/rpc/get-block-height.json'
import fees from '../fixtures/rpc/get-recent-prioritization-fees.json'
import tokenAccounts from '../fixtures/rpc/get-token-accounts-by-owner-token.json'
import token2022Accounts from '../fixtures/rpc/get-token-accounts-by-owner-token-2022.json'
import { replay, type SavedAnswer } from '../src/adapters/jupiter/replay.ts'
import { fakeClock, type FakeClock } from '../src/test-clock.ts'
import { capturePlan, type CaptureContext, type Recorded } from './plan.ts'

const ALICE = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'
const RPC_URL = 'http://localhost:5173/api/rpc'

type Saved = SavedAnswer & { request: { url: string; body?: unknown } }

const JUPITER: Saved[] = [
  oneSol,
  twoFiftySol,
  fiveThousandSol,
  bisonFiOnly,
  whirlpoolOnly,
  raydiumOnly,
  scorchNoRoute,
  noRoute,
  prices,
  usd,
  jupMint,
  forWallet,
]

/** Jupiter answering from the fixtures by URL; any other URL is a 404 the test will show. */
function fakeJupiter(extra: Record<string, Saved> = {}) {
  const asked: string[] = []
  const fetch = (async (input: string | URL | Request) => {
    const url = String(input)
    asked.push(url)
    const saved = extra[url] ?? JUPITER.find((s) => s.request.url === url)
    return saved ? replay(saved) : new Response('not in the fixtures', { status: 404 })
  }) as typeof globalThis.fetch
  return { fetch, asked }
}

/** The proxy answering only a request body exactly as a fixture recorded it. */
function fakeProxy(saved: Saved[], byMethod: Record<string, Saved> = {}) {
  const fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { method: string }
    const match =
      saved.find((s) => JSON.stringify(s.request.body) === JSON.stringify(body)) ??
      byMethod[body.method]
    return match ? replay(match) : new Response('{"error":"no such fixture"}', { status: 404 })
  }) as typeof globalThis.fetch
  return fetch
}

function context(clock: FakeClock, overrides: Partial<CaptureContext> = {}): CaptureContext {
  return {
    jupiterFetch: fakeJupiter().fetch,
    rpcFetch: fakeProxy([]),
    rpcUrl: RPC_URL,
    clock,
    wallet: null,
    signatures: [],
    spacingMs: 0,
    ...overrides,
  }
}

/** Runs a step, moving the fake clock along while it waits. */
async function run(clock: FakeClock, step: { run(): Promise<Recorded[]> }) {
  let settled: { ok: true; value: Recorded[] } | { ok: false; error: unknown } | null = null
  step.run().then(
    (value) => (settled = { ok: true, value }),
    (error: unknown) => (settled = { ok: false, error }),
  )
  while (!settled) await clock.advance(1000)
  const outcome = settled as { ok: true; value: Recorded[] } | { ok: false; error: unknown }
  if (!outcome.ok) throw outcome.error
  return outcome.value
}

const stepOf = (ctx: CaptureContext, id: string) => {
  const step = capturePlan(ctx).steps.find((s) => s.id === id)
  if (!step) throw new Error(`no step ${id}`)
  return step
}

const byFile = (recorded: Recorded[]) => Object.fromEntries(recorded.map((r) => [r.file, r]))

describe('the capture plan, against saved answers', () => {
  it('asks the presets exactly as the fixtures it replaces were asked, and keeps their answers', async () => {
    const clock = fakeClock(Date.UTC(2026, 11, 15, 9, 30))
    const ctx = context(clock)
    const recorded = byFile([
      ...(await run(clock, stepOf(ctx, 'quote-1'))),
      ...(await run(clock, stepOf(ctx, 'quote-5000'))),
    ])
    for (const [file, saved] of [
      ['jupiter/build-1-sol-usdc.json', oneSol],
      ['jupiter/build-5000-sol-usdc.json', fiveThousandSol],
      ['jupiter/build-5000-sol-usdc-bisonfi.json', bisonFiOnly],
      ['jupiter/build-5000-sol-usdc-whirlpool.json', whirlpoolOnly],
      ['jupiter/build-5000-sol-usdc-raydium-clmm.json', raydiumOnly],
      ['jupiter/build-5000-sol-usdc-scorch-no-route.json', scorchNoRoute],
    ] as const) {
      const r = recorded[file]!
      expect(r.problem, file).toBeNull()
      expect(r.capture.request).toEqual(saved.request)
      expect(r.capture.response).toEqual(saved.response)
      // The time of its own Capture, as an ISO date, on the day it was recorded.
      expect(r.capture.capturedAt).toMatch(/^2026-12-15T09:3\d:\d\d\.\d{3}Z$/)
    }
  })

  it('also records the Single-DEX alternatives the app asks for, named by DEX', async () => {
    const clock = fakeClock()
    const jupiter = fakeJupiter()
    const ctx = context(clock, { jupiterFetch: jupiter.fetch })
    const recorded = await run(clock, stepOf(ctx, 'quote-1'))
    // 1 SOL goes through one BisonFi Pool, so the app asks the fixed list (ADR 0007).
    expect(recorded.map((r) => r.file)).toEqual([
      'jupiter/build-1-sol-usdc.json',
      'jupiter/build-1-sol-usdc-whirlpool.json',
      'jupiter/build-1-sol-usdc-raydium-clmm.json',
      'jupiter/build-1-sol-usdc-meteora-dlmm.json',
    ])
    expect(jupiter.asked[1]).toContain('&dexes=Whirlpool')
    expect(jupiter.asked[2]).toContain('&dexes=Raydium+CLMM')
  })

  it('does not pass off an unexpected answer as the fixture it would replace', async () => {
    const clock = fakeClock()
    const ctx = context(clock, {
      jupiterFetch: fakeJupiter({ [scorchNoRoute.request.url]: { ...whirlpoolOnly } }).fetch,
    })
    const recorded = byFile(await run(clock, stepOf(ctx, 'quote-5000')))
    expect(recorded['jupiter/build-5000-sol-usdc-scorch-no-route.json']!.problem).toBe(
      'expected no-route, Jupiter answered quote',
    )
  })

  it('records the no-route, price and token search answers', async () => {
    const clock = fakeClock()
    const ctx = context(clock)
    const recorded = [
      ...(await run(clock, stepOf(ctx, 'no-route'))),
      ...(await run(clock, stepOf(ctx, 'prices'))),
      ...(await run(clock, stepOf(ctx, 'tokens'))),
    ]
    expect(recorded.map((r) => [r.file, r.problem, r.capture.request.url])).toEqual([
      ['jupiter/build-no-route.json', null, noRoute.request.url],
      ['jupiter/price-sol-jup.json', null, prices.request.url],
      ['jupiter/tokens-search-usd.json', null, usd.request.url],
      ['jupiter/tokens-search-jup-mint.json', null, jupMint.request.url],
    ])
  })

  it('paces Jupiter through the budget: one call per 2.2 s', async () => {
    const clock = fakeClock()
    const times: number[] = []
    const jupiter = fakeJupiter()
    const ctx = context(clock, {
      spacingMs: undefined,
      jupiterFetch: (async (input: string) => {
        times.push(clock.now())
        return jupiter.fetch(input)
      }) as typeof globalThis.fetch,
    })
    await run(clock, stepOf(ctx, 'quote-1'))
    expect(times.slice(1).map((t, i) => t - times[i]!)).toEqual([2200, 2200, 2200])
  })

  it('asks the proxy what the fixtures recorded, for the typed wallet, at the production URL', async () => {
    const clock = fakeClock()
    const ctx = context(clock, {
      wallet: ALICE,
      rpcFetch: fakeProxy([balance, tokenAccounts, token2022Accounts, blockHeight, fees]),
    })
    const recorded = byFile([
      ...(await run(clock, stepOf(ctx, 'chain'))),
      ...(await run(clock, stepOf(ctx, 'wallet'))),
    ])
    for (const [file, saved] of [
      ['rpc/get-balance.json', balance],
      ['rpc/get-token-accounts-by-owner-token.json', tokenAccounts],
      ['rpc/get-token-accounts-by-owner-token-2022.json', token2022Accounts],
      ['rpc/get-block-height.json', blockHeight],
      ['rpc/get-recent-prioritization-fees.json', fees],
    ] as const) {
      expect(recorded[file]!.problem, file).toBeNull()
      expect(recorded[file]!.capture.request).toEqual(saved.request)
      expect(recorded[file]!.capture.response).toEqual(saved.response)
    }
    // The wallet, its USDC account and its JUP account; no fixture answers, so it is not saved.
    const many = recorded['rpc/get-multiple-accounts.json']!
    expect((many.capture.request.body as { params: unknown[] }).params[0]).toEqual([
      ALICE,
      '2uBgn6bmw95ThCVGVbnXhaxDMWoR1VxeC5QSjQFXyEGx',
      '7CR53T2D5gAF1jzDC7R6mYhRWbcTU3ae6jmFhLCp4vGv',
    ])
    expect(many.problem).toBe('RPC unavailable: refused (404)')
  })

  it('needs a wallet address before any wallet step runs', async () => {
    const clock = fakeClock()
    const ctx = context(clock, { wallet: 'not-an-address' })
    await expect(run(clock, stepOf(ctx, 'wallet'))).rejects.toThrow('Type a wallet address first')
  })

  it('records the Review as the app runs it: build for the wallet, before-state, Simulation', async () => {
    const clock = fakeClock()
    const ctx = context(clock, { wallet: ALICE, rpcFetch: fakeProxy([before, simulation]) })
    const recorded = await run(clock, stepOf(ctx, 'review'))
    expect(recorded.map((r) => [r.file, r.problem])).toEqual([
      ['review/build-1-sol-usdc-for-wallet.json', null],
      ['review/get-multiple-accounts-1-sol-usdc.json', null],
      ['review/simulate-1-sol-usdc.json', null],
    ])
    expect(recorded[0]!.capture.request).toEqual(forWallet.request)
    expect(recorded[1]!.capture.request).toEqual(before.request)
    expect(recorded[2]!.capture.request).toEqual(simulation.request)
  })

  it('Simulates a 0 bps Quote after a wait until the Minimum received is not met', async () => {
    const clock = fakeClock()
    const zeroBps = forWallet.request.url.replace('slippageBps=50', 'slippageBps=0')
    let simulations = 0
    const ctx = context(clock, {
      wallet: ALICE,
      slippage: { waitMs: 20_000, tries: 3 },
      jupiterFetch: fakeJupiter({ [zeroBps]: forWallet }).fetch,
      rpcFetch: (async (input: string, init?: RequestInit) => {
        simulations++
        return simulations === 1
          ? fakeProxy([], { simulateTransaction: simulation })(input, init)
          : fakeProxy([], { simulateTransaction: slippage })(input, init)
      }) as typeof globalThis.fetch,
    })
    const started = clock.now()
    const [recorded] = await run(clock, stepOf(ctx, 'review-minimum'))
    expect(simulations).toBe(2)
    expect(clock.now() - started).toBeGreaterThanOrEqual(40_000)
    expect(recorded!.file).toBe('review/simulate-1-sol-usdc-slippage.json')
    expect(recorded!.problem).toBeNull()
    expect(recorded!.capture.response).toEqual(slippage.response)
  })

  it('captures a 429 by bursting the 1 SOL Quote past the budget', async () => {
    const clock = fakeClock()
    let calls = 0
    const ctx = context(clock, {
      jupiterFetch: (async () =>
        ++calls < 15 ? replay(oneSol) : replay(build429)) as typeof globalThis.fetch,
    })
    const [recorded] = await run(clock, capturePlan(ctx).limit)
    expect(recorded!.file).toBe('jupiter/build-429.json')
    expect(recorded!.capture.request).toEqual(build429.request)
    expect(recorded!.capture.response).toEqual(build429.response)
  })
})
