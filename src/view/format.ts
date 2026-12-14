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

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

/** A USD value, display only (ADR 0006). */
export const formatUsd = (value: number): string => usd.format(value)

/** One token in the other: two decimals from 1, six under it. */
export const formatRate = (value: number): string =>
  value >= 1
    ? value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : value.toFixed(6)

export function formatPercent(percent: number): string {
  if (percent === 0) return '0%'
  if (percent < 0.01) return '<0.01%'
  return `${percent.toFixed(2)}%`
}

/** Lamports as SOL, rounded up to six decimals so a fee never reads as less than it is. */
export function formatSol(lamports: bigint): string {
  const micro = (lamports + 999n) / 1000n
  return `${micro / 1_000_000n}.${(micro % 1_000_000n).toString().padStart(6, '0')} SOL`
}

const day = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

/** A Recorded quote's label: the date of its Capture, or "hand-made sample" before real ones. */
export function recordedLabel(capturedAt: string): string {
  const at = new Date(capturedAt)
  return Number.isNaN(at.getTime())
    ? 'Recorded quote, hand-made sample'
    : `Recorded quote from ${day.format(at)}`
}
