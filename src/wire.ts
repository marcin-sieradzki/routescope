// The entry point's wiring (ADR 0005): real or Demo adapters into the Flow. The only module
// besides main.tsx that may import every layer.
import { createBaseReader, type Eip1193Provider } from './adapters/base/base-reader.ts'
import { createDemoBase } from './adapters/demo/demo-base.ts'
import { createDemoWallet } from './adapters/demo/demo-wallet.ts'
import { createBudget } from './adapters/jupiter/budget.ts'
import { createJupiter, type Jupiter } from './adapters/jupiter/jupiter.ts'
import { withRecordedQuotes } from './adapters/jupiter/recorded.ts'
import { loadRecordings } from './adapters/jupiter/recordings.ts'
import type { SavedAnswer } from './adapters/jupiter/replay.ts'
import { createTokenSearch } from './adapters/jupiter/tokens.ts'
import { createRpc, type RpcUnavailable } from './adapters/rpc/rpc.ts'
import { createSolanaChain, type Chain } from './adapters/solana/chain.ts'
import { createWalletStandard, type WalletRegistry } from './adapters/wallet/wallet-standard.ts'
import type { Clock } from './clock.ts'
import { createBaseFlow, type BaseFlow, type BaseSource } from './flow/base.ts'
import { createPriorityFeeFlow, type PriorityFeeFlow } from './flow/priority-fee.ts'
import { canReview, createQuoteLoop, type QuoteLoop } from './flow/quote-loop.ts'
import { createRecentSwaps, type RecentSwapsFlow } from './flow/recent-swaps.ts'
import { createReviewFlow, type ReviewFlow, type Signer } from './flow/review.ts'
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
import { SOL } from './model/tokens.ts'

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

/**
 * The demo never calls the RPC proxy or an installed wallet, and keeps its state in memory. The
 * Demo chain (Simulation, Balance changes, Confirmation) plugs in here beside the Demo wallet;
 * Confirmation asks it `signatureStatuses` and `blockHeight` like the Solana chain.
 */
function demo({ clock, recordings = loadRecordings }: Wiring, jupiter: Jupiter): Adapters {
  const wallet = createDemoWallet({ address: PLACEHOLDER_TAKER })
  return {
    mode: 'demo',
    quoteSource: withRecordedQuotes({ live: jupiter, load: recordings, clock }),
    port: wallet,
    signer: wallet,
    balances: wallet,
    chain: notYetDemoChain,
    storage: memoryStore(),
    base: createDemoBase(),
  }
}

/**
 * Until the Demo chain lands (ticket #12): the demo's Review says the chain is unavailable, and
 * a demo Swap would stay "Sending, confirming".
 */
const unavailable = (): Promise<RpcUnavailable> =>
  Promise.resolve({ kind: 'unavailable', reason: 'refused', status: 501 })
const notYetDemoChain: Chain = {
  build: () => Promise.reject(new Error('The Demo chain is not built yet')),
  accounts: unavailable,
  simulate: unavailable,
  blockHeight: unavailable,
  signatureStatuses: unavailable,
  priorityFees: unavailable,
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
  /** "Review swap": opens the Review on the current Quote for the connected wallet. */
  openReview(): void
} {
  const { fetch, clock } = wiring
  // One budget for every Jupiter call (ADR 0007).
  const budget = createBudget({ fetch, clock })
  const jupiter = createJupiter({ budget })
  const adapters = wiring.demo ? demo(wiring, jupiter) : live(wiring, jupiter)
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
    openReview() {
      const state = quotes.store.getState()
      const account = wallet.store.getState().account
      if (!account || !canReview(state)) return
      review.open({ ...state, live: true }, account.address)
    },
  }
}
