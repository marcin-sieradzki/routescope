// The entry point's wiring (ADR 0005): real adapters into the Flow. The only module besides
// main.tsx that may import every layer.
import { createBudget } from './adapters/jupiter/budget.ts'
import { createJupiter } from './adapters/jupiter/jupiter.ts'
import { createTokenSearch } from './adapters/jupiter/tokens.ts'
import { createRpc } from './adapters/rpc/rpc.ts'
import { createSolanaChain } from './adapters/solana/chain.ts'
import { createWalletStandard, type WalletRegistry } from './adapters/wallet/wallet-standard.ts'
import type { Clock } from './clock.ts'
import { createPriorityFeeFlow, type PriorityFeeFlow } from './flow/priority-fee.ts'
import { canReview, createQuoteLoop, type QuoteLoop } from './flow/quote-loop.ts'
import { createReviewFlow, type ReviewFlow } from './flow/review.ts'
import { createTokenPicker, type TokenPicker } from './flow/token-picker.ts'
import { createWalletFlow, type KeyValueStore, type WalletFlow } from './flow/wallet.ts'
import { priceMintsFor } from './flow/wallet-summary.ts'
import { PLACEHOLDER_TAKER } from './model/quote.ts'

export interface Wiring {
  fetch: typeof globalThis.fetch
  clock: Clock
  /** The RPC proxy's absolute URL (ADR 0011). */
  rpcUrl: string
  /** Wallet Standard's registry: `getWallets()` in the browser. */
  wallets: WalletRegistry
  storage: KeyValueStore
}

export function wire({ fetch, clock, rpcUrl, wallets, storage }: Wiring): {
  quotes: QuoteLoop
  tokens: TokenPicker
  wallet: WalletFlow
  priorityFee: PriorityFeeFlow
  review: ReviewFlow
  /** "Review swap": opens the Review on the current Quote for the connected wallet. */
  openReview(): void
} {
  // One budget for every Jupiter call (ADR 0007).
  const budget = createBudget({ fetch, clock })
  const jupiter = createJupiter({ budget })
  const quotes = createQuoteLoop({ source: jupiter, clock })
  const rpc = createRpc({ fetch, url: rpcUrl })
  const wallet = createWalletFlow({ port: createWalletStandard({ wallets }), rpc, storage })
  // The Demo chain replaces this one in demo (ADR 0009).
  const chain = createSolanaChain({ rpc })
  const priorityFee = createPriorityFeeFlow({ source: chain, clock })
  const review = createReviewFlow({ quotes: jupiter, chain, priorityFee, clock })
  // Quotes are built for the connected wallet, and its held tokens are priced for its total.
  wallet.store.subscribe((state, before) => {
    if (state.account?.address !== before.account?.address)
      quotes.setTaker(state.account?.address ?? PLACEHOLDER_TAKER)
    if (state.balances.holdings !== before.balances.holdings)
      quotes.watchPrices(priceMintsFor(state.balances.holdings))
  })
  return {
    quotes,
    tokens: createTokenPicker({ source: createTokenSearch({ budget }), clock }),
    wallet,
    priorityFee,
    review,
    openReview() {
      const state = quotes.store.getState()
      const account = wallet.store.getState().account
      if (!account || !canReview(state)) return
      review.open({ ...state, live: true }, account.address)
    },
  }
}
