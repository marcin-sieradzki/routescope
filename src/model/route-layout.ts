import type { RouteGraph, RouteStep } from './route.ts'

// The Route diagram's geometry (ADR 0012): pure, so the View only draws what this returns.

export type Orientation = 'horizontal' | 'vertical'

export interface TokenMark {
  mint: string
  role: 'pay' | 'receive' | 'via'
  cx: number
  cy: number
  r: number
}

export interface Band {
  stepId: string
  /** An SVG path from the Step's input token to its output token. */
  d: string
  /** Stroke width, proportional to the Step's Share, never under the minimum. */
  width: number
}

export interface StepLabel {
  stepId: string
  x: number
  y: number
  w: number
  h: number
  /** The DEX's name, cut short with an ellipsis when the box had to be narrower. */
  dex: string
  share: string
}

export interface RouteGeometry {
  orientation: Orientation
  width: number
  height: number
  tokens: TokenMark[]
  bands: Band[]
  /** One per Step, except a Step whose label found no free place: its band is still drawn. */
  labels: StepLabel[]
}

/** How wide a text is drawn, in px: the DEX name (12.5 px semibold) or the Share (10 px mono). */
export type Measure = (text: string, kind: 'dex' | 'share') => number

/** Below this width the diagram is stacked from top to bottom (ADR 0012). */
export const NARROW_WIDTH = 480
export const MIN_BAND = 3
export const MAX_BAND = 18
export const LABEL_HEIGHT = 36

const END_R = 24
const VIA_R = 17
const EDGE = 4
const LANE = 52
const MAX_LANE_WIDTH = 150
const ROW = 2 * LABEL_HEIGHT + 44
const GAP = 4
const SLIDE = 6
const LABEL_PAD = 20
const MIN_DEX_CHARS = 3

const approximate: Measure = (text, kind) => text.length * (kind === 'dex' ? 7.2 : 6.1)

/** A Share as the diagram writes it: one decimal, none on whole numbers. */
export function shareText(share: number): string {
  const tenths = Math.round(share * 1000)
  if (tenths === 0 && share > 0) return '<0.1%'
  return `${tenths % 10 === 0 ? tenths / 10 : (tenths / 10).toFixed(1)}%`
}

export const bandWidth = (share: number): number => Math.max(MIN_BAND, share * MAX_BAND)

interface Rect {
  x: number
  y: number
  w: number
  h: number
}

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Centres from `mid` outwards, alternating sides, that stay within `min` to `max`. */
function slides(mid: number, min: number, max: number): number[] {
  if (min > max) return []
  const start = Math.min(max, Math.max(min, mid))
  const found = [start]
  for (let o = SLIDE; start + o <= max || start - o >= min; o += SLIDE) {
    if (start + o <= max) found.push(start + o)
    if (start - o >= min) found.push(start - o)
  }
  return found
}

const round = (n: number) => Math.round(n * 10) / 10

/**
 * Lanes across the flow: a Step keeps one lane over every column gap it crosses, no two Steps
 * share a lane in a gap, and a Hop stays in the lane of the Step that fed its token.
 */
function assignLanes(graph: RouteGraph) {
  const taken: Set<number>[] = Array.from({ length: Math.max(1, graph.depth) }, () => new Set())
  const tokenLane = new Map<string, number>()
  const stepLane = new Map<string, number>()
  const free = (lane: number, step: RouteStep) => {
    for (let g = step.fromDepth; g < step.toDepth; g++) if (taken[g]?.has(lane)) return false
    return true
  }
  for (const step of graph.steps) {
    const preferred = tokenLane.get(step.from)
    let lane = preferred !== undefined && free(preferred, step) ? preferred : 0
    if (lane !== preferred) while (!free(lane, step)) lane++
    for (let g = step.fromDepth; g < step.toDepth; g++) taken[g]?.add(lane)
    stepLane.set(step.id, lane)
    if (step.to !== graph.receive && !tokenLane.has(step.to)) tokenLane.set(step.to, lane)
  }
  const lanes = Math.max(1, ...[...stepLane.values()].map((lane) => lane + 1))
  return { lanes, stepLane, tokenLane }
}

/**
 * Lays a Route graph out in `width` px (ADR 0012): a column per depth along the flow, a lane per
 * Step across it, bands as wide as their Share with a minimum, and labels that never overlap
 * each other or a token. Under 480 px the flow runs from top to bottom.
 */
export function layoutRoute(
  graph: RouteGraph,
  width: number,
  { measure = approximate }: { measure?: Measure } = {},
): RouteGeometry {
  const orientation: Orientation = width < NARROW_WIDTH ? 'vertical' : 'horizontal'
  const across = orientation === 'horizontal'
  const { lanes, stepLane, tokenLane } = assignLanes(graph)
  const depth = Math.max(1, graph.depth)

  // u runs along the flow, v across it; `point` turns them into x and y.
  const uStart = EDGE + END_R
  const uEnd = across ? width - EDGE - END_R : uStart + depth * ROW
  const length = across ? width : uEnd + END_R + EDGE
  const laneSize = across ? LANE : Math.min(MAX_LANE_WIDTH, (width - 2 * EDGE) / lanes)
  const breadth = across ? Math.max(2 * END_R + 2 * EDGE + 8, lanes * LANE + 8) : width
  const columnU = (d: number) => uStart + (d * (uEnd - uStart)) / depth
  const laneV = (lane: number) => breadth / 2 + (lane - (lanes - 1) / 2) * laneSize
  const point = (u: number, v: number) => (across ? [u, v] : [v, u]) as [number, number]
  const rect = (u: number, v: number, along: number, side: number): Rect => {
    const [x, y] = point(u - along / 2, v - side / 2)
    return across ? { x, y, w: along, h: side } : { x, y, w: side, h: along }
  }

  const tokens: TokenMark[] = graph.tokens.map(({ mint, depth: d }) => {
    const role = mint === graph.pay ? 'pay' : mint === graph.receive ? 'receive' : 'via'
    const lane = tokenLane.get(mint)
    const v = role === 'via' && lane !== undefined ? laneV(lane) : breadth / 2
    const [cx, cy] = point(columnU(d), v)
    return { mint, role, cx, cy, r: role === 'via' ? VIA_R : END_R }
  })
  const tokenAt = new Map(tokens.map((t) => [t.mint, t]))
  const along = (t: TokenMark) => (across ? t.cx : t.cy)
  const acrossOf = (t: TokenMark) => (across ? t.cy : t.cx)

  const placed: Rect[] = tokens.map((t) => ({
    x: t.cx - t.r - GAP,
    y: t.cy - t.r - GAP,
    w: 2 * (t.r + GAP),
    h: 2 * (t.r + GAP),
  }))
  const height = across ? breadth : length
  const inside = (r: Rect) => r.x >= 0 && r.y >= 0 && r.x + r.w <= width && r.y + r.h <= height

  // Bigger Shares choose their place first.
  const labels = new Map<string, StepLabel>()
  const straight = new Map<string, [number, number]>()
  for (const step of [...graph.steps].sort((a, b) => b.share - a.share)) {
    const from = tokenAt.get(step.from)!
    const to = tokenAt.get(step.to)!
    const v = laneV(stepLane.get(step.id)!)
    const lo = along(from) + from.r + GAP
    const hi = along(to) - to.r - GAP
    const mid = (along(from) + along(to)) / 2
    const share = shareText(step.share)
    const shareWidth = measure(share, 'share')
    found: for (
      let chars = step.dex.length;
      chars >= Math.min(MIN_DEX_CHARS, step.dex.length);
      chars--
    ) {
      const dex = chars === step.dex.length ? step.dex : `${step.dex.slice(0, chars).trimEnd()}…`
      const w = Math.ceil(Math.max(measure(dex, 'dex'), shareWidth) + LABEL_PAD)
      const extent = across ? w : LABEL_HEIGHT
      const side = across ? LABEL_HEIGHT : w
      for (const u of slides(mid, lo + extent / 2, hi - extent / 2)) {
        const box = rect(u, v, extent, side)
        if (!inside(box) || placed.some((p) => overlaps(p, box))) continue
        placed.push(box)
        labels.set(step.id, { stepId: step.id, ...box, dex, share })
        straight.set(step.id, [u - extent / 2, u + extent / 2])
        break found
      }
    }
  }

  const bands: Band[] = graph.steps.map((step) => {
    const from = tokenAt.get(step.from)!
    const to = tokenAt.get(step.to)!
    const v = laneV(stepLane.get(step.id)!)
    const mid = (along(from) + along(to)) / 2
    const s = along(from) + from.r
    const e = along(to) - to.r
    const [b0, b1] = straight.get(step.id) ?? [mid, mid]
    const p = (u: number, w: number) => point(u, w).map(round).join(' ')
    const k0 = (b0 - s) * 0.55
    const k1 = (e - b1) * 0.55
    const d =
      `M${p(s, acrossOf(from))} C${p(s + k0, acrossOf(from))} ${p(b0 - k0, v)} ${p(b0, v)}` +
      ` L${p(b1, v)} C${p(b1 + k1, v)} ${p(e - k1, acrossOf(to))} ${p(e, acrossOf(to))}`
    return { stepId: step.id, d, width: round(bandWidth(step.share)) }
  })

  return {
    orientation,
    width,
    height: Math.ceil(height),
    tokens,
    bands,
    labels: graph.steps.flatMap((step) => labels.get(step.id) ?? []),
  }
}
