// Single-DEX alternatives and Savings: pure, no I/O (ADR 0005). Amounts stay bigint base units of
// the Receive token (ADR 0006); the percentage is a float, for display only.
import type { Quote } from './quote.ts'
import { routeGraph } from './route.ts'

/**
 * Asked when the Route uses one DEX, by Jupiter's exact `swapInfo.label`, which is what `dexes=`
 * takes.
 */
export const ONE_DEX_ALTERNATIVES: readonly string[] = ['Whirlpool', 'Raydium CLMM', 'Meteora DLMM']

/** One Single-DEX alternative as the Quote loop holds it. */
export type Alternative = { dex: string } & (
  | { kind: 'loading' }
  | { kind: 'quote'; outAmount: bigint }
  | { kind: 'no-route' }
  /** Jupiter didn't answer (rate limit, network or server); asked again on the next round. */
  | { kind: 'unavailable' }
)

/**
 * Which DEXes to ask a Single-DEX alternative for: the two with the biggest Share of the Route,
 * or, when the Route uses one DEX, the fixed list without that DEX.
 */
export function alternativeDexes(quote: Quote): string[] {
  const graph = routeGraph(quote.routePlan, { pay: quote.inputMint, receive: quote.outputMint })
  const byDex = new Map<string, number>()
  for (const step of graph.steps) byDex.set(step.dex, (byDex.get(step.dex) ?? 0) + step.share)
  if (byDex.size === 0) return []
  if (byDex.size === 1) return ONE_DEX_ALTERNATIVES.filter((dex) => !byDex.has(dex))
  return [...byDex]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([dex]) => dex)
}

/**
 * How much more of the Receive token the Route gets than the best Single-DEX alternative that
 * answered, never below zero. None for a one-Pool Route, which has nothing to split, or while no
 * alternative has a Quote.
 */
export function savings(
  quote: Quote,
  alternatives: readonly Alternative[],
): { amount: bigint; versus: string } | null {
  if (quote.routePlan.length <= 1) return null
  let best: { dex: string; outAmount: bigint } | null = null
  for (const alternative of alternatives)
    if (alternative.kind === 'quote' && (!best || alternative.outAmount > best.outAmount))
      best = alternative
  if (!best) return null
  const amount = quote.outAmount - best.outAmount
  return { amount: amount > 0n ? amount : 0n, versus: best.dex }
}

/** How much less an alternative's Receive amount is than the Route's: base units and percent. */
export function shortfall(quote: Quote, outAmount: bigint): { amount: bigint; percent: number } {
  const amount = quote.outAmount - outAmount
  const percent = quote.outAmount > 0n ? (Number(amount) / Number(quote.outAmount)) * 100 : 0
  return { amount, percent }
}
