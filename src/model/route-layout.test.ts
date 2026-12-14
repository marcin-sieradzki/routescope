import { describe, expect, it } from 'vitest'
import oneSol from '../../fixtures/jupiter/build-1-sol-usdc.json'
import twoFiftySol from '../../fixtures/jupiter/build-250-sol-usdc.json'
import fiveThousandSol from '../../fixtures/jupiter/build-5000-sol-usdc.json'
import type { RoutePlanStep } from './quote.ts'
import {
  layoutRoute,
  MAX_BAND,
  MIN_BAND,
  shareText,
  type RouteGeometry,
  type StepLabel,
} from './route-layout.ts'
import { routeGraph, type RouteGraph } from './route.ts'
import { SOL, USDC } from './tokens.ts'

const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'
const MSOL = 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So'
const ends = { pay: SOL.mint, receive: USDC.mint }

interface Saved {
  response: { body: { routePlan: { swapInfo: Record<string, string>; bps: number }[] } }
}

const graphOf = (saved: Saved) =>
  routeGraph(
    saved.response.body.routePlan.map(({ swapInfo, bps }) => ({
      swapInfo: {
        ammKey: swapInfo.ammKey!,
        label: swapInfo.label!,
        inputMint: swapInfo.inputMint!,
        outputMint: swapInfo.outputMint!,
        inAmount: BigInt(swapInfo.inAmount!),
        outAmount: BigInt(swapInfo.outAmount!),
      },
      bps,
    })),
    ends,
  )

const step = (label: string, from: string, to: string, bps: number): RoutePlanStep => ({
  swapInfo: {
    ammKey: `${label}-${from.slice(0, 4)}-${to.slice(0, 4)}`,
    label,
    inputMint: from,
    outputMint: to,
    inAmount: 1n,
    outAmount: 1n,
  },
  bps,
})

/** Six ways from SOL, two of them Hops, with long DEX names: the crowded case. */
const crowded: RouteGraph = routeGraph(
  [
    step('Whirlpool', SOL.mint, USDC.mint, 2800),
    step('Raydium CLMM', SOL.mint, USDC.mint, 2200),
    step('Meteora DLMM', SOL.mint, USDC.mint, 1600),
    step('SolFi', SOL.mint, USDC.mint, 1400),
    step('Sanctum Infinity', SOL.mint, MSOL, 1200),
    step('Whirlpool', MSOL, USDC.mint, 10000),
    step('Raydium', SOL.mint, USDT, 800),
    step('Obric V2', USDT, USDC.mint, 10000),
  ],
  ends,
)

const graphs: [string, RouteGraph][] = [
  ['single Pool', graphOf(oneSol)],
  ['Split', graphOf(twoFiftySol)],
  ['Split with a Hop', graphOf(fiveThousandSol)],
  ['crowded', crowded],
]
const WIDTHS = [320, 360, 390, 479, 480, 560, 680, 760, 1000]

const overlaps = (a: StepLabel, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const labelOf = (geometry: RouteGeometry, graph: RouteGraph, dex: string) =>
  geometry.labels.find((l) => l.stepId === graph.steps.find((s) => s.dex === dex)!.id)!

const centreOf = (label: StepLabel) => ({ x: label.x + label.w / 2, y: label.y + label.h / 2 })

describe('Route layout', () => {
  it('lays a wide panel out left to right and a phone’s top to bottom', () => {
    const graph = graphOf(fiveThousandSol)
    const wide = layoutRoute(graph, 760)
    expect(wide.orientation).toBe('horizontal')
    const [pay, , receive] = wide.tokens
    expect(pay).toMatchObject({ role: 'pay', cy: receive!.cy })
    expect(pay!.cx).toBeLessThan(receive!.cx)

    expect(layoutRoute(graph, 480).orientation).toBe('horizontal')
    const narrow = layoutRoute(graph, 479)
    expect(narrow.orientation).toBe('vertical')
    const [top, , bottom] = narrow.tokens
    expect(top).toMatchObject({ role: 'pay', cx: bottom!.cx })
    expect(top!.cy).toBeLessThan(bottom!.cy)
    expect(narrow.height).toBeGreaterThan(narrow.width / 2)
  })

  it('puts a column per depth, with the intermediate token between Pay and Receive', () => {
    const geometry = layoutRoute(graphOf(fiveThousandSol), 760)
    const [pay, via, receive] = geometry.tokens
    expect(via).toMatchObject({ mint: USDT, role: 'via' })
    expect(via!.cx).toBeCloseTo((pay!.cx + receive!.cx) / 2, 5)
  })

  it('keeps a Hop in the lane of the Step that fed its token, and spanning Steps in their own', () => {
    const graph = graphOf(fiveThousandSol)
    const geometry = layoutRoute(graph, 760)
    const via = geometry.tokens.find((t) => t.role === 'via')!
    const whirlpool = centreOf(labelOf(geometry, graph, 'Whirlpool'))
    const hop = centreOf(labelOf(geometry, graph, 'Raydium CLMM'))
    expect(whirlpool.y).toBe(via.cy)
    expect(hop.y).toBe(via.cy)
    expect(whirlpool.x).toBeLessThan(via.cx)
    expect(hop.x).toBeGreaterThan(via.cx)
    for (const dex of ['BisonFi', 'Scorch']) {
      const spanning = labelOf(geometry, graph, dex)
      // A Step from Pay straight to Receive crosses the intermediate column in another lane.
      expect(spanning.x).toBeLessThan(via.cx)
      expect(spanning.x + spanning.w).toBeGreaterThan(via.cx)
      expect(Math.abs(centreOf(spanning).y - via.cy)).toBeGreaterThanOrEqual(spanning.h / 2 + via.r)
    }
    const spanBand = geometry.bands.find((b) => b.stepId === graph.steps[0]!.id)!
    const [pay, , receive] = geometry.tokens
    expect(spanBand.d.startsWith(`M${pay!.cx + pay!.r} ${pay!.cy} `)).toBe(true)
    expect(spanBand.d.endsWith(` ${receive!.cx - receive!.r} ${receive!.cy}`)).toBe(true)
  })

  it('draws bands as wide as their Share, never under the minimum', () => {
    const graph = graphOf(fiveThousandSol)
    const widths = Object.fromEntries(
      layoutRoute(graph, 760).bands.map((b) => [
        graph.steps.find((s) => s.id === b.stepId)!.dex,
        b.width,
      ]),
    )
    expect(widths.BisonFi).toBeCloseTo(0.5222 * MAX_BAND, 1)
    expect(widths.Scorch! / widths.BisonFi!).toBeCloseTo(0.2427 / 0.5222, 2)
    expect(widths['Raydium CLMM']).toBe(widths.Whirlpool)
    expect(layoutRoute(graphOf(oneSol), 760).bands[0]!.width).toBe(MAX_BAND)

    const tiny = routeGraph(
      [step('Whirlpool', SOL.mint, USDC.mint, 9950), step('SolFi', SOL.mint, USDC.mint, 50)],
      ends,
    )
    const solFi = layoutRoute(tiny, 760).bands.find((b) => b.stepId === tiny.steps[1]!.id)!
    expect(solFi.width).toBe(MIN_BAND)
  })

  it('draws one Pool as a single straight band through its label', () => {
    const geometry = layoutRoute(graphOf(oneSol), 760)
    expect(geometry.bands).toHaveLength(1)
    const [pay, receive] = geometry.tokens
    expect(centreOf(geometry.labels[0]!).y).toBe(pay!.cy)
    expect(receive!.cy).toBe(pay!.cy)
    expect(geometry.labels[0]).toMatchObject({ dex: 'BisonFi', share: '100%' })
  })

  for (const [name, graph] of graphs) {
    it(`never lets labels overlap each other or a token, at any width (${name})`, () => {
      for (const width of WIDTHS) {
        const geometry = layoutRoute(graph, width)
        const { labels, tokens } = geometry
        for (const [i, a] of labels.entries()) {
          for (const b of labels.slice(i + 1)) expect(overlaps(a, b), `${width}px`).toBe(false)
          for (const t of tokens) {
            const disc = { x: t.cx - t.r, y: t.cy - t.r, w: 2 * t.r, h: 2 * t.r }
            expect(overlaps(a, disc), `${a.dex} on ${t.mint} at ${width}px`).toBe(false)
          }
          expect(a.x).toBeGreaterThanOrEqual(0)
          expect(a.y).toBeGreaterThanOrEqual(0)
          expect(a.x + a.w).toBeLessThanOrEqual(geometry.width)
          expect(a.y + a.h).toBeLessThanOrEqual(geometry.height)
        }
      }
    })
  }

  it('labels every Step of the presets, in full, on a phone and on a desktop', () => {
    for (const [, graph] of graphs.slice(0, 3)) {
      for (const width of [360, 390, 560, 760]) {
        const { labels } = layoutRoute(graph!, width)
        expect(labels.map((l) => l.dex).sort()).toEqual(graph!.steps.map((s) => s.dex).sort())
      }
    }
  })

  it('cuts a long DEX name short rather than let it collide in a crowded narrow layout', () => {
    const { labels } = layoutRoute(crowded, 320)
    expect(labels.length).toBeGreaterThanOrEqual(6)
    expect(labels.some((l) => l.dex.endsWith('…'))).toBe(true)
  })
})

describe('Share text', () => {
  it('writes one decimal, none on whole numbers, and never 0% for a Share there is', () => {
    expect(shareText(1)).toBe('100%')
    expect(shareText(0.5222)).toBe('52.2%')
    expect(shareText(0.2351)).toBe('23.5%')
    expect(shareText(0.36)).toBe('36%')
    expect(shareText(0.0004)).toBe('<0.1%')
  })
})
