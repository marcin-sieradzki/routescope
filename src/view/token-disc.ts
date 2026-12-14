// The crypto look's token discs: two gradient stops and the ink drawn on them.
const DISCS: Record<string, [string, string, string]> = {
  SOL: ['#7463F7', '#2F36B8', '#FFFFFF'],
  USDC: ['#1F74DB', '#123FA6', '#FFFFFF'],
  USDT: ['#5BE3A8', '#14A070', '#03241A'],
  JUP: ['#4FE8C0', '#12A88F', '#04241D'],
  BONK: ['#FFC069', '#F0841F', '#3A1A00'],
  JTO: ['#F5DC6A', '#D1A21F', '#2A1F00'],
  mSOL: ['#FF9BD2', '#E65AA8', '#3A0A26'],
  WIF: ['#E3D0AE', '#A8895A', '#2B1E08'],
}

export function discOf(symbol: string): { from: string; to: string; ink: string } {
  const [from, to, ink] = DISCS[symbol] ?? DISCS.SOL!
  return { from, to, ink }
}
