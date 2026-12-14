import { describe, expect, it } from 'vitest'
import oneSol from '../../fixtures/jupiter/build-1-sol-usdc.json'
import twoFiftySol from '../../fixtures/jupiter/build-250-sol-usdc.json'
import fiveThousandSol from '../../fixtures/jupiter/build-5000-sol-usdc.json'
import type { RoutePlanStep } from './quote.ts'
import { isSinglePool, routeGraph, routeShape, type RouteGraph } from './route.ts'
import { SOL, USDC } from './tokens.ts'

const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'

interface SavedStep {
  swapInfo: Record<string, string>
  bps: number
}

/** The route plan of a saved `/build` answer, in the shape the Jupiter adapter parses it to. */
function planOf(saved: { response: { body: { routePlan: SavedStep[] } } }): RoutePlanStep[] {
  return saved.response.body.routePlan.map(({ swapInfo, bps }) => ({
    swapInfo: {
      ammKey: swapInfo.ammKey!,
      label: swapInfo.label!,
      inputMint: swapInfo.inputMint!,
      outputMint: swapInfo.outputMint!,
      inAmount: BigInt(swapInfo.inAmount!),
      outAmount: BigInt(swapInfo.outAmount!),
    },
    bps,
  }))
}

const graphOf = (saved: Parameters<typeof planOf>[0]) =>
  routeGraph(planOf(saved), { pay: SOL.mint, receive: USDC.mint })

const shares = (graph: RouteGraph) =>
  Object.fromEntries(graph.steps.map((step) => [step.dex, step.share]))

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

describe('Route graph', () => {
  it('draws 1 SOL to USDC through one Pool with all of the Swap', () => {
    const graph = graphOf(oneSol)
    expect(graph.steps).toHaveLength(1)
    expect(graph.steps[0]).toMatchObject({ dex: 'BisonFi', from: SOL.mint, to: USDC.mint })
    expect(graph.steps[0]!.share).toBe(1)
    expect(isSinglePool(graph)).toBe(true)
    expect(graph.tokens).toEqual([
      { mint: SOL.mint, depth: 0 },
      { mint: USDC.mint, depth: 1 },
    ])
  })

  it('splits 250 SOL across two Pools by their bps', () => {
    const graph = graphOf(twoFiftySol)
    expect(shares(graph)).toEqual({ BisonFi: 0.64, Whirlpool: 0.36 })
    expect(isSinglePool(graph)).toBe(false)
    expect(graph.depth).toBe(1)
  })

  it('gives a Hop the Share of the branch it continues, not its own 100%', () => {
    const graph = graphOf(fiveThousandSol)
    expect(shares(graph)).toEqual({
      BisonFi: 0.5222,
      Scorch: 0.2427,
      Whirlpool: 0.2351,
      'Raydium CLMM': 0.2351,
    })
    const hop = graph.steps.find((step) => step.dex === 'Raydium CLMM')!
    expect(hop).toMatchObject({ from: USDT, to: USDC.mint, inAmount: 68_176_231_004n })
  })

  it('puts the intermediate token in its own column and lets direct Steps span it', () => {
    const graph = graphOf(fiveThousandSol)
    expect(graph.tokens).toEqual([
      { mint: SOL.mint, depth: 0 },
      { mint: USDT, depth: 1 },
      { mint: USDC.mint, depth: 2 },
    ])
    expect(graph.depth).toBe(2)
    const spans = Object.fromEntries(graph.steps.map((s) => [s.dex, [s.fromDepth, s.toDepth]]))
    expect(spans).toEqual({
      BisonFi: [0, 2],
      Scorch: [0, 2],
      Whirlpool: [0, 1],
      'Raydium CLMM': [1, 2],
    })
  })

  it('gives Shares that add up to the whole Swap leaving the Pay token and reaching the Receive token', () => {
    for (const saved of [oneSol, twoFiftySol, fiveThousandSol]) {
      const graph = graphOf(saved)
      const leaving = graph.steps.filter((s) => s.from === SOL.mint).map((s) => s.share)
      const reaching = graph.steps.filter((s) => s.to === USDC.mint).map((s) => s.share)
      expect(sum(leaving)).toBeCloseTo(1, 9)
      expect(sum(reaching)).toBeCloseTo(1, 9)
    }
  })

  it('orders Steps by depth, then by Share, biggest first', () => {
    expect(graphOf(fiveThousandSol).steps.map((s) => s.dex)).toEqual([
      'BisonFi',
      'Scorch',
      'Whirlpool',
      'Raydium CLMM',
    ])
  })

  it('has no Steps for an empty route plan', () => {
    const graph = routeGraph([], { pay: SOL.mint, receive: USDC.mint })
    expect(graph.steps).toEqual([])
    expect(isSinglePool(graph)).toBe(false)
  })
})

describe('Route shape', () => {
  it('stays the same when a refresh only moves amounts and Shares', () => {
    const plan = planOf(fiveThousandSol)
    const refreshed = plan.map((step, i) => ({
      ...step,
      bps: i === 0 ? step.bps + 12 : i === 1 ? step.bps - 12 : step.bps,
      swapInfo: { ...step.swapInfo, outAmount: step.swapInfo.outAmount + 1000n },
    }))
    const ends = { pay: SOL.mint, receive: USDC.mint }
    expect(routeShape(routeGraph(refreshed, ends))).toBe(routeShape(routeGraph(plan, ends)))
  })

  it('changes when the Route goes through other Pools', () => {
    expect(routeShape(graphOf(twoFiftySol))).not.toBe(routeShape(graphOf(fiveThousandSol)))
    expect(routeShape(graphOf(oneSol))).not.toBe(routeShape(graphOf(twoFiftySol)))
  })
})
