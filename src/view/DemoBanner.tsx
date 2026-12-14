import { Button } from '@ui-sdk/react/button'
import type { DemoControl } from './demo.ts'

/** Always on screen in demo, inside the sticky header. */
export function DemoBanner({ demo }: { demo: DemoControl }) {
  if (!demo.active) return null
  return (
    <aside
      aria-label="Demo"
      className="flex items-center gap-2.5 border-b border-line bg-accent-soft px-3 py-1.5 text-[13px] md:px-6"
    >
      <span aria-hidden="true" className="size-2 flex-none rounded-full bg-accent" />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">Demo, nothing is sent.</span>{' '}
        <span className="text-muted max-sm:hidden">
          Pretend balances; Quotes are live from Jupiter.
        </span>
      </span>
      <Button
        onClick={demo.leave}
        className="min-h-9 flex-none cursor-pointer rounded-full border border-line-2 bg-chip px-3 text-xs font-semibold text-accent-text"
      >
        Leave demo
      </Button>
    </aside>
  )
}
