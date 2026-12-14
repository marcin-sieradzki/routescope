import { describe, expect, it } from 'vitest'
import { formatUnits } from './format.ts'

describe('formatUnits: base units to text, only for display (ADR 0006)', () => {
  it('shows a USDC amount under 1,000 with four decimals, rounded', () => {
    expect(formatUnits(57_991_873n, 6)).toBe('57.9919')
  })

  it('shows 1,000 and more with two decimals and grouped thousands', () => {
    expect(formatUnits(289_928_027_683n, 6)).toBe('289,928.03')
  })

  it('keeps every unit of a 5,000 SOL amount', () => {
    expect(formatUnits(5_000_000_000_000n, 9)).toBe('5,000.00')
    expect(formatUnits(1_000_000_000n, 9)).toBe('1.0000')
  })

  it('rounds up into the next whole unit', () => {
    expect(formatUnits(999_999_999n, 6)).toBe('1,000.00')
    expect(formatUnits(1_999_995n, 6)).toBe('2.0000')
  })

  it('shows a token without decimals as a whole number', () => {
    expect(formatUnits(50_000_000n, 0)).toBe('50,000,000')
  })
})
