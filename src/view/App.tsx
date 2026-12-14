import { lazy, Suspense, useState } from 'react'
import type { StoreApi } from 'zustand'
import { useStore } from 'zustand'
import type { BaseState } from '../flow/base.ts'
import type { DemoOutcomeState } from '../flow/demo-outcome.ts'
import type { PriorityFeeState } from '../flow/priority-fee.ts'
import type { QuoteState } from '../flow/quote-loop.ts'
import type { RecentSwapsState } from '../flow/recent-swaps.ts'
import type { ReviewState } from '../flow/review.ts'
import type { WalletState } from '../flow/wallet.ts'
import type { DemoControl } from './demo.ts'
import { BasePanel } from './BasePanel.tsx'
import { DemoBanner } from './DemoBanner.tsx'
import { Footer } from './Footer.tsx'
import { RecentSwaps } from './RecentSwaps.tsx'
import { RoutePanel } from './RoutePanel.tsx'
import { RouteStory } from './RouteStory.tsx'
import { SwapCard } from './SwapCard.tsx'
import type { TokenChoice } from './TokenPicker.tsx'
import { ThemeToggle } from './ThemeToggle.tsx'
import { useUi } from './ui-store.ts'
import { WalletButton } from './WalletButton.tsx'
import { WalletPanel } from './WalletPanel.tsx'

const ConnectDialog = lazy(() => import('./ConnectDialog.tsx'))
const ReviewSheet = lazy(() => import('./ReviewSheet.tsx'))

/** Mounted from the first open on, so the sheet can animate out and its chunk loads on demand. */
function Review({
  review,
  demoOutcome,
}: {
  review: StoreApi<ReviewState>
  demoOutcome: StoreApi<DemoOutcomeState> | null
}) {
  const open = useStore(review, (s) => s.status !== 'closed')
  const [used, setUsed] = useState(false)
  if (open && !used) setUsed(true)
  if (!used && !open) return null
  return (
    <Suspense fallback={null}>
      <ReviewSheet review={review} demoOutcome={demoOutcome} />
    </Suspense>
  )
}

/** Mounted from the first open on, so the dialog can animate out and its chunk loads on demand. */
function Connect({ wallet, demo }: { wallet: StoreApi<WalletState>; demo: DemoControl }) {
  const open = useUi((s) => s.connectOpen)
  const setOpen = useUi((s) => s.setConnectOpen)
  const used = useUi((s) => s.connectUsed)
  if (!used) return null
  return (
    <Suspense fallback={null}>
      <ConnectDialog wallet={wallet} demo={demo} open={open} onClose={() => setOpen(false)} />
    </Suspense>
  )
}

function Header({ wallet, demo }: { wallet: StoreApi<WalletState>; demo: DemoControl }) {
  return (
    <div className="sticky top-0 z-[1] bg-head backdrop-blur-md">
      <header className="flex items-center gap-2.5 border-b border-line px-3 py-2.5 md:px-6 md:py-3">
        <span
          aria-hidden="true"
          className="grid size-8 flex-none place-items-center rounded-[10px] text-accent-ink shadow-(--mark-glow) [background:var(--accent-grad)]"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 28 28"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
          >
            <path d="M5 14h4c3.4 0 3.4-6.5 7-6.5h7M9 14c3.4 0 3.4 6.5 7 6.5h7" />
          </svg>
        </span>
        <span className="font-figure text-xl font-semibold tracking-[-.01em]">Routescope</span>
        <span className="flex-1" />
        <WalletButton wallet={wallet} demo={demo} />
        <ThemeToggle />
      </header>
      <DemoBanner demo={demo} />
    </div>
  )
}

export function App({
  quotes,
  wallet,
  choice,
  setPayAmount,
  demo,
  review,
  recentSwaps,
  priorityFee,
  refreshPriorityFee,
  openReview,
  base,
  demoOutcome = null,
}: {
  quotes: StoreApi<QuoteState>
  wallet: StoreApi<WalletState>
  choice: TokenChoice
  setPayAmount: (amount: bigint) => void
  demo: DemoControl
  review: StoreApi<ReviewState>
  recentSwaps: StoreApi<RecentSwapsState>
  priorityFee: StoreApi<PriorityFeeState>
  refreshPriorityFee: () => void
  openReview: () => void
  base: StoreApi<BaseState>
  /** The Demo outcome control, in demo only. */
  demoOutcome?: StoreApi<DemoOutcomeState> | null
}) {
  const state = useStore(quotes)
  const walletState = useStore(wallet)
  const feeState = useStore(priorityFee)
  const baseState = useStore(base)
  return (
    <>
      <Header wallet={wallet} demo={demo} />
      <Connect wallet={wallet} demo={demo} />
      <Review review={review} demoOutcome={demoOutcome} />
      <main className="mx-auto flex w-full max-w-[1280px] flex-col items-start gap-3.5 px-3 pt-3 pb-5 lg:flex-row lg:gap-[18px] lg:px-6 lg:pt-5 lg:pb-6">
        <div className="flex w-full min-w-0 flex-col gap-3.5 lg:w-[420px] lg:flex-none">
          <SwapCard
            state={state}
            choice={choice}
            wallet={walletState}
            setPayAmount={setPayAmount}
            priorityFee={{ state: feeState, refresh: refreshPriorityFee }}
            openReview={openReview}
          />
          <WalletPanel wallet={walletState} quotes={state}>
            <RecentSwaps recent={recentSwaps} demo={demo.active} />
          </WalletPanel>
          <BasePanel base={baseState} />
        </div>
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3.5">
          <RouteStory state={state} setPayAmount={setPayAmount} />
          <RoutePanel state={state} />
        </div>
      </main>
      <Footer />
    </>
  )
}
