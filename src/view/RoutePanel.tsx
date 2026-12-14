import { useEffect, useId, useRef, useState } from 'react'
import type { QuoteState, Token } from '../flow/quote-loop.ts'
import {
  isSinglePool,
  layoutRoute,
  routeOf,
  routeShape,
  shareText,
  SOL,
  USDC,
  USDT,
  type RouteGeometry,
  type RouteGraph,
} from '../flow/route.ts'
import { discOf } from './token-disc.ts'

const KNOWN: readonly Token[] = [SOL, USDC, USDT]

function symbolLookup(pay: Token, receive: Token) {
  return (mint: string) =>
    [pay, receive, ...KNOWN].find((token) => token.mint === mint)?.symbol ?? `${mint.slice(0, 4)}…`
}

/** The width of an element, kept current as it resizes; 0 until it has been measured. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.floor(entry.contentRect.width))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

function Diagram({
  graph,
  geometry,
  symbolOf,
}: {
  graph: RouteGraph
  geometry: RouteGeometry
  symbolOf: (mint: string) => string
}) {
  const id = useId()
  const flow = `${id}-flow`
  const gloss = `${id}-gloss`
  const across = geometry.orientation === 'horizontal'
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${geometry.width} ${geometry.height}`}
      className="block h-auto w-full"
    >
      <defs>
        <linearGradient
          id={flow}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="0"
          x2={across ? geometry.width : 0}
          y2={across ? 0 : geometry.height}
        >
          <stop offset="0" style={{ stopColor: 'var(--flow-1)' }} />
          <stop offset="1" style={{ stopColor: 'var(--flow-2)' }} />
        </linearGradient>
        <radialGradient id={gloss} cx=".32" cy=".2" r=".55">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity=".5" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        {geometry.tokens.map((token) => {
          const disc = discOf(symbolOf(token.mint))
          return (
            <linearGradient key={token.mint} id={`${id}-${token.mint}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={disc.from} />
              <stop offset="1" stopColor={disc.to} />
            </linearGradient>
          )
        })}
      </defs>
      {/* Keyed by the Route's shape: a new shape remounts the bands and plays the flow. */}
      <g key={routeShape(graph)}>
        {geometry.bands.map((band) => (
          <g key={band.stepId}>
            <path
              d={band.d}
              pathLength={1}
              fill="none"
              stroke={`url(#${flow})`}
              strokeOpacity=".42"
              strokeWidth={band.width}
              strokeLinecap="round"
              className="route-draw"
            />
            <path
              d={band.d}
              fill="none"
              strokeOpacity=".95"
              strokeWidth={Math.min(6, Math.max(2, band.width * 0.4))}
              strokeDasharray="2 14"
              strokeLinecap="round"
              className="route-dots stroke-flow-dot"
            />
          </g>
        ))}
      </g>
      {geometry.labels.map((label) => (
        <g key={label.stepId}>
          <rect
            x={label.x}
            y={label.y}
            width={label.w}
            height={label.h}
            rx="12"
            className="fill-chip-solid stroke-svg-line"
          />
          <text
            x={label.x + label.w / 2}
            y={label.y + 16}
            textAnchor="middle"
            className="fill-text font-text text-[12.5px] font-semibold"
          >
            {label.dex}
          </text>
          <text
            x={label.x + label.w / 2}
            y={label.y + 29}
            textAnchor="middle"
            className="fill-muted font-number text-[10px]"
          >
            {label.share}
          </text>
        </g>
      ))}
      {geometry.tokens.map((token) => {
        const symbol = symbolOf(token.mint)
        if (token.role === 'via')
          return (
            <g key={token.mint}>
              <circle
                cx={token.cx}
                cy={token.cy}
                r={token.r}
                strokeWidth="1.5"
                className="fill-chip-solid stroke-accent"
              />
              <text
                x={token.cx}
                y={token.cy + 4}
                textAnchor="middle"
                className="fill-text font-text text-[10px] font-semibold"
              >
                {symbol}
              </text>
            </g>
          )
        return (
          <g key={token.mint}>
            <circle cx={token.cx} cy={token.cy} r={token.r} fill={`url(#${id}-${token.mint})`} />
            <circle cx={token.cx} cy={token.cy} r={token.r} fill={`url(#${gloss})`} />
            <text
              x={token.cx}
              y={token.cy + 5}
              textAnchor="middle"
              fill={discOf(symbol).ink}
              className="font-figure text-[13px] font-semibold"
            >
              {symbol}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

const WAITING: Partial<Record<QuoteState['status'], string>> = {
  loading: 'The Route appears with the first Quote.',
  stale: 'Can’t reach Jupiter for a Route, retrying.',
  paused: 'Quotes are paused by Jupiter’s rate limit; the Route appears when they resume.',
  'no-route': 'No route for this pair or size.',
}

/**
 * The Route panel (ADR 0012): the diagram as SVG, and the same Steps as a list, which is what a
 * screen reader reads. While a new Quote loads, the last Route stays, dimmed, so the flow only
 * replays when the shape changes.
 */
export function RoutePanel({ state }: { state: QuoteState }) {
  const { pay, receive, quote, status } = state
  const [shownQuote, setShownQuote] = useState(quote)
  if (quote && quote !== shownQuote) setShownQuote(quote)
  const kept = status === 'loading' ? (quote ?? shownQuote) : quote
  const graph = kept ? routeOf({ quote: kept }) : null
  const [ref, width] = useWidth()
  const symbolOf = symbolLookup(pay, receive)
  const geometry = graph && width > 0 ? layoutRoute(graph, width) : null
  const single = graph !== null && isSinglePool(graph)
  const steps = graph?.steps ?? []

  return (
    <section
      aria-labelledby="route-title"
      className="w-full rounded-[22px] border border-line px-3.5 py-4 shadow-(--card-shadow) backdrop-blur-[16px] [background:var(--card)] md:px-5 md:py-[18px]"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-1.5">
        <h2 id="route-title" className="m-0 font-figure text-lg font-semibold">
          Route{' '}
          {graph && (
            <span className="ms-1 font-text text-[13px] font-normal text-muted">
              {single ? '1 pool' : `${steps.length} pools`}
            </span>
          )}
        </h2>
        {kept && (
          <span className="font-number text-[11px] text-muted md:text-[11.5px]">
            Jupiter /build quote
          </span>
        )}
      </div>
      <div
        ref={ref}
        data-loading={status === 'loading' && graph !== null ? '' : undefined}
        className="mt-2 w-full transition-opacity data-loading:opacity-50"
      >
        {graph && geometry && <Diagram graph={graph} geometry={geometry} symbolOf={symbolOf} />}
      </div>
      {!graph && <p className="m-0 mt-2 text-[13px] text-muted">{WAITING[status]}</p>}
      {single && (
        <p className="m-0 mt-2 text-[13px] text-text-2">
          One pool, nothing to split.{' '}
          <span className="text-muted">Try a bigger size to watch the Route split.</span>
        </p>
      )}
      {graph && (
        <ol
          aria-label="Steps of the Route, with each one’s Share of the Swap"
          className={`m-0 mt-2.5 grid list-none gap-1.5 p-0 ${steps.length > 1 ? 'md:grid-cols-2' : ''}`}
        >
          {steps.map((step) => (
            <li
              key={step.id}
              className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1.5 rounded-[14px] border border-line bg-well px-3 py-[9px]"
            >
              <span className="truncate text-[13px] leading-[1.35]">
                {symbolOf(step.from)} → {step.dex} → {symbolOf(step.to)}
              </span>
              <span className="text-right font-number text-[13px] font-medium">
                {shareText(step.share)}
              </span>
              <span aria-hidden="true" className="col-span-full h-1 rounded-sm bg-(--track)">
                <span
                  className="block h-1 rounded-sm [background:var(--accent-grad)]"
                  style={{ width: `${step.share * 100}%` }}
                />
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
