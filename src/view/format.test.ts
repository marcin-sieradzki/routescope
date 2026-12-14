import { describe, expect, it } from 'vitest'
import {
  formatPercent,
  formatRate,
  formatSol,
  formatUnits,
  formatUsd,
  recentWhen,
  recordedLabel,
} from './format.ts'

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

  it('rounds down for a Minimum received, so it never shows more than is guaranteed', () => {
    expect(formatUnits(57_701_913n, 6, 'down')).toBe('57.7019')
    expect(formatUnits(57_701_999n, 6, 'down')).toBe('57.7019')
    expect(formatUnits(999_999_999n, 6, 'down')).toBe('999.9999')
    expect(formatUnits(289_928_027_683n, 6, 'down')).toBe('289,928.02')
  })

  it('shows a token without decimals as a whole number', () => {
    expect(formatUnits(50_000_000n, 0)).toBe('50,000,000')
  })
})

describe('display text for USD, rates, percentages and fees', () => {
  it('shows USD with cents and grouped thousands', () => {
    expect(formatUsd(57.991873)).toBe('$57.99')
    expect(formatUsd(289_928.0277)).toBe('$289,928.03')
  })

  it('shows a rate of 1 or more with two decimals, and a small one with six', () => {
    expect(formatRate(57.98561)).toBe('57.99')
    expect(formatRate(1 / 57.98561)).toBe('0.017246')
  })

  it('shows a Price impact under 0.01% as such', () => {
    expect(formatPercent(0.41)).toBe('0.41%')
    expect(formatPercent(0.00172)).toBe('<0.01%')
    expect(formatPercent(0)).toBe('0%')
  })

  it('shows lamports as SOL with six decimals', () => {
    expect(formatSol(5000n)).toBe('0.000005 SOL')
    expect(formatSol(613_568n)).toBe('0.000614 SOL')
  })
})

describe('recordedLabel: what a Recorded quote says about its Capture', () => {
  it('names the date a Capture was recorded', () => {
    expect(recordedLabel('2026-12-15T09:12:00.000Z')).toBe('Recorded quote from 15 Dec 2026')
  })

  it('says a hand-made sample is one, until real Captures replace it', () => {
    expect(recordedLabel('hand-made')).toBe('Recorded quote, hand-made sample')
  })
})

describe('recentWhen', () => {
  const now = Date.UTC(2026, 11, 14, 15, 0)
  it('shows the time for a Swap sent today, "yesterday", then the date', () => {
    expect(recentWhen(Date.UTC(2026, 11, 14, 13, 42), now, 'UTC')).toBe('13:42')
    expect(recentWhen(Date.UTC(2026, 11, 13, 23, 59), now, 'UTC')).toBe('yesterday')
    expect(recentWhen(Date.UTC(2026, 11, 12, 9, 0), now, 'UTC')).toBe('Dec 12')
  })
  it('counts days in the browser’s time zone', () => {
    // 23:30 UTC on the 13th is already the 14th in Copenhagen.
    expect(recentWhen(Date.UTC(2026, 11, 13, 23, 30), now, 'Europe/Copenhagen')).toBe('00:30')
  })
})
