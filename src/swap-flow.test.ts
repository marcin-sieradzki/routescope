import { describe, expect, it } from 'vitest'
import forWallet from '../fixtures/review/build-1-sol-usdc-for-wallet.json'
import before from '../fixtures/review/get-multiple-accounts-1-sol-usdc.json'
import simulation from '../fixtures/review/simulate-1-sol-usdc.json'
import recentFees from '../fixtures/rpc/get-recent-prioritization-fees.json'
import { createBudget } from './adapters/jupiter/budget.ts'
import { createJupiter } from './adapters/jupiter/jupiter.ts'
import { replay } from './adapters/jupiter/replay.ts'
import { createRpc, type SignatureStatus } from './adapters/rpc/rpc.ts'
import * as build from './adapters/solana/build.ts'
import { createSolanaChain } from './adapters/solana/chain.ts'
import type { SendAnswer } from './adapters/wallet/wallet-standard.ts'
import { createPriorityFeeFlow } from './flow/priority-fee.ts'
import { createRecentSwaps } from './flow/recent-swaps.ts'
import { createReviewFlow, type ReviewInput } from './flow/review.ts'
import { Priority, type Quote } from './model/quote.ts'
import { SOL, USDC } from './model/tokens.ts'
import { fakeClock } from './test-clock.ts'
import { memoryStorage, PROXY } from './test-wiring.ts'

const ALICE = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'
const BOB = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM'
const LAST_VALID = forWallet.response.body.blockhashWithMetadata.lastValidBlockHeight
const SIGNATURE =
  '5h3QmJ8y7Wq1nZ4vR2xT6pK9cB3dF8gH1jL5mN7qS2uV4wX6yZ8aB1cD3eF5gH7jK9mN2pQ4rS6tU8vW1xV9a'
const KEY = `routescope:recent-swaps:${ALICE}`

interface Call {
  method: string
  params: unknown[]
}

/**
 * The RPC proxy: the Review's saved reads and Simulation, then `statuses` for
 * `getSignatureStatuses` and a block height `blocksLeft` before the blockhash expires.
 */
function fakeProxy() {
  const calls: Call[] = []
  const state = {
    blocksLeft: 140,
    statuses: {} as Record<string, SignatureStatus>,
  }
  const answerFor = (call: Call) => {
    switch (call.method) {
      case 'getMultipleAccounts':
        return before.response.body
      case 'simulateTransaction':
        return simulation.response.body
      case 'getBlockHeight':
        return { jsonrpc: '2.0', result: LAST_VALID - state.blocksLeft }
      case 'getRecentPrioritizationFees':
        return recentFees.response.body
      case 'getSignatureStatuses':
        return {
          jsonrpc: '2.0',
          result: {
            context: { slot: 389_214_700 },
            value: (call.params[0] as string[]).map((s) => {
              const status = state.statuses[s]
              return status ? { ...status, confirmations: 0, status: { Ok: null } } : null
            }),
          },
        }
      default:
        throw new Error(call.method)
    }
  }
  const fetch = (async (_url: string, init?: RequestInit) => {
    const call = JSON.parse(String(init?.body)) as Call & { id: number }
    calls.push(call)
    return Response.json({ ...answerFor(call), id: call.id })
  }) as typeof globalThis.fetch
  return { rpc: createRpc({ fetch, url: PROXY }), calls, state }
}

/** A Wallet port that answers each `signAndSend` when the test says so. */
function fakeWallet() {
  const signed: Uint8Array[] = []
  const from: string[] = []
  let answer: (value: SendAnswer) => void = () => {}
  return {
    signed,
    from,
    answer: (value: SendAnswer) => answer(value),
    port: {
      signAndSend(bytes: Uint8Array, account: string) {
        signed.push(bytes)
        from.push(account)
        return new Promise<SendAnswer>((resolve) => (answer = resolve))
      },
    },
  }
}

async function savedQuote(): Promise<Quote> {
  const fetch = (async () => replay(forWallet)) as unknown as typeof globalThis.fetch
  const jupiter = createJupiter({ budget: createBudget({ fetch, clock: fakeClock() }) })
  const answer = await jupiter.quote(
    {
      inputMint: SOL.mint,
      outputMint: USDC.mint,
      amount: 1_000_000_000n,
      slippageBps: 50,
      taker: ALICE,
    },
    { priority: Priority.review },
  )
  if (answer.kind !== 'quote') throw new Error(answer.kind)
  return answer.quote
}

async function setup({
  storage = memoryStorage(),
  statuses = {},
}: {
  storage?: ReturnType<typeof memoryStorage>
  statuses?: Record<string, SignatureStatus>
} = {}) {
  const clock = fakeClock()
  const proxy = fakeProxy()
  Object.assign(proxy.state.statuses, statuses)
  const wallet = fakeWallet()
  const quote = await savedQuote()
  const built: Priority[] = []
  const quotes = {
    async quote(_request: unknown, call: { priority: Priority }) {
      built.push(call.priority)
      return { kind: 'quote', quote } as const
    },
  }
  const chain = createSolanaChain({ rpc: proxy.rpc, load: async () => build })
  const priorityFee = createPriorityFeeFlow({ source: chain, clock })
  const recent = createRecentSwaps({ chain, storage, clock })
  const review = createReviewFlow({
    quotes,
    chain,
    priorityFee,
    clock,
    wallet: wallet.port,
    recent,
  })
  const input: ReviewInput = {
    pay: SOL,
    receive: USDC,
    payAmount: 1_000_000_000n,
    slippageBps: 50,
    quote,
    quotedAt: clock.now(),
    live: true,
  }
  recent.setWallet(ALICE)
  return { clock, proxy, wallet, built, review, recent, storage, input }
}

/** Opens the Review, waits for "Sign in wallet" and presses it. */
async function signed(t: Awaited<ReturnType<typeof setup>>) {
  t.review.open(t.input, ALICE)
  await t.clock.advance(0)
  expect(t.review.store.getState().status).toBe('ready')
  t.review.store.getState().sign()
  await t.clock.advance(0)
}

const count = (calls: Call[], method: string) => calls.filter((c) => c.method === method).length

describe('signing and sending the Swap', () => {
  it('waits for the wallet, sends, and confirms in a slot, polling every 2 seconds', async () => {
    const t = await setup()
    await signed(t)
    const built = t.review.store.getState().built!
    expect(t.wallet.signed).toEqual([built.bytes])
    expect(t.review.store.getState().status).toBe('signing')

    t.wallet.answer({ kind: 'sent', signature: SIGNATURE })
    await t.clock.advance(0)
    expect(t.review.store.getState().status).toBe('sending')
    expect(t.recent.store.getState().swaps).toMatchObject([
      {
        signature: SIGNATURE,
        status: 'sending',
        pay: { symbol: 'SOL', amount: 1_000_000_000n },
        receive: { symbol: 'USDC' },
        lastValidBlockHeight: LAST_VALID,
      },
    ])

    await t.clock.advance(2000)
    expect(count(t.proxy.calls, 'getSignatureStatuses')).toBe(1)
    expect(t.proxy.calls.find((c) => c.method === 'getSignatureStatuses')!.params).toEqual([
      [SIGNATURE],
      { searchTransactionHistory: true },
    ])
    expect(t.review.store.getState().status).toBe('sending')

    // Processed is not yet a Confirmation.
    t.proxy.state.statuses[SIGNATURE] = {
      slot: 389_214_650,
      err: null,
      confirmationStatus: 'processed',
    }
    await t.clock.advance(2000)
    expect(t.review.store.getState().status).toBe('sending')

    // Nor is a status with no confirmation level.
    t.proxy.state.statuses[SIGNATURE] = { slot: 389_214_650, err: null, confirmationStatus: null }
    await t.clock.advance(2000)
    expect(t.review.store.getState().status).toBe('sending')

    t.proxy.state.statuses[SIGNATURE] = {
      slot: 389_214_650,
      err: null,
      confirmationStatus: 'confirmed',
    }
    await t.clock.advance(2000)
    expect(count(t.proxy.calls, 'getSignatureStatuses')).toBe(4)
    expect(t.review.store.getState()).toMatchObject({
      status: 'confirmed',
      sent: { signature: SIGNATURE, slot: 389_214_650, status: 'confirmed' },
    })
    expect(t.recent.store.getState().swaps[0]).toMatchObject({
      status: 'confirmed',
      slot: 389_214_650,
    })

    // Polling stops once nothing is pending.
    await t.clock.advance(20_000)
    expect(count(t.proxy.calls, 'getSignatureStatuses')).toBe(4)
  })

  it('never rebuilds or Simulates again once Sign is pressed', async () => {
    const t = await setup()
    t.review.open({ ...t.input, quotedAt: t.input.quotedAt! - 30_000 }, ALICE)
    await t.clock.advance(0)
    t.review.store.getState().sign()
    const simulations = count(t.proxy.calls, 'simulateTransaction')
    await t.clock.advance(60_000)
    t.review.setVisible(false)
    t.review.setVisible(true)
    await t.clock.advance(60_000)
    expect(t.built).toHaveLength(1)
    expect(count(t.proxy.calls, 'simulateTransaction')).toBe(simulations)
    expect(t.review.store.getState().status).toBe('signing')
  })

  it('says nothing was sent when the person rejects in the wallet, and keeps no Recent swap', async () => {
    const t = await setup()
    await signed(t)
    t.wallet.answer({ kind: 'rejected' })
    await t.clock.advance(0)
    expect(t.review.store.getState().status).toBe('rejected')
    expect(t.recent.store.getState().swaps).toEqual([])
    expect(t.storage.items.has(KEY)).toBe(false)

    // "Refresh quote" builds and Simulates again, ready to sign.
    t.review.store.getState().refresh()
    await t.clock.advance(0)
    expect(t.review.store.getState()).toMatchObject({ status: 'ready', sent: null })
  })

  it('says why when the wallet fails to send', async () => {
    const t = await setup()
    await signed(t)
    t.wallet.answer({ kind: 'failed', message: 'Transaction simulation failed' })
    await t.clock.advance(0)
    expect(t.review.store.getState()).toMatchObject({
      status: 'not-sent',
      walletError: 'Transaction simulation failed',
    })
    expect(t.recent.store.getState().swaps).toEqual([])
  })

  it('calls the Swap Expired once the block height passes its lastValidBlockHeight', async () => {
    const t = await setup()
    await signed(t)
    t.wallet.answer({ kind: 'sent', signature: SIGNATURE })
    await t.clock.advance(0)
    t.proxy.state.blocksLeft = 20
    await t.clock.advance(2000)
    expect(t.review.store.getState().status).toBe('sending')

    t.proxy.state.blocksLeft = -1
    await t.clock.advance(2000)
    // Still unseen after the height passed: it can no longer land.
    await t.clock.advance(2000)
    expect(t.review.store.getState().status).toBe('expired')
    expect(t.recent.store.getState().swaps[0]!.status).toBe('expired')
    expect(JSON.parse(t.storage.items.get(KEY)!).swaps[0].status).toBe('expired')
  })

  it('reports a Swap that landed but failed on-chain', async () => {
    const t = await setup()
    await signed(t)
    t.wallet.answer({ kind: 'sent', signature: SIGNATURE })
    await t.clock.advance(0)
    t.proxy.state.statuses[SIGNATURE] = {
      slot: 389_214_605,
      err: { InstructionError: [3, { Custom: 6001 }] },
      confirmationStatus: 'confirmed',
    }
    await t.clock.advance(2000)
    expect(t.review.store.getState()).toMatchObject({
      status: 'landed-failed',
      sent: { status: 'failed', slot: 389_214_605 },
    })
  })

  it('stays open while the wallet is asked, so the Swap cannot be signed twice', async () => {
    const t = await setup()
    await signed(t)
    t.review.store.getState().close()
    t.review.open(t.input, ALICE)
    await t.clock.advance(0)
    t.review.store.getState().sign()
    expect(t.review.store.getState().status).toBe('signing')
    expect(t.wallet.signed).toHaveLength(1)

    t.wallet.answer({ kind: 'sent', signature: SIGNATURE })
    await t.clock.advance(0)
    t.review.store.getState().close()
    expect(t.review.store.getState().status).toBe('closed')
    expect(t.recent.store.getState().swaps[0]!.signature).toBe(SIGNATURE)
  })

  it('asks the wallet to sign only from the account the Swap was built for', async () => {
    const t = await setup()
    await signed(t)
    expect(t.wallet.from).toEqual([ALICE])
  })
})

/** A stored Recent swap for Alice, as a previous visit left it. */
const stored = (signature: string, status = 'sending') => ({
  signature,
  pay: { mint: SOL.mint, symbol: 'SOL', decimals: 9, amount: '2500000000' },
  receive: { mint: USDC.mint, symbol: 'USDC', decimals: 6, amount: '391240000' },
  status,
  sentAt: Date.UTC(2026, 11, 14, 11, 42),
  lastValidBlockHeight: LAST_VALID,
  slot: status === 'sending' ? null : 389_100_000,
})

const OTHER =
  '3PYn7ZC1JaGRPBttdzmB9XXAh9fmbDJL87EXuxPUxVpAt5XdvvdFdryxPfkTwByCno2bcBD3UEZKSQxog6nNBfMn'
const DONE =
  'sa5AoBu8HTyRquEorMasCotmRmsQJw8SgEzNXoEmUqECYsZjczcpQMzZRmVxe2NmPbrupbVwDjJ6Wrt1yWJ9xMg'

describe('Recent swaps', () => {
  it('re-checks the pending ones in one batched call on load and resolves them', async () => {
    const storage = memoryStorage({
      [KEY]: JSON.stringify({
        version: 1,
        swaps: [stored(SIGNATURE), stored(DONE, 'confirmed'), stored(OTHER)],
      }),
    })
    const t = await setup({
      storage,
      statuses: {
        [SIGNATURE]: { slot: 389_200_000, err: null, confirmationStatus: 'finalized' },
      },
    })
    await t.clock.advance(0)
    const asked = t.proxy.calls.filter((c) => c.method === 'getSignatureStatuses')
    expect(asked.map((c) => c.params)).toEqual([
      [[SIGNATURE, OTHER], { searchTransactionHistory: true }],
    ])
    expect(t.recent.store.getState().swaps.map((s) => s.status)).toEqual([
      'confirmed',
      'confirmed',
      'sending',
    ])
    expect(JSON.parse(storage.items.get(KEY)!).swaps[0]).toMatchObject({
      status: 'confirmed',
      slot: 389_200_000,
    })
  })

  it('tells the wallet flow when a Swap lands, so balances refresh', async () => {
    const t = await setup()
    const landed: string[] = []
    t.recent.onSettled((wallet, swap) => landed.push(`${wallet} ${swap.status}`))
    await signed(t)
    t.wallet.answer({ kind: 'sent', signature: SIGNATURE })
    await t.clock.advance(0)
    t.proxy.state.statuses[SIGNATURE] = { slot: 1, err: null, confirmationStatus: 'confirmed' }
    await t.clock.advance(2000)
    expect(landed).toEqual([`${ALICE} confirmed`])
  })

  it('keeps the last 10, per wallet', async () => {
    const t = await setup()
    for (let i = 0; i < 12; i++)
      t.recent.sent(ALICE, { ...recentFrom(stored(`sig${i}`)), sentAt: i })
    expect(t.recent.store.getState().swaps.map((s) => s.signature)).toEqual([
      'sig11',
      'sig10',
      'sig9',
      'sig8',
      'sig7',
      'sig6',
      'sig5',
      'sig4',
      'sig3',
      'sig2',
    ])
    t.recent.setWallet(BOB)
    expect(t.recent.store.getState()).toMatchObject({ wallet: BOB, swaps: [] })
    t.recent.setWallet(ALICE)
    expect(t.recent.store.getState().swaps).toHaveLength(10)
  })

  it.each([
    ['not JSON', '{"version":1,"swaps":['],
    ['an older shape', JSON.stringify([{ signature: SIGNATURE, status: 'pending' }])],
    ['an older version', JSON.stringify({ version: 0, swaps: [stored(SIGNATURE)] })],
    [
      'a broken swap',
      JSON.stringify({ version: 1, swaps: [{ ...stored(SIGNATURE), pay: { amount: 1.5 } }] }),
    ],
  ])('discards %s instead of crashing', async (_, text) => {
    const storage = memoryStorage({ [KEY]: text })
    const t = await setup({ storage })
    await t.clock.advance(0)
    expect(t.recent.store.getState().swaps).toEqual([])
    expect(storage.items.has(KEY)).toBe(false)
    expect(count(t.proxy.calls, 'getSignatureStatuses')).toBe(0)
  })
})

function recentFrom(entry: ReturnType<typeof stored>) {
  return {
    ...entry,
    status: 'sending' as const,
    slot: null,
    pay: { ...entry.pay, amount: BigInt(entry.pay.amount) },
    receive: { ...entry.receive, amount: BigInt(entry.receive.amount) },
  }
}
