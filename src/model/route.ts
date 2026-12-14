import type { RoutePlanStep } from './quote.ts'

/** A token in the Route graph, in the column of its depth: the Pay token is 0. */
export interface RouteToken {
  mint: string
  depth: number
}

/** One Step of the Route: a swap through one Pool, with its Share of the whole Swap. */
export interface RouteStep {
  /** Unique within the graph: the Pool and the tokens it trades. */
  id: string
  pool: string
  dex: string
  from: string
  to: string
  fromDepth: number
  toDepth: number
  /** The part of the whole Swap's Pay amount that flows through this Step, 0 to 1. */
  share: number
  /** In the base units of `from` and `to` (ADR 0006). */
  inAmount: bigint
  outAmount: bigint
}

export interface RouteGraph {
  pay: string
  receive: string
  /** By depth; tokens at one depth keep the route plan's order. */
  tokens: RouteToken[]
  /** By depth of their input, then Share, biggest first. */
  steps: RouteStep[]
  /** The Receive token's depth: how many columns the Route needs, less one. */
  depth: number
}

/**
 * The Route graph of a Quote's route plan (ADR 0012). Jupiter's `bps` are a share of each Step's
 * own input token, so a Step's Share of the whole Swap is its part of what flows into that token.
 */
export function routeGraph(
  plan: readonly RoutePlanStep[],
  { pay, receive }: { pay: string; receive: string },
): RouteGraph {
  const depth = new Map<string, number>([[pay, 0]])
  // Longest path from the Pay token: relax at most once per Step, since the plan is a DAG.
  for (let round = 0; round < plan.length; round++) {
    let moved = false
    for (const { swapInfo } of plan) {
      const from = depth.get(swapInfo.inputMint)
      if (from === undefined) continue
      if ((depth.get(swapInfo.outputMint) ?? -1) < from + 1) {
        depth.set(swapInfo.outputMint, from + 1)
        moved = true
      }
    }
    if (!moved) break
  }
  const depthOf = (mint: string) => depth.get(mint) ?? 0
  const deepest = Math.max(0, ...depth.values())
  // The Receive token ends the Route, in the last column.
  if (plan.length > 0) depth.set(receive, deepest)

  const inflow = new Map<string, number>([[pay, 1]])
  const bpsFrom = new Map<string, number>()
  for (const { swapInfo, bps } of plan)
    bpsFrom.set(swapInfo.inputMint, (bpsFrom.get(swapInfo.inputMint) ?? 0) + bps)

  const byInput = [...plan].sort(
    (a, b) => depthOf(a.swapInfo.inputMint) - depthOf(b.swapInfo.inputMint),
  )
  const steps: RouteStep[] = byInput.map(({ swapInfo, bps }) => {
    const total = bpsFrom.get(swapInfo.inputMint) || 1
    const share = ((inflow.get(swapInfo.inputMint) ?? 0) * bps) / total
    inflow.set(swapInfo.outputMint, (inflow.get(swapInfo.outputMint) ?? 0) + share)
    return {
      id: `${swapInfo.ammKey}:${swapInfo.inputMint}>${swapInfo.outputMint}`,
      pool: swapInfo.ammKey,
      dex: swapInfo.label,
      from: swapInfo.inputMint,
      to: swapInfo.outputMint,
      fromDepth: depthOf(swapInfo.inputMint),
      toDepth: depthOf(swapInfo.outputMint),
      share,
      inAmount: swapInfo.inAmount,
      outAmount: swapInfo.outAmount,
    }
  })
  steps.sort((a, b) => a.fromDepth - b.fromDepth || b.share - a.share)

  const tokens: RouteToken[] = [...depth]
    .filter(([mint]) => plan.length > 0 || mint === pay)
    .map(([mint, d]) => ({ mint, depth: d }))
    .sort((a, b) => a.depth - b.depth)
  return { pay, receive, tokens, steps, depth: plan.length > 0 ? depthOf(receive) : 0 }
}

/** A Route through one Pool: the designed "one pool, nothing to split" state. */
export const isSinglePool = (graph: RouteGraph): boolean => graph.steps.length === 1

/**
 * Which Pools the Route goes through, between which tokens. A refresh that only moves amounts or
 * Shares keeps the shape, so the diagram's flow plays only when the shape changes (ADR 0012).
 */
export const routeShape = (graph: RouteGraph): string =>
  graph.steps
    .map((step) => step.id)
    .sort()
    .join('|')
