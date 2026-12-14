import type { StoreApi } from 'zustand'
import { useStore } from 'zustand'
import type { QuoteState } from '../flow/quote-loop.ts'
import { SwapCard } from './SwapCard.tsx'
import type { TokenChoice } from './TokenPicker.tsx'
import { ThemeToggle } from './ThemeToggle.tsx'

function Header() {
  return (
    <header className="sticky top-0 z-[1] flex items-center gap-2.5 border-b border-line bg-head px-3 py-2.5 backdrop-blur-md md:px-6 md:py-3">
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
      <ThemeToggle />
    </header>
  )
}

export function App({ quotes, choice }: { quotes: StoreApi<QuoteState>; choice: TokenChoice }) {
  const state = useStore(quotes)
  return (
    <>
      <Header />
      <main className="mx-auto flex w-full max-w-[420px] flex-col gap-3.5 px-3 pt-3 pb-5 md:pt-5">
        <SwapCard state={state} choice={choice} />
      </main>
    </>
  )
}
