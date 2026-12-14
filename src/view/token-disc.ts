// The crypto look's token discs, shared by the token marks and the Route diagram: two gradient
// stops and the ink drawn on them, the SOL purple for a token the design doesn't colour.
const DISCS: Record<string, [from: string, to: string, ink: string]> = {
  SOL: ['#7463F7', '#2F36B8', '#FFFFFF'],
  USDC: ['#1F74DB', '#123FA6', '#FFFFFF'],
  USDT: ['#5BE3A8', '#14A070', '#03241A'],
  JUP: ['#4FE8C0', '#12A88F', '#04241D'],
  BONK: ['#FFC069', '#F0841F', '#3A1A00'],
  JTO: ['#F5DC6A', '#D1A21F', '#2A1F00'],
  mSOL: ['#FF9BD2', '#E65AA8', '#3A0A26'],
  WIF: ['#E3D0AE', '#A8895A', '#2B1E08'],
  ETH: ['#8EA2F5', '#4A5BC4', '#FFFFFF'],
  BASE: ['#2B6BF0', '#1640B8', '#FFFFFF'],
}
const GLYPHS: Record<string, string> = { USDC: '$', mSOL: 'm', JTO: 'Jt', ETH: 'Ξ' }

export function discOf(symbol: string): { from: string; to: string; ink: string } {
  const [from, to, ink] = DISCS[symbol] ?? DISCS.SOL!
  return { from, to, ink }
}

/** The letters drawn on a disc: the design's glyph, else the symbol's first letter. */
export const glyphOf = (symbol: string): string =>
  GLYPHS[symbol] ?? symbol.slice(0, 1).toUpperCase()
