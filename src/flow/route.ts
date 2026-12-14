// The Route as the View reads it (ADR 0012): the Swap model's graph and layout, passed through
// so the View never imports the Swap model (ADR 0005).
import { routeGraph, type RouteGraph } from '../model/route.ts'
import type { QuoteState } from './quote-loop.ts'

export type { RouteGraph, RouteStep, RouteToken } from '../model/route.ts'
export { isSinglePool, routeShape } from '../model/route.ts'
export type { RouteGeometry, StepLabel, TokenMark } from '../model/route-layout.ts'
export { layoutRoute, NARROW_WIDTH, shareText } from '../model/route-layout.ts'
export { LISTED, SOL, USDC, USDT } from '../model/tokens.ts'

/** The Route of the Quote on screen, or null while there is none. */
export function routeOf({ quote }: Pick<QuoteState, 'quote'>): RouteGraph | null {
  if (!quote) return null
  return routeGraph(quote.routePlan, { pay: quote.inputMint, receive: quote.outputMint })
}

/** The "Try a size" presets (1, 250 and 5,000 SOL), in lamports. */
export const SIZE_PRESETS: readonly { label: string; amount: bigint }[] = [
  { label: '1 SOL', amount: 1_000_000_000n },
  { label: '250 SOL', amount: 250_000_000_000n },
  { label: '5,000 SOL', amount: 5_000_000_000_000n },
]
