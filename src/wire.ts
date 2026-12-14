// The entry point's wiring (ADR 0005): real or Demo adapters into the Flow. The only module
// besides main.tsx that may import every layer.
import { createBaseReader, type Eip1193Provider } from './adapters/base/base-reader.ts'
import { createDemoBase } from './adapters/demo/demo-base.ts'
import { createDemoChain, type DemoTokenInfo } from './adapters/demo/demo-chain.ts'
import { createDemoWallet } from './adapters/demo/demo-wallet.ts'
import { createBudget } from './adapters/jupiter/budget.ts'
import { createJupiter, type Jupiter } from './adapters/jupiter/jupiter.ts'
import { withRecordedQuotes } from './adapters/jupiter/recorded.ts'
import { loadRecordings } from './adapters/jupiter/recordings.ts'
import type { SavedAnswer } from './adapters/jupiter/replay.ts'
import { createTokenSearch } from './adapters/jupiter/tokens.ts'
import { createRpc } from './adapters/rpc/rpc.ts'
import { createSolanaChain, type Chain } from './adapters/solana/chain.ts'
import { createWalletStandard, type WalletRegistry } from './adapters/wallet/wallet-standard.ts'
import type { Clock } from './clock.ts'
import { createBaseFlow, type BaseFlow, type BaseSource } from './flow/base.ts'
import { createDemoOutcome, type DemoOutcomeState } from './flow/demo-outcome.ts'
import { createPriorityFeeFlow, type PriorityFeeFlow } from './flow/priority-fee.ts'
import { canReview, createQuoteLoop, type QuoteLoop } from './flow/quote-loop.ts'
import { createRecentSwaps, type RecentSwapsFlow } from './flow/recent-swaps.ts'
import { createReviewFlow, SIGNED_STATUSES, type ReviewFlow, type Signer } from './flow/review.ts'
import { createTokenPicker, type TokenPicker } from './flow/token-picker.ts'
import {
  createWalletFlow,
  type BalanceSource,
  type KeyValueStore,
  type WalletFlow,
  type WalletSource,
} from './flow/wallet.ts'
import { priceMintsFor } from './flow/wallet-summary.ts'
import { oneOf, PLACEHOLDER_TAKER } from './model/quote.ts'
import { fees } from './model/swap.ts'
import { LISTED, SOL, type Token } from './model/tokens.ts'
import type { StoreApi } from 'zustand/vanilla'

export interface Wiring {
  fetch: typeof globalThis.fetch
  clock: Clock
  /** The RPC proxy's absolute URL (ADR 0011). */
  rpcUrl: string
  /** Wallet Standard's registry: `getWallets()` in the browser. */
  wallets: WalletRegistry
  storage: KeyValueStore
  /** `?demo`: the Demo wallet instead of Wallet Standard and the RPC proxy (ADR 0009). */
  demo?: boolean
  /** The Captures behind the demo's Recorded quotes; lazy chunks by default. */
  recordings?: () => Promise<SavedAnswer[]>
  /** Where Phantom's EVM provider is found for the Base panel (ADR 0016): `window` in the browser. */
  ethereum?: { events?: EventTarget; phantom?: () => Eip1193Provider | undefined }
}

/** The Base panel shows only for Phantom (or the Demo wallet, ADR 0016). */
const PHANTOM = 'Phantom'

/** The demo opens on 5,000 SOL to USDC, so the first screen shows a Split (ADR 0009). */
const DEMO_PAY_AMOUNT = 5_000n * oneOf(SOL.decimals)

/** What differs between the live app and the demo; Jupiter's Quotes are live in both. */
interface Adapters {
  mode: 'live' | 'demo'
  quoteSource: Jupiter
  port: WalletSource
  /** The same Wallet port, which signs and sends the Swap (ADR 0003). */
  signer: Signer
  balances: BalanceSource
  /** The chain side of the Review (ADR 0010): mainnet through the proxy, or the Demo chain. */
  chain: Chain
  storage: KeyValueStore
  /** The Base panel's reader: Phantom's EVM side, or the Demo wallet's pretend one. */
  base: BaseSource
}

function live({ rpcUrl, fetch, wallets, storage, ethereum }: Wiring, jupiter: Jupiter): Adapters {
  const rpc = createRpc({ fetch, url: rpcUrl })
  const port = createWalletStandard({ wallets })
  return {
    mode: 'live',
    quoteSource: jupiter,
    port,
    signer: port,
    balances: rpc,
    chain: createSolanaChain({ rpc }),
    storage,
    base: createBaseReader({ ...ethereum, fetch }),
  }
}

/** What the demo's adapters read of the rest of the app. */
interface DemoContext {
  outcome: StoreApi<DemoOutcomeState>
  /** The Swap's tokens, for the decimals of a token account a demo Swap opens. */
  tokens: () => Token[]
}

/**
 * The demo never calls the RPC proxy or an installed wallet, and keeps its state in memory. The
 * Demo chain derives the Simulation, Balance changes and Confirmation from the Quote, follows the
 * Demo outcome, and writes the Demo wallet's balances once a demo Swap is confirmed.
 */
function demo(
  { clock, recordings = loadRecordings }: Wiring,
  jupiter: Jupiter,
  context: DemoContext,
): Adapters {
  const outcome = () => context.outcome.getState().outcome
  const tokenOf = (mint: string): DemoTokenInfo | null => {
    const token = [...context.tokens(), ...LISTED].find((t) => t.mint === mint)
    return token
      ? { decimals: token.decimals, program: token.token2022 ? 'token-2022' : 'token' }
      : null
  }
  const wallet = createDemoWallet({
    address: PLACEHOLDER_TAKER,
    outcome,
    clock,
    onSent: (transaction, signature) => chain.sent(transaction, signature),
  })
  const chain = createDemoChain({
    address: PLACEHOLDER_TAKER,
    wallet,
    outcome,
    clock,
    feesOf: (quote) => fees(quote),
    tokenOf,
  })
  return {
    mode: 'demo',
    quoteSource: withRecordedQuotes({ live: jupiter, load: recordings, clock }),
    port: wallet,
    signer: wallet,
    balances: wallet,
    chain,
    storage: memoryStore(),
    base: createDemoBase(),
  }
}

function memoryStore(): KeyValueStore {
  const items = new Map<string, string>()
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  }
}

export function wire(wiring: Wiring): {
  mode: 'live' | 'demo'
  quotes: QuoteLoop
  tokens: TokenPicker
  wallet: WalletFlow
  priorityFee: PriorityFeeFlow
  review: ReviewFlow
  recentSwaps: RecentSwapsFlow
  base: BaseFlow
  /** The Demo outcome control; only in demo. */
  demoOutcome: StoreApi<DemoOutcomeState> | null
  /** "Review swap": opens the Review on the current Quote for the connected wallet. */
  openReview(): void
} {
  const { fetch, clock } = wiring
  // One budget for every Jupiter call (ADR 0007).
  const budget = createBudget({ fetch, clock })
  const jupiter = createJupiter({ budget })
  // Picking another Demo outcome checks the open Review again under it, before Sign.
  const demoOutcome = wiring.demo
    ? createDemoOutcome({
        onChange() {
          const { status, refresh } = review.store.getState()
          if (status !== 'closed' && !SIGNED_STATUSES.includes(status)) refresh()
        },
      })
    : null
  const adapters = demoOutcome
    ? demo(wiring, jupiter, {
        outcome: demoOutcome.store,
        tokens: () => {
          const { pay, receive } = quotes.store.getState()
          return [pay, receive]
        },
      })
    : live(wiring, jupiter)
  const quotes = createQuoteLoop({ source: adapters.quoteSource, clock })
  if (adapters.mode === 'demo') quotes.setPayAmount(DEMO_PAY_AMOUNT)
  const wallet = createWalletFlow({
    port: adapters.port,
    rpc: adapters.balances,
    storage: adapters.storage,
  })
  const chain = adapters.chain
  const priorityFee = createPriorityFeeFlow({ source: chain, clock })
  const recentSwaps = createRecentSwaps({ chain, storage: adapters.storage, clock })
  const review = createReviewFlow({
    quotes: adapters.quoteSource,
    chain,
    priorityFee,
    clock,
    wallet: adapters.signer,
    recent: recentSwaps,
  })
  // Balances are read again once a Swap from the connected wallet lands.
  recentSwaps.onSettled((address, swap) => {
    const { account, refreshBalances } = wallet.store.getState()
    if (swap.status !== 'expired' && account?.address === address) refreshBalances()
  })
  const base = createBaseFlow({ source: adapters.base })
  // Quotes are built for the connected wallet, and its held tokens are priced for its total.
  wallet.store.subscribe((state, before) => {
    if (state.account?.address !== before.account?.address) {
      quotes.setTaker(state.account?.address ?? PLACEHOLDER_TAKER)
      recentSwaps.setWallet(state.account?.address ?? null)
      // The Review was built for the old account: it closes, and opens again for the new one.
      review.store.getState().close()
    }
    if (state.balances.holdings !== before.balances.holdings)
      quotes.watchPrices(priceMintsFor(state.balances.holdings))
    const account = state.account
    base.follow(
      account && (adapters.mode === 'demo' || account.wallet === PHANTOM) ? account.address : null,
    )
  })
  return {
    mode: adapters.mode,
    quotes,
    tokens: createTokenPicker({ source: createTokenSearch({ budget }), clock }),
    wallet,
    priorityFee,
    review,
    recentSwaps,
    base,
    demoOutcome: demoOutcome?.store ?? null,
    openReview() {
      const state = quotes.store.getState()
      const account = wallet.store.getState().account
      if (!account || !canReview(state)) return
      // A Recorded quote is never reused as live (ADR 0009).
      review.open({ ...state, live: !state.quote?.recorded }, account.address)
    },
  }
}
