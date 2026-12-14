import { describe, expect, it } from 'vitest'
import forWallet from '../fixtures/review/build-1-sol-usdc-for-wallet.json'
import before from '../fixtures/review/get-multiple-accounts-1-sol-usdc.json'
import mints from '../fixtures/review/get-multiple-accounts-token-2022-mints.json'
import slippage from '../fixtures/review/simulate-1-sol-usdc-slippage.json'
import simulation from '../fixtures/review/simulate-1-sol-usdc.json'
import recentFees from '../fixtures/rpc/get-recent-prioritization-fees.json'
import { createBudget } from './adapters/jupiter/budget.ts'
import { createJupiter } from './adapters/jupiter/jupiter.ts'
import { replay } from './adapters/jupiter/replay.ts'
import { createRpc } from './adapters/rpc/rpc.ts'
import * as build from './adapters/solana/build.ts'
import { createSolanaChain, type Chain } from './adapters/solana/chain.ts'
import { readComputeBudget } from './model/priority-fee.ts'
import { Priority, type Quote, type QuoteAnswer, type QuoteRequest } from './model/quote.ts'
import { SOL, USDC, type Token } from './model/tokens.ts'
import { fakeClock, type FakeClock } from './test-clock.ts'
import { createPriorityFeeFlow } from './flow/priority-fee.ts'
import { createRecentSwaps } from './flow/recent-swaps.ts'
import { memoryStorage } from './test-wiring.ts'
import { canSign, createReviewFlow, minimumFell, type ReviewInput } from './flow/review.ts'

const ALICE = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'
const PROXY = 'https://routescope.marcinsieradzki.com/api/rpc'
const LAST_VALID = forWallet.response.body.blockhashWithMetadata.lastValidBlockHeight

async function savedQuote(): Promise<Quote> {
  const fetch = (async () => replay(forWallet)) as unknown as typeof globalThis.fetch
  const jupiter = createJupiter({ budget: createBudget({ fetch, clock: fakeClock() }) })
  const answer = await jupiter.quote(request(), { priority: Priority.review })
  if (answer.kind !== 'quote') throw new Error(answer.kind)
  return answer.quote
}

const request = (): QuoteRequest => ({
  inputMint: SOL.mint,
  outputMint: USDC.mint,
  amount: 1_000_000_000n,
  slippageBps: 50,
  taker: ALICE,
})

interface Call {
  method: string
  params: unknown[]
}

/**
 * The RPC proxy, answering from saved responses: the 1 SOL to USDC before-state, a block height
 * `blocksLeft` blocks before the blockhash expires, and `simulate` for the Simulation.
 */
function fakeProxy({
  simulate = simulation as { response: { body: object } },
  blocksLeft = 140,
  accounts = before as { response: { body: object } },
  down = false,
} = {}) {
  const calls: Call[] = []
  const state = { simulate, blocksLeft, accounts, down }
  const answerFor = (call: Call) => {
    switch (call.method) {
      case 'getMultipleAccounts':
        return state.accounts.response.body
      case 'simulateTransaction':
        return state.simulate.response.body
      case 'getBlockHeight':
        return { jsonrpc: '2.0', result: LAST_VALID - state.blocksLeft }
      case 'getRecentPrioritizationFees':
        return recentFees.response.body
      default:
        throw new Error(call.method)
    }
  }
  const fetch = (async (_url: string, init?: RequestInit) => {
    const call = JSON.parse(String(init?.body)) as Call & { id: number }
    calls.push(call)
    if (state.down) return new Response('', { status: 502 })
    return Response.json({ ...answerFor(call), id: call.id })
  }) as typeof globalThis.fetch
  return { rpc: createRpc({ fetch, url: PROXY }), calls, state }
}

/** Jupiter for the Review: each `/build` answers the next Quote from `next`. */
function fakeJupiter(next: () => Quote | QuoteAnswer) {
  const asked: { request: QuoteRequest; priority: Priority }[] = []
  return {
    asked,
    source: {
      async quote(request: QuoteRequest, call: { priority: Priority }): Promise<QuoteAnswer> {
        asked.push({ request, priority: call.priority })
        const answer = next()
        return 'kind' in answer ? answer : { kind: 'quote', quote: answer }
      },
    },
  }
}

function withMinimum(quote: Quote, minimum: bigint): Quote {
  return { ...quote, otherAmountThreshold: minimum }
}

async function setup({
  clock = fakeClock(),
  proxy = fakeProxy(),
  next,
  wrap = (chain) => chain,
}: {
  clock?: FakeClock
  proxy?: ReturnType<typeof fakeProxy>
  next?: () => Quote | QuoteAnswer
  /** Changes what the chain does, around the real one. */
  wrap?: (chain: Chain) => Chain
} = {}) {
  const quote = await savedQuote()
  const jupiter = fakeJupiter(next ?? (() => quote))
  // web3.js, already loaded, so each step settles in one tick of the fake clock.
  const chain = wrap(createSolanaChain({ rpc: proxy.rpc, load: async () => build }))
  const priorityFee = createPriorityFeeFlow({ source: chain, clock })
  const recent = createRecentSwaps({ chain, storage: memoryStorage(), clock })
  const wallet = { signAndSend: async () => ({ kind: 'rejected' }) as const }
  const review = createReviewFlow({
    quotes: jupiter.source,
    chain,
    priorityFee,
    clock,
    wallet,
    recent,
  })
  const input = (over: Partial<ReviewInput> = {}): ReviewInput => ({
    pay: SOL,
    receive: USDC,
    payAmount: 1_000_000_000n,
    slippageBps: 50,
    quote,
    quotedAt: clock.now(),
    live: true,
    ...over,
  })
  return { clock, proxy, jupiter, review, priorityFee, quote, input }
}

const methods = (calls: Call[]) => calls.map((c) => c.method)

describe('the Review, on a fake RPC', () => {
  it('reuses a fresh Quote built for the wallet, Simulates it and is ready to sign', async () => {
    const { clock, proxy, jupiter, review, input } = await setup()
    review.open(input(), ALICE)
    await clock.advance(0)

    const state = review.store.getState()
    expect(jupiter.asked).toEqual([])
    expect(state.status).toBe('ready')
    expect(canSign(state)).toBe(true)
    expect(state.nothingElse).toBe(true)
    expect(state.changes?.sol.swap).toBe(-1_000_000_000n)
    expect(state.changes?.tokens.map((t) => [t.mint, t.change])).toEqual([[USDC.mint, 57_990_412n]])
    expect(state.simulation).toMatchObject({ slot: 389_214_579, unitsConsumed: 124_754 })
    // One read of the before-state: the writable accounts, then the two mints.
    const read = proxy.calls.find((c) => c.method === 'getMultipleAccounts')!
    expect((read.params[0] as string[]).slice(-2)).toEqual([SOL.mint, USDC.mint])
    expect(methods(proxy.calls).filter((m) => m === 'simulateTransaction')).toHaveLength(1)
    const simulated = proxy.calls.find((c) => c.method === 'simulateTransaction')!
    expect(simulated.params[1]).toMatchObject({
      sigVerify: false,
      accounts: { addresses: (read.params[0] as string[]).slice(0, -2) },
    })
  })

  it('builds for the wallet at the top priority when the Quote was for the placeholder', async () => {
    const { clock, jupiter, review, input, quote } = await setup()
    review.open(input({ quote: { ...quote, taker: 'someone else' } }), ALICE)
    await clock.advance(0)
    expect(jupiter.asked).toEqual([{ request: request(), priority: Priority.review }])
    expect(review.store.getState().status).toBe('ready')
  })

  it('rebuilds a Quote older than 20 seconds before it Simulates', async () => {
    const { clock, jupiter, review, input } = await setup()
    const old = input({ quotedAt: clock.now() - 20_000 })
    review.open(old, ALICE)
    await clock.advance(0)
    expect(jupiter.asked).toHaveLength(1)
  })

  it('blocks signing when the Simulation fails, in plain words, with the log kept', async () => {
    const { clock, review, input } = await setup({ proxy: fakeProxy({ simulate: slippage }) })
    review.open(input(), ALICE)
    await clock.advance(0)
    const state = review.store.getState()
    expect(state.status).toBe('failed')
    expect(canSign(state)).toBe(false)
    expect(state.failure).toEqual({ kind: 'minimum-not-met' })
    expect(state.simulation?.logs.at(-1)).toContain('0x1771')
    expect(state.nothingElse).toBe(false)
  })

  it('says "RPC unavailable" when the proxy fails, and tries again', async () => {
    const proxy = fakeProxy({ down: true })
    const { clock, review, input } = await setup({ proxy })
    review.open(input(), ALICE)
    await clock.advance(0)
    expect(review.store.getState()).toMatchObject({ status: 'unavailable', problem: 'rpc' })
    proxy.state.down = false
    await clock.advance(5000)
    expect(review.store.getState().status).toBe('ready')
  })

  it('refuses a Token-2022 token that charges a transfer fee, and stops', async () => {
    const proxy = fakeProxy()
    const feeToken: Token = {
      symbol: 'FEE',
      name: 'Fee token',
      mint: 'FeeTokenCqk7j9ue8XDsjxq8zxqkyyvDKA8fNYSNSPJa',
      decimals: 6,
      token2022: true,
    }
    // The before-state ends with the mints: USDC, then the fee token.
    const accounts = structuredClone(before) as typeof before
    const states = accounts.response.body.result.value as unknown[]
    states.splice(-2, 2, ...mints.response.body.result.value.filter((_, i) => i !== 1))
    proxy.state.accounts = accounts
    const { clock, review, input } = await setup({ proxy })
    review.open(input({ pay: USDC, receive: feeToken }), ALICE)
    await clock.advance(0)
    expect(review.store.getState()).toMatchObject({
      status: 'refused',
      problem: 'transfer-fee',
      refusedMint: feeToken.mint,
    })
    expect(methods(proxy.calls)).not.toContain('simulateTransaction')
    await clock.advance(60_000)
    expect(review.store.getState().status).toBe('refused')
  })

  it('reads both mints even when the Built transaction writes one, and refuses a fee token', async () => {
    const proxy = fakeProxy()
    const feeToken: Token = {
      symbol: 'FEE',
      name: 'Fee token',
      mint: 'FeeTokenCqk7j9ue8XDsjxq8zxqkyyvDKA8fNYSNSPJa',
      decimals: 6,
      token2022: true,
    }
    const [usdcMint, , feeMint] = mints.response.body.result.value
    // The writable accounts, the fee token's mint among them, then the two mints.
    const accounts = structuredClone(before) as typeof before
    const states = accounts.response.body.result.value as unknown[]
    states.splice(-2, 2, feeMint, usdcMint, feeMint)
    proxy.state.accounts = accounts
    const { clock, review, input } = await setup({
      proxy,
      wrap: (chain) => ({
        ...chain,
        async build(quote) {
          const built = await chain.build(quote)
          return { ...built, writable: [...built.writable, feeToken.mint] }
        },
      }),
    })
    review.open(input({ pay: USDC, receive: feeToken }), ALICE)
    await clock.advance(0)
    const read = proxy.calls.find((c) => c.method === 'getMultipleAccounts')!
    expect((read.params[0] as string[]).slice(-3)).toEqual([
      feeToken.mint,
      USDC.mint,
      feeToken.mint,
    ])
    expect(review.store.getState()).toMatchObject({ status: 'refused', refusedMint: feeToken.mint })
  })

  it('says the transaction could not be built, and tries again', async () => {
    let failures = 1
    const { clock, review, input } = await setup({
      wrap: (chain) => ({
        ...chain,
        async build(quote) {
          if (failures-- > 0) throw new Error('Failed to fetch dynamically imported module')
          return chain.build(quote)
        },
      }),
    })
    review.open(input(), ALICE)
    await clock.advance(0)
    expect(review.store.getState()).toMatchObject({ status: 'unavailable', problem: 'build' })
    await clock.advance(5000)
    expect(review.store.getState().status).toBe('ready')
  })

  it('says Jupiter is unavailable when asking it throws, and tries again', async () => {
    const quote = await savedQuote()
    let failures = 1
    const { clock, review, input } = await setup({
      next: () => {
        if (failures-- > 0) throw new Error('boom')
        return quote
      },
    })
    review.open(input({ quotedAt: clock.now() - 30_000 }), ALICE)
    await clock.advance(0)
    expect(review.store.getState()).toMatchObject({ status: 'unavailable', problem: 'jupiter' })
    await clock.advance(5000)
    expect(review.store.getState().status).toBe('ready')
  })

  it('reads a Simulation that throws as "RPC unavailable", and tries again', async () => {
    let failures = 1
    const { clock, review, input } = await setup({
      wrap: (chain) => ({
        ...chain,
        async simulate(...args) {
          if (failures-- > 0) throw new TypeError('Cannot read properties of undefined')
          return chain.simulate(...args)
        },
      }),
    })
    review.open(input(), ALICE)
    await clock.advance(0)
    expect(review.store.getState()).toMatchObject({ status: 'unavailable', problem: 'rpc' })
    await clock.advance(5000)
    expect(review.store.getState().status).toBe('ready')
  })
})

describe('the Priority fee in the Built transaction', () => {
  it('sets the compute unit price to the Settings level, keeping the limit (ADR 0015)', async () => {
    const { clock, review, priorityFee, input, quote } = await setup()
    priorityFee.refresh()
    await clock.advance(0)
    const levels = priorityFee.store.getState().levels!
    priorityFee.store.getState().choose('high')
    review.open(input(), ALICE)
    await clock.advance(0)

    const { built, priorityFee: lamports } = review.store.getState()
    const budget = readComputeBudget(built!.quote.instructions.computeBudgetInstructions)
    const jupiters = readComputeBudget(quote.instructions.computeBudgetInstructions)
    expect(budget).toEqual({ unitLimit: jupiters.unitLimit, microLamportsPerCu: levels.high })
    expect(lamports).toBe((jupiters.unitLimit! * levels.high + 999_999n) / 1_000_000n)
  })

  it('keeps Jupiter’s price when Settings says so', async () => {
    const { clock, review, input, quote } = await setup()
    review.open(input(), ALICE)
    await clock.advance(0)
    const { built, priorityFee } = review.store.getState()
    expect(built!.quote.instructions.computeBudgetInstructions).toEqual(
      quote.instructions.computeBudgetInstructions,
    )
    expect(priorityFee).toBe(613_568n)
  })
})

describe('rebuilding while the Review is open', () => {
  it('rebuilds and Simulates again every 20 seconds', async () => {
    const { clock, proxy, jupiter, review, input } = await setup()
    review.open(input(), ALICE)
    await clock.advance(19_999)
    expect(jupiter.asked).toHaveLength(0)
    await clock.advance(1)
    expect(jupiter.asked).toHaveLength(1)
    expect(methods(proxy.calls).filter((m) => m === 'simulateTransaction')).toHaveLength(2)
    expect(review.store.getState().status).toBe('ready')
  })

  it('rebuilds early when the blockhash is within 30 blocks of expiry', async () => {
    const { clock, jupiter, review, input } = await setup({ proxy: fakeProxy({ blocksLeft: 40 }) })
    review.open(input(), ALICE)
    await clock.advance(0)
    // Ten blocks to the margin, at most 400 ms each.
    await clock.advance(3999)
    expect(jupiter.asked).toHaveLength(0)
    await clock.advance(1)
    expect(jupiter.asked).toHaveLength(1)
  })

  it('stops after 2 minutes, and "Refresh quote" starts it again', async () => {
    const { clock, jupiter, review, input } = await setup()
    review.open(input(), ALICE)
    await clock.advance(120_000)
    const rebuilt = jupiter.asked.length
    expect(rebuilt).toBe(5)
    expect(review.store.getState().status).toBe('paused')
    expect(canSign(review.store.getState())).toBe(false)
    await clock.advance(60_000)
    expect(jupiter.asked).toHaveLength(rebuilt)

    review.store.getState().refresh()
    await clock.advance(0)
    expect(jupiter.asked).toHaveLength(rebuilt + 1)
    expect(review.store.getState().status).toBe('ready')
  })

  it('stops while the tab is hidden', async () => {
    const { clock, jupiter, review, input } = await setup()
    review.open(input(), ALICE)
    await clock.advance(0)
    review.setVisible(false)
    expect(review.store.getState().status).toBe('paused')
    await clock.advance(60_000)
    expect(jupiter.asked).toHaveLength(0)
    review.setVisible(true)
    expect(review.store.getState().status).toBe('paused')
  })

  it('stops when closed', async () => {
    const { clock, jupiter, review, input } = await setup()
    review.open(input(), ALICE)
    await clock.advance(0)
    review.store.getState().close()
    await clock.advance(60_000)
    expect(jupiter.asked).toHaveLength(0)
    expect(review.store.getState().status).toBe('closed')
  })

  it('marks "Updated quote" and needs a fresh press when Minimum received fell', async () => {
    const quote = await savedQuote()
    const minimums = [57_701_913n, 57_650_000n]
    const { clock, review, input } = await setup({
      next: () => withMinimum(quote, minimums.shift() ?? 57_650_000n),
    })
    review.open(input({ quote: withMinimum(quote, 57_701_913n) }), ALICE)
    await clock.advance(20_000)
    let state = review.store.getState()
    expect(state.updated).toBe(false)
    expect(canSign(state)).toBe(true)

    await clock.advance(20_000)
    state = review.store.getState()
    expect(state.updated).toBe(true)
    expect(state.status).toBe('ready')
    expect(minimumFell(state)).toBe(true)
    expect(canSign(state)).toBe(false)

    state.accept()
    state = review.store.getState()
    expect(minimumFell(state)).toBe(false)
    expect(canSign(state)).toBe(true)
  })

  it('takes a Minimum received that rose without a press, still marking "Updated quote"', async () => {
    const quote = await savedQuote()
    const { clock, review, input } = await setup({
      next: () => withMinimum(quote, 57_800_000n),
    })
    review.open(input(), ALICE)
    await clock.advance(20_000)
    const state = review.store.getState()
    expect(state.updated).toBe(true)
    expect(canSign(state)).toBe(true)
  })
})
