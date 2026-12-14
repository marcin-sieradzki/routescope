import { describe, expect, it } from 'vitest'
import oneSol from '../../fixtures/jupiter/build-1-sol-usdc.json'
import recent from '../../fixtures/rpc/get-recent-prioritization-fees.json'
import {
  computeUnitPrice,
  priorityFeeOf,
  priorityLevels,
  readComputeBudget,
  withComputeUnitPrice,
} from './priority-fee.ts'

const budget = oneSol.response.body.computeBudgetInstructions

describe('the compute budget', () => {
  it('reads the limit and price /build chose', () => {
    expect(readComputeBudget(budget)).toEqual({
      unitLimit: 613_568n,
      microLamportsPerCu: 1_000_000n,
    })
  })

  it('replaces the price and keeps the limit (ADR 0015)', () => {
    const replaced = withComputeUnitPrice(budget, 25_000n)
    expect(replaced).toHaveLength(2)
    expect(readComputeBudget(replaced)).toEqual({
      unitLimit: 613_568n,
      microLamportsPerCu: 25_000n,
    })
  })

  it('adds a price when /build set none', () => {
    const added = withComputeUnitPrice(budget.slice(0, 1), 7n)
    expect(readComputeBudget(added)).toEqual({ unitLimit: 613_568n, microLamportsPerCu: 7n })
  })

  it('charges the limit times the price, rounded up to a lamport', () => {
    expect(priorityFeeOf(613_568n, 25_000n)).toBe(15_340n)
    expect(priorityFeeOf(613_568n, 0n)).toBe(0n)
  })
})

describe('Priority fee levels', () => {
  const fees = recent.response.body.result.map((f) => ({
    slot: f.slot,
    microLamportsPerCu: f.prioritizationFee,
  }))

  it('are the 25th, 50th and 75th percentiles of recent fees', () => {
    const levels = priorityLevels(fees)!
    const sorted = fees.map((f) => f.microLamportsPerCu).sort((a, b) => a - b)
    const at = (p: number) => BigInt(sorted[Math.ceil((p / 100) * sorted.length) - 1]!)
    expect(levels).toEqual({ low: at(25), medium: at(50), high: at(75) })
    expect(levels.low <= levels.medium && levels.medium <= levels.high).toBe(true)
  })

  it('are unknown without recent fees', () => {
    expect(priorityLevels([])).toBeNull()
  })

  it('set a price for a level, and keep Jupiter’s for Jupiter’s or before levels load', () => {
    const levels = { low: 1000n, medium: 20_000n, high: 150_000n }
    expect(computeUnitPrice('medium', levels)).toBe(20_000n)
    expect(computeUnitPrice('jupiter', levels)).toBeNull()
    expect(computeUnitPrice('high', null)).toBeNull()
  })
})
