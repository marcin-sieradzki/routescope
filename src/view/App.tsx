import { lazy, Suspense, useState, type ReactNode } from 'react'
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
import { TopLinks } from './TopLinks.tsx'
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
        <TopLinks />
        <ThemeToggle />
      </header>
      <DemoBanner demo={demo} />
    </div>
  )
}

/**
 * The swap card: it reads the Quote loop, the wallet and the Priority fee, and only it re-renders
 * when the Priority fee changes.
 */
function SwapSlot({
  quotes,
  wallet,
  priorityFee,
  ...props
}: {
  quotes: StoreApi<QuoteState>
  wallet: StoreApi<WalletState>
  priorityFee: StoreApi<PriorityFeeState>
  choice: TokenChoice
  setPayAmount: (amount: bigint) => void
  refreshPriorityFee: () => void
  openReview: () => void
}) {
  const state = useStore(quotes)
  const walletState = useStore(wallet)
  const feeState = useStore(priorityFee)
  return (
    <SwapCard
      state={state}
      choice={props.choice}
      wallet={walletState}
      setPayAmount={props.setPayAmount}
      priorityFee={{ state: feeState, refresh: props.refreshPriorityFee }}
      openReview={props.openReview}
    />
  )
}

/** The wallet panel: the wallet, and of the Quote loop only its prices. */
function WalletSlot({
  wallet,
  quotes,
  children,
}: {
  wallet: StoreApi<WalletState>
  quotes: StoreApi<QuoteState>
  children: ReactNode
}) {
  const walletState = useStore(wallet)
  const prices = useStore(quotes, (s) => s.prices)
  return (
    <WalletPanel wallet={walletState} quotes={{ prices }}>
      {children}
    </WalletPanel>
  )
}

function BaseSlot({ base }: { base: StoreApi<BaseState> }) {
  return <BasePanel base={useStore(base)} />
}

/** The Route's story and diagram, which read only the Quote loop. */
function RouteSlot({
  quotes,
  setPayAmount,
}: {
  quotes: StoreApi<QuoteState>
  setPayAmount: (amount: bigint) => void
}) {
  const state = useStore(quotes)
  return (
    <>
      <RouteStory state={state} setPayAmount={setPayAmount} />
      <RoutePanel state={state} />
    </>
  )
}

/**
 * The page. It subscribes to no store itself: each panel reads its own, so a change in one store
 * re-renders only the panels that show it.
 */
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
  return (
    <>
      <Header wallet={wallet} demo={demo} />
      <Connect wallet={wallet} demo={demo} />
      <Review review={review} demoOutcome={demoOutcome} />
      <main className="mx-auto flex w-full max-w-[1280px] flex-col items-start gap-3.5 px-3 pt-3 pb-5 lg:flex-row lg:gap-[18px] lg:px-6 lg:pt-5 lg:pb-6">
        <div className="flex w-full min-w-0 flex-col gap-3.5 lg:w-[420px] lg:flex-none">
          <SwapSlot
            quotes={quotes}
            wallet={wallet}
            priorityFee={priorityFee}
            choice={choice}
            setPayAmount={setPayAmount}
            refreshPriorityFee={refreshPriorityFee}
            openReview={openReview}
          />
          <WalletSlot wallet={wallet} quotes={quotes}>
            <RecentSwaps recent={recentSwaps} demo={demo.active} />
          </WalletSlot>
          <BaseSlot base={base} />
        </div>
        <div className="flex w-full min-w-0 flex-1 flex-col gap-3.5">
          <RouteSlot quotes={quotes} setPayAmount={setPayAmount} />
        </div>
      </main>
      <Footer />
    </>
  )
}
