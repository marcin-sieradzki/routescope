import { Toggle } from '@ui-sdk/react/toggle'
import type { QuoteState } from '../flow/quote-loop.ts'
import { isSinglePool, routeOf, SIZE_PRESETS, SOL } from '../flow/route.ts'
import { formatUnits } from './format.ts'

const trimZeros = (text: string) => (text.includes('.') ? text.replace(/\.?0+$/, '') : text)

function headline({ pay, quote }: QuoteState): string | null {
  const graph = routeOf({ quote })
  if (!quote || !graph || graph.steps.length === 0) return null
  // The amount the Route was quoted for, which the typed Pay amount may have moved on from.
  const amount = `${trimZeros(formatUnits(quote.inAmount, pay.decimals))} ${pay.symbol}`
  return isSinglePool(graph)
    ? `One pool is enough for ${amount}`
    : `Your ${amount} is split across ${graph.steps.length} pools`
}

/** "Try a size": 1, 250 and 5,000 SOL, to watch the Route change with the Pay amount. */
function SizePresets({
  state,
  setPayAmount,
}: {
  state: QuoteState
  setPayAmount: (amount: bigint) => void
}) {
  if (state.pay.mint !== SOL.mint) return null
  return (
    <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
      <span id="try-a-size" className="text-xs text-muted">
        Try a size:
      </span>
      <div
        role="group"
        aria-labelledby="try-a-size"
        className="inline-flex gap-0.5 rounded-full border border-line bg-well p-[3px]"
      >
        {SIZE_PRESETS.map((preset) => (
          <Toggle
            key={preset.label}
            pressed={state.payAmount === preset.amount}
            onPressedChange={(pressed) => {
              if (pressed) setPayAmount(preset.amount)
            }}
            className="min-h-9 rounded-full border border-transparent px-3.5 text-[12.5px] font-semibold whitespace-nowrap text-text data-pressed:border-accent data-pressed:bg-accent-soft data-pressed:text-accent-text"
          >
            {preset.label}
          </Toggle>
        ))}
      </div>
    </div>
  )
}

/**
 * "Why this route": what the Route does at this size and the size presets. The Savings story and
 * the Single-DEX alternatives join it (ticket #6).
 */
export function RouteStory({
  state,
  setPayAmount,
}: {
  state: QuoteState
  setPayAmount: (amount: bigint) => void
}) {
  const title = headline(state)
  return (
    <section
      aria-labelledby="route-story-title"
      className="w-full rounded-[22px] border border-line px-3.5 py-4 shadow-(--card-shadow) backdrop-blur-[16px] [background:var(--card)] md:px-5 md:py-[18px]"
    >
      <div
        aria-hidden="true"
        className="mb-2 flex items-center gap-[7px] text-[11px] font-semibold tracking-[.08em] text-accent-text uppercase"
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          className="fill-none stroke-current stroke-[2.6]"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 12h5c3 0 3-7 6-7h7M8 12c3 0 3 7 6 7h7" />
        </svg>
        Why this route
      </div>
      <h2
        id="route-story-title"
        className="m-0 font-figure text-[19px] leading-[1.2] font-semibold tracking-[-.01em] md:text-[23px]"
      >
        {title ?? 'Why this route'}
      </h2>
      <SizePresets state={state} setPayAmount={setPayAmount} />
    </section>
  )
}
