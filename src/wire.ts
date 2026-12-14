// The entry point's wiring (ADR 0005): real or Demo adapters into the Flow. The only module
// besides main.tsx that may import every layer.
import { createDemoWallet } from './adapters/demo/demo-wallet.ts'
import { createBudget } from './adapters/jupiter/budget.ts'
import { createJupiter, type Jupiter } from './adapters/jupiter/jupiter.ts'
import { withRecordedQuotes } from './adapters/jupiter/recorded.ts'
import { loadRecordings } from './adapters/jupiter/recordings.ts'
import type { SavedAnswer } from './adapters/jupiter/replay.ts'
import { createTokenSearch } from './adapters/jupiter/tokens.ts'
import { createRpc } from './adapters/rpc/rpc.ts'
import { createWalletStandard, type WalletRegistry } from './adapters/wallet/wallet-standard.ts'
import type { Clock } from './clock.ts'
import { createQuoteLoop, type QuoteLoop } from './flow/quote-loop.ts'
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
}

/** The demo opens on 5,000 SOL to USDC, so the first screen shows a Split (ADR 0009). */
const DEMO_PAY_AMOUNT = 5_000n * oneOf(SOL.decimals)

/** What differs between the live app and the demo; Jupiter's Quotes are live in both. */
interface Adapters {
  mode: 'live' | 'demo'
  quoteSource: Jupiter
  port: WalletSource
  balances: BalanceSource
  storage: KeyValueStore
}

function live({ rpcUrl, fetch, wallets, storage }: Wiring, jupiter: Jupiter): Adapters {
  return {
    mode: 'live',
    quoteSource: jupiter,
    port: createWalletStandard({ wallets }),
    balances: createRpc({ fetch, url: rpcUrl }),
    storage,
  }
}

/**
 * The demo never calls the RPC proxy or an installed wallet, and keeps its state in memory. The
 * Demo chain (Simulation, Balance changes, Confirmation) plugs in here beside the Demo wallet.
 */
function demo({ clock, recordings = loadRecordings }: Wiring, jupiter: Jupiter): Adapters {
  const wallet = createDemoWallet({ address: PLACEHOLDER_TAKER })
  return {
    mode: 'demo',
    quoteSource: withRecordedQuotes({ live: jupiter, load: recordings, clock }),
    port: wallet,
    balances: wallet,
    storage: memoryStore(),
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
  // Quotes are built for the connected wallet, and its held tokens are priced for its total.
  wallet.store.subscribe((state, before) => {
    if (state.account?.address !== before.account?.address)
      quotes.setTaker(state.account?.address ?? PLACEHOLDER_TAKER)
    if (state.balances.holdings !== before.balances.holdings)
      quotes.watchPrices(priceMintsFor(state.balances.holdings))
  })
  return {
    mode: adapters.mode,
    quotes,
    tokens: createTokenPicker({ source: createTokenSearch({ budget }), clock }),
    wallet,
  }
}
