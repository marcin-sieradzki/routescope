// The Demo chain seam (docs/testing-seams.md, 8): a Quote, the Demo wallet's balances and a Demo
// outcome in; the Swap's states, its Simulation, Balance changes and Confirmation out, driven
// through the Swap flow as the demo wires it. Nothing here calls the network.
import { describe, expect, it } from 'vitest'
import fiveThousandSol from '../fixtures/jupiter/build-5000-sol-usdc.json'
import { createDemoChain, DEMO_DELAYS } from './adapters/demo/demo-chain.ts'
import { createDemoWallet, DEMO_APPROVAL_MS } from './adapters/demo/demo-wallet.ts'
import { createBudget } from './adapters/jupiter/budget.ts'
import { createJupiter } from './adapters/jupiter/jupiter.ts'
import { replay } from './adapters/jupiter/replay.ts'
import { createDemoOutcome, type DemoOutcome } from './flow/demo-outcome.ts'
import { createPriorityFeeFlow } from './flow/priority-fee.ts'
import { createRecentSwaps } from './flow/recent-swaps.ts'
import { createReviewFlow, type ReviewInput } from './flow/review.ts'
import { Priority, PLACEHOLDER_TAKER, type Quote } from './model/quote.ts'
import { fees } from './model/swap.ts'
import { LISTED, SOL, USDC, type Token } from './model/tokens.ts'
import { fakeClock } from './test-clock.ts'
import { memoryStorage } from './test-wiring.ts'

const WIF = LISTED.find((t) => t.symbol === 'WIF')!
const JUP = LISTED.find((t) => t.symbol === 'JUP')!

async function savedQuote(): Promise<Quote> {
  const fetch = (async () => replay(fiveThousandSol)) as unknown as typeof globalThis.fetch
  const jupiter = createJupiter({ budget: createBudget({ fetch, clock: fakeClock() }) })
  const answer = await jupiter.quote(
    {
      inputMint: SOL.mint,
      outputMint: USDC.mint,
      amount: 5_000_000_000_000n,
      slippageBps: 50,
      taker: PLACEHOLDER_TAKER,
    },
    { priority: Priority.review },
  )
  if (answer.kind !== 'quote') throw new Error(answer.kind)
  return answer.quote
}

/** The demo's Swap flow: the Demo wallet and the Demo chain, on a fake clock. */
async function setup({
  outcome = 'success',
  pay = SOL,
  receive = USDC,
  edit = (quote) => quote,
}: {
  outcome?: DemoOutcome
  pay?: Token
  receive?: Token
  edit?: (quote: Quote) => Quote
} = {}) {
  const clock = fakeClock()
  const quote = edit(await savedQuote())
  const control = createDemoOutcome()
  control.store.getState().choose(outcome)
  const read = () => control.store.getState().outcome
  const wallet = createDemoWallet({
    address: PLACEHOLDER_TAKER,
    random: (bytes) => bytes.fill(9),
    outcome: read,
    clock,
    onSent: (transaction, signature) => chain.sent(transaction, signature),
  })
  const chain = createDemoChain({
    address: PLACEHOLDER_TAKER,
    wallet,
    outcome: read,
    clock,
    feesOf: (q) => fees(q),
    tokenOf: (mint) =>
      [pay, receive].some((t) => t.mint === mint)
        ? { decimals: [pay, receive].find((t) => t.mint === mint)!.decimals, program: 'token' }
        : null,
  })
  const quotes = {
    async quote() {
      return { kind: 'quote', quote } as const
    },
  }
  const priorityFee = createPriorityFeeFlow({ source: chain, clock })
  const recent = createRecentSwaps({ chain, storage: memoryStorage(), clock })
  const review = createReviewFlow({ quotes, chain, priorityFee, clock, wallet, recent })
  recent.setWallet(PLACEHOLDER_TAKER)
  const input: ReviewInput = {
    pay,
    receive,
    payAmount: quote.inAmount,
    slippageBps: 50,
    quote,
    quotedAt: clock.now(),
    live: true,
  }
  return { clock, quote, control, wallet, review, recent, priorityFee, input }
}

type Setup = Awaited<ReturnType<typeof setup>>

/** Opens the Review and lets the Demo chain build, read and Simulate. */
async function reviewed(t: Setup) {
  t.review.open(t.input, PLACEHOLDER_TAKER)
  expect(t.review.store.getState().status).toBe('building')
  await t.clock.advance(DEMO_DELAYS.build)
  expect(t.review.store.getState().status).toBe('simulating')
  await t.clock.advance(DEMO_DELAYS.read + DEMO_DELAYS.simulate)
}

/** Presses "Sign in wallet" and lets the Demo wallet answer. */
async function signed(t: Setup) {
  t.review.store.getState().sign()
  expect(t.review.store.getState().status).toBe('signing')
  await t.clock.advance(DEMO_APPROVAL_MS)
}

describe('the Demo chain, through the Swap flow', () => {
  it('success: Simulates the Quote, signs, confirms in a slot and writes the balances it showed', async () => {
    const t = await setup()
    const start = t.wallet.holdings()
    await reviewed(t)
    const state = t.review.store.getState()
    expect(state.status).toBe('ready')
    expect(state.failure).toBeNull()
    expect(state.nothingElse).toBe(true)
    expect(state.simulation?.logs[0]).toBe('Demo: derived from the Quote, not run on mainnet')
    expect(state.simulation?.slot).toBeGreaterThan(389_000_000)
    const { networkFee, priorityFee } = fees(t.quote)
    const changes = state.changes!
    expect(changes.sol).toMatchObject({
      before: 6_000_000_000_000n,
      swap: -5_000_000_000_000n,
      networkFee,
      priorityFee,
      rent: 0n,
      change: -5_000_000_000_000n - networkFee - priorityFee,
    })
    expect(changes.tokens).toEqual([
      expect.objectContaining({
        mint: USDC.mint,
        before: 50_000_000_000n,
        change: 289_928_027_683n,
        opened: false,
      }),
    ])
    expect(changes.authority).toEqual([])

    await signed(t)
    expect(t.review.store.getState().status).toBe('sending')
    expect(t.recent.store.getState().swaps[0]).toMatchObject({
      status: 'sending',
      pay: { symbol: 'SOL', amount: 5_000_000_000_000n },
      receive: { symbol: 'USDC', amount: 289_928_027_683n },
    })
    // Nothing moves until the Swap is confirmed.
    expect(t.wallet.holdings()).toBe(start)

    await t.clock.advance(2000 + DEMO_DELAYS.status)
    const done = t.review.store.getState()
    expect(done.status).toBe('confirmed')
    expect(done.sent?.slot).toBeGreaterThan(389_000_000)
    expect(t.recent.store.getState().swaps[0]!.status).toBe('confirmed')

    // The Demo wallet's balances after match the Balance changes shown.
    const after = t.wallet.holdings()
    expect(after.lamports).toBe(changes.sol.after)
    expect(after.tokens.find((x) => x.mint === USDC.mint)!.amount).toBe(changes.tokens[0]!.after)
    expect(after.tokens.find((x) => x.mint === JUP.mint)).toEqual(
      start.tokens.find((x) => x.mint === JUP.mint),
    )
  })

  it('success into a token the wallet has no account for: opens one and charges its Rent', async () => {
    const t = await setup({
      receive: WIF,
      edit: (quote) => ({ ...quote, outputMint: WIF.mint, outAmount: 2_150_000_000_000n }),
    })
    await reviewed(t)
    const { changes, nothingElse } = t.review.store.getState()
    expect(changes!.sol.rent).toBe(2_039_280n)
    expect(changes!.sol.swap).toBe(-5_000_000_000_000n)
    expect(changes!.tokens).toEqual([
      expect.objectContaining({
        mint: WIF.mint,
        before: 0n,
        change: 2_150_000_000_000n,
        opened: true,
      }),
    ])
    expect(nothingElse).toBe(true)

    await signed(t)
    await t.clock.advance(2000 + DEMO_DELAYS.status)
    expect(t.review.store.getState().status).toBe('confirmed')
    const wif = t.wallet.holdings().tokens.find((x) => x.mint === WIF.mint)
    expect(wif).toMatchObject({ amount: 2_150_000_000_000n, decimals: WIF.decimals })
    expect(t.wallet.holdings().lamports).toBe(changes!.sol.after)
  })

  it('Minimum received not met: the Simulation fails, signing is blocked and nothing moves', async () => {
    const t = await setup({ outcome: 'minimum-not-met' })
    const start = t.wallet.holdings()
    await reviewed(t)
    const state = t.review.store.getState()
    expect(state.status).toBe('failed')
    expect(state.failure).toEqual({ kind: 'minimum-not-met' })
    expect(state.changes).toBeNull()
    state.sign()
    expect(t.review.store.getState().status).toBe('failed')
    expect(t.wallet.holdings()).toBe(start)
  })

  it('rejected in the wallet: says nothing was sent and keeps no Recent swap', async () => {
    const t = await setup({ outcome: 'rejected' })
    const start = t.wallet.holdings()
    await reviewed(t)
    expect(t.review.store.getState().status).toBe('ready')
    await signed(t)
    expect(t.review.store.getState().status).toBe('rejected')
    expect(t.recent.store.getState().swaps).toEqual([])
    expect(t.wallet.holdings()).toBe(start)
  })

  it('Expired: sent, never confirmed, then Expired once the block height passes its blockhash', async () => {
    const t = await setup({ outcome: 'expired' })
    const start = t.wallet.holdings()
    await reviewed(t)
    await signed(t)
    expect(t.review.store.getState().status).toBe('sending')
    await t.clock.advance(DEMO_DELAYS.expire - 2000)
    expect(t.review.store.getState().status).toBe('sending')
    await t.clock.advance(6000)
    expect(t.review.store.getState().status).toBe('expired')
    expect(t.recent.store.getState().swaps[0]!.status).toBe('expired')
    expect(t.wallet.holdings()).toBe(start)
  })

  it('a Swap sent under Minimum received not met lands and fails, paying only the fees', async () => {
    const t = await setup()
    await reviewed(t)
    // Picked after the Simulation, without checking again: the chain still follows it.
    t.control.store.getState().choose('minimum-not-met')
    await signed(t)
    await t.clock.advance(2000 + DEMO_DELAYS.status)
    expect(t.review.store.getState().status).toBe('landed-failed')
    const { networkFee, priorityFee } = fees(t.quote)
    expect(t.wallet.holdings().lamports).toBe(6_000_000_000_000n - networkFee - priorityFee)
  })

  it('more than the Demo wallet holds: the Simulation says there is not enough', async () => {
    const t = await setup({
      pay: JUP,
      edit: (quote) => ({ ...quote, inputMint: JUP.mint, inAmount: 9_000_000_000n }),
    })
    await reviewed(t)
    expect(t.review.store.getState()).toMatchObject({
      status: 'failed',
      failure: { kind: 'not-enough-token' },
    })
  })

  it('gives Low, Medium and High Priority fees from a mainnet-like spread', async () => {
    const t = await setup()
    t.review.open(t.input, PLACEHOLDER_TAKER)
    await t.clock.advance(DEMO_DELAYS.read)
    expect(t.priorityFee.store.getState()).toMatchObject({
      status: 'ready',
      levels: { low: 1000n, medium: 5000n, high: 100_000n },
    })
  })
})

describe('the Demo wallet', () => {
  it('sends with a pretend signature after a pretend approval', async () => {
    const t = await setup()
    await reviewed(t)
    await signed(t)
    expect(t.review.store.getState().sent?.signature).toMatch(/^[1-9A-HJ-NP-Za-km-z]{86,88}$/)
  })
})
