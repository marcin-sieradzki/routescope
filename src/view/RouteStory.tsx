import { Toggle } from '@ui-sdk/react/toggle'
import { compareRoute, type AlternativeRow, type Comparison } from '../flow/alternatives.ts'
import type { QuoteState } from '../flow/quote-loop.ts'
import { isSinglePool, LISTED, routeOf, SIZE_PRESETS, SOL, type RouteGraph } from '../flow/route.ts'
import { summarize } from '../flow/swap-summary.ts'
import { formatPercent, formatUnits, formatUsd } from './format.ts'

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

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' })

/** The "Why this route" story in plain words: the Savings in the Receive token and in USD. */
function story(state: QuoteState, graph: RouteGraph, comparison: Comparison): string {
  const { pay, receive } = state
  const impact = formatPercent(summarize(state)?.priceImpact.percent ?? 0)
  if (isSinglePool(graph))
    return `At this size one ${pay.symbol}/${receive.symbol} pool gives the best price on its own, so there is nothing to split and nothing to save. Price impact is ${impact}.`
  const sentences: string[] = []
  const { savings, rows } = comparison
  if (savings && savings.amount > 0n) {
    const amount = `${formatUnits(savings.amount, receive.decimals)} ${receive.symbol}`
    const usd = savings.usd === null ? '' : ` (${formatUsd(savings.usd)})`
    sentences.push(
      `Splitting gets you ${amount}${usd} more than ${savings.versus} alone, the best single DEX for this size.`,
    )
  } else if (savings) {
    sentences.push(
      `${savings.versus} alone gets as much at this size, so splitting saves nothing here.`,
    )
  } else if (rows.some((row) => row.kind === 'loading')) {
    sentences.push('Checking what a single DEX would give at this size.')
  } else if (rows.length > 0 && rows.every((row) => row.kind === 'no-route')) {
    sentences.push('No single DEX can fill this size on its own.')
  }
  sentences.push(`Price impact stays at ${impact}.`)
  const hops = graph.steps.filter((step) => step.from !== graph.pay)
  if (hops.length > 0) {
    const via = [...new Set(hops.map((step) => step.from))].map(
      (mint) =>
        [pay, receive, ...LISTED].find((token) => token.mint === mint)?.symbol ??
        `${mint.slice(0, 4)}…`,
    )
    sentences.push(
      `${hops.length === 1 ? 'One Step hops' : `${hops.length} Steps hop`} through ${listFormat.format(via)}, because two cheap hops can beat one busy pool.`,
    )
  }
  return sentences.join(' ')
}

const ROW_VALUE: Record<Exclude<AlternativeRow['kind'], 'quote'>, string> = {
  loading: 'checking…',
  'no-route': 'no route',
  unavailable: 'unavailable',
}

function difference(percentLess: number): string {
  if (Math.abs(percentLess) < 0.005) return 'the same'
  return percentLess > 0
    ? `${formatPercent(percentLess)} less`
    : `${formatPercent(-percentLess)} more`
}

/** The Route against each Single-DEX alternative, as bars labelled by their amounts. */
function Compare({
  state,
  graph,
  comparison,
}: {
  state: QuoteState
  graph: RouteGraph
  comparison: Comparison
}) {
  const { receive } = state
  const { routeOut, rows } = comparison
  const outs = [routeOut, ...rows.flatMap((row) => (row.kind === 'quote' ? [row.outAmount] : []))]
  const floor = Number(outs.reduce((a, b) => (b < a ? b : a))) * 0.999
  const top = Number(outs.reduce((a, b) => (b > a ? b : a)))
  // As the design draws them: 60% for the smallest amount, 100% for the biggest.
  const width = (out: bigint) => 60 + (40 * (Number(out) - floor)) / (top - floor || 1)
  const amount = (out: bigint) => `${formatUnits(out, receive.decimals)} ${receive.symbol}`
  const grid =
    'grid grid-cols-[108px_minmax(0,1fr)_110px] items-center gap-2.5 text-xs md:grid-cols-[170px_minmax(0,1fr)_150px] md:text-[12.5px]'
  return (
    <ul
      aria-label="The Route against single DEXes"
      className="m-0 mt-3.5 flex list-none flex-col gap-2 p-0"
    >
      <li className={grid}>
        <span className="flex items-center gap-[7px] font-semibold whitespace-nowrap text-text">
          {isSinglePool(graph) ? 'This route' : 'Split route'}
          <span className="hidden rounded-full bg-pos-bg px-[7px] py-0.5 text-[10.5px] font-semibold tracking-[.04em] text-pos md:inline">
            Best
          </span>
        </span>
        <span aria-hidden="true" className="h-2.5 rounded-[5px] bg-(--track)">
          <span
            className="block h-2.5 rounded-[5px] shadow-(--bar-glow) transition-[width] duration-800 [background:var(--accent-grad)] motion-reduce:transition-none"
            style={{ width: `${width(routeOut)}%` }}
          />
        </span>
        <span className="text-right font-number font-medium whitespace-nowrap text-text">
          {amount(routeOut)}
        </span>
      </li>
      {rows.map((row) => (
        <li key={row.dex} className={grid}>
          <span className="flex min-w-0 flex-col text-muted">
            <span className="truncate">{row.dex} only</span>
            {row.kind === 'quote' && (
              <span className="font-number text-[11px]">{difference(row.percentLess)}</span>
            )}
          </span>
          <span aria-hidden="true" className="h-2.5 rounded-[5px] bg-(--track)">
            {row.kind === 'quote' && (
              <span
                className="block h-2.5 rounded-[5px] bg-(--bar-muted) transition-[width] duration-800 motion-reduce:transition-none"
                style={{ width: `${width(row.outAmount)}%` }}
              />
            )}
          </span>
          <span className="text-right font-number whitespace-nowrap text-muted">
            {row.kind === 'quote' ? amount(row.outAmount) : ROW_VALUE[row.kind]}
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * "Why this route": what the Route does at this size, the Savings story, the Route against its
 * Single-DEX alternatives, and the size presets.
 */
export function RouteStory({
  state,
  setPayAmount,
}: {
  state: QuoteState
  setPayAmount: (amount: bigint) => void
}) {
  const title = headline(state)
  const graph = routeOf(state)
  const comparison = compareRoute(state)
  const told = graph && graph.steps.length > 0 && comparison ? { graph, comparison } : null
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
      {told && (
        <p className="m-0 mt-2 leading-[1.55] text-text-2">
          {story(state, told.graph, told.comparison)}
        </p>
      )}
      {told && <Compare state={state} {...told} />}
      <SizePresets state={state} setPayAmount={setPayAmount} />
    </section>
  )
}
