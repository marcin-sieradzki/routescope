/**
 * A base-unit amount as text: four decimals under 1,000 and two from there, as the crypto look
 * shows them, rounded half up, with grouped thousands. Display only (ADR 0006).
 */
export function formatUnits(amount: bigint, decimals: number): string {
  const one = 10n ** BigInt(decimals)
  const shown = amount >= 1000n * one ? 2 : 4
  const places = Math.min(shown, decimals)
  const step = 10n ** BigInt(decimals - places)
  const rounded = (amount + step / 2n) / step
  const scale = 10n ** BigInt(places)
  const whole = (rounded / scale).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  if (places === 0) return whole
  // Rounding can carry past 1,000, where two decimals are shown.
  const fraction = (rounded % scale).toString().padStart(places, '0')
  return rounded / scale >= 1000n && places > 2
    ? `${whole}.${fraction.slice(0, 2)}`
    : `${whole}.${fraction}`
}
