// Contrast of the crypto look's tokens in both themes (WCAG 2.2: 4.5:1 for text, 3:1 for
// controls and graphics; ADR 0013). Reads the tokens from src/view/styles.css, so a token change
// shows up here. Run: node scripts/contrast.mjs (exits 1 if a required pair fails).
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/view/styles.css', import.meta.url), 'utf8')

function block(selector) {
  const start = css.indexOf(selector)
  if (start < 0) throw new Error(`No ${selector} in styles.css`)
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start))
  const tokens = {}
  for (const [, name, value] of body.matchAll(/--([\w-]+):\s*([^;]+);/g))
    tokens[name] = value.trim()
  return tokens
}

const themes = {
  dark: block(":root[data-theme='dark'] {"),
  light: block(":root[data-theme='light'] {"),
}

function parse(colour) {
  const hex = colour.match(/^#([0-9a-f]{6})$/i)
  if (hex) {
    const n = parseInt(hex[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]
  }
  const rgba = colour.match(/^rgba?\(([^)]+)\)$/)
  if (rgba) {
    const [r, g, b, a = '1'] = rgba[1].split(/[,\s/]+/).filter(Boolean)
    return [Number(r), Number(g), Number(b), Number(a)]
  }
  return null
}

/** `top` over `bottom`, both [r, g, b, a]; the result is opaque when `bottom` is. */
function over(top, bottom) {
  const a = top[3]
  return [0, 1, 2].map((i) => top[i] * a + bottom[i] * (1 - a)).concat(1)
}

function luminance([r, g, b]) {
  const lin = (c) => {
    c /= 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function ratio(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (l1 + 0.05) / (l2 + 0.05)
}

// The card surfaces: the swap card is a gradient from solid to solid-2, so text is checked on
// both ends; wells and chips are translucent over it.
const well = (t) => over(t.well, t['solid-2'])
const chip = (t) => over(t.chip, t.solid)
const head = (t) => over(t['head-bg'], t.bg)

/** Each check: what it is, foreground and background builders, the ratio needed (0 = report). */
const checks = [
  ['text', 'text on page', (t) => [t.text, t.bg]],
  ['text', 'text on header', (t) => [t.text, head(t)]],
  ['text', 'text on swap card (top)', (t) => [t.text, t.solid]],
  ['text', 'text on swap card (bottom)', (t) => [t.text, t['solid-2']]],
  ['text', 'text on well (amounts)', (t) => [t.text, well(t)]],
  ['text', 'text on chip (theme toggle)', (t) => [t.text, chip(t)]],
  ['text', 'text on token chip', (t) => [t.text, over(t['tok-bg'], well(t))]],
  ['text', 'text-2 on swap card', (t) => [t['text-2'], t.solid]],
  ['text', 'muted on swap card (top)', (t) => [t.muted, t.solid]],
  ['text', 'muted on swap card (bottom)', (t) => [t.muted, t['solid-2']]],
  ['text', 'muted on well (labels, stale amount)', (t) => [t.muted, well(t)]],
  ['text', 'muted on chip', (t) => [t.muted, chip(t)]],
  ['text', 'muted on page', (t) => [t.muted, t.bg]],
  ['text', 'accent-text on swap card (links, Half, Max)', (t) => [t['accent-text'], t.solid]],
  ['text', 'accent-text on chip', (t) => [t['accent-text'], chip(t)]],
  ['text', 'accent-ink on accent gradient start', (t) => [t['accent-ink'], t['accent-1']]],
  ['text', 'accent-ink on accent gradient middle', (t) => [t['accent-ink'], t['accent-2']]],
  ['text', 'accent-ink on accent gradient end', (t) => [t['accent-ink'], t['accent-3']]],
  ['text', 'pos on swap card (low impact, Best)', (t) => [t.pos, t.solid]],
  ['text', 'pos on pos-bg (Best tag)', (t) => [t.pos, over(t['pos-bg'], t.solid)]],
  ['text', 'text on pos-bg (Swap confirmed)', (t) => [t.text, over(t['pos-bg'], t.solid)]],
  ['text', 'muted on pos-bg (Swap confirmed)', (t) => [t.muted, over(t['pos-bg'], t.solid)]],
  [
    'text',
    'accent-text on pos-bg (Swap confirmed: Solscan link)',
    (t) => [t['accent-text'], over(t['pos-bg'], t.solid)],
  ],
  ['graphic', 'pos-ink on pos (Swap confirmed tick)', (t) => [t['pos-ink'], t.pos]],
  ['graphic', 'pos on swap card (Swap confirmed disc)', (t) => [t.pos, t.solid]],
  ['text', 'warn on swap card (high impact)', (t) => [t.warn, t.solid]],
  ['text', 'neg on well (More than your balance)', (t) => [t.neg, well(t)]],
  ['text', 'text on Route labels (chip-solid)', (t) => [t.text, t['chip-solid']]],
  ['text', 'muted on Route labels (chip-solid)', (t) => [t.muted, t['chip-solid']]],
  [
    'text',
    'accent-text on accent-soft (pressed size preset)',
    (t) => [t['accent-text'], over(t['accent-soft'], well(t))],
  ],
  ['text', 'text on accent-soft (demo banner)', (t) => [t.text, over(t['accent-soft'], head(t))]],
  ['text', 'muted on accent-soft (demo banner)', (t) => [t.muted, over(t['accent-soft'], head(t))]],
  [
    'text',
    'accent-text on chip over accent-soft (Leave demo)',
    (t) => [t['accent-text'], over(t.chip, over(t['accent-soft'], head(t)))],
  ],
  ['graphic', 'focus ring (accent) on page', (t) => [t.accent, t.bg]],
  ['graphic', 'focus ring (accent) on swap card', (t) => [t.accent, t.solid]],
  ['graphic', 'focus ring (accent) on well', (t) => [t.accent, well(t)]],
  ['graphic', 'accent ring and dots on chip', (t) => [t.accent, chip(t)]],
  [
    'graphic',
    'field-line on well (search field edge)',
    (t) => [over(t['field-line'], well(t)), well(t)],
  ],
  ['text', 'warn on chip (Unverified tag, highlighted row)', (t) => [t.warn, chip(t)]],
  ['text', 'pos on well (Review: balance gains)', (t) => [t.pos, well(t)]],
  ['text', 'warn on well (Review: Authority change, Unverified token)', (t) => [t.warn, well(t)]],
  [
    'text',
    'text-2 on chip over well (Review: program log)',
    (t) => [t['text-2'], over(t.chip, well(t))],
  ],
  [
    'graphic',
    'warn on its 16% tint (Review: a check that failed)',
    (t) => [t.warn, over([...t.warn.slice(0, 3), 0.16], t.solid)],
  ],
  ['graphic', 'Route flow start on card', (t) => [t['flow-1'], t.solid]],
  ['graphic', 'Route flow end on card', (t) => [t['flow-2'], t.solid]],
  ['info', 'line on swap card (decorative edge)', (t) => [over(t.line, t.solid), t.solid]],
  [
    'info',
    'line-2 on well (token chip edge; the chip is labelled by its text)',
    (t) => [over(t['line-2'], well(t)), well(t)],
  ],
  [
    'info',
    'bar-muted on track (Single-DEX alternative bars, labelled by their numbers)',
    (t) => [over(t['bar-muted'], t.solid), over(t.track, t.solid)],
  ],
  [
    'info',
    'track on swap card (bars are labelled by their numbers)',
    (t) => [over(t.track, t.solid), t.solid],
  ],
]

const NEED = { text: 4.5, graphic: 3, info: 0 }
let failed = 0
const rows = []
for (const [kind, label, pick] of checks) {
  const cells = []
  for (const name of ['dark', 'light']) {
    const t = Object.fromEntries(
      Object.entries(themes[name])
        .map(([k, v]) => [k, parse(v)])
        .filter(([, v]) => v),
    )
    const [fg, bg] = pick(t).map((c) => (c[3] < 1 ? over(c, t.solid) : c))
    const r = ratio(fg, bg)
    const ok = r >= NEED[kind]
    if (!ok) failed += 1
    cells.push(`${r.toFixed(2)}${NEED[kind] && !ok ? ' FAIL' : ''}`)
  }
  rows.push(`| ${label} | ${kind === 'info' ? '-' : NEED[kind] + ':1'} | ${cells.join(' | ')} |`)
}
console.log('| Pair | Needs | Dark | Light |\n|---|---|---|---|\n' + rows.join('\n'))
process.exit(failed ? 1 : 0)
