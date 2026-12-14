// The Priority fee: read from a Quote's compute-budget instructions, replaced with the Settings
// level (ADR 0015), and the Low, Medium and High levels from recent prioritization fees. Pure.
import type { Instruction } from '../adapters/jupiter/jupiter.ts'
import type { PrioritizationFee } from '../adapters/rpc/rpc.ts'

export type { Instruction } from '../adapters/jupiter/jupiter.ts'
export type { PrioritizationFee } from '../adapters/rpc/rpc.ts'

import { COMPUTE_BUDGET_PROGRAM } from '../adapters/solana/constants.ts'

export { COMPUTE_BUDGET_PROGRAM, JUPITER_PROGRAM } from '../adapters/solana/constants.ts'
const SET_LIMIT = 2
const SET_PRICE = 3
/** What Solana allows a transaction that sets no limit, per instruction, capped at 1.4M. */
const DEFAULT_UNITS_PER_INSTRUCTION = 200_000n
const MAX_UNITS = 1_400_000n

export interface ComputeBudget {
  unitLimit: bigint | null
  /** The compute unit price, in micro-lamports per compute unit. */
  microLamportsPerCu: bigint | null
}

const bytesOf = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0))

function littleEndian(bytes: Uint8Array): bigint {
  let n = 0n
  for (let i = bytes.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(bytes[i]!)
  return n
}

export function readComputeBudget(instructions: readonly Instruction[]): ComputeBudget {
  const budget: ComputeBudget = { unitLimit: null, microLamportsPerCu: null }
  for (const ix of instructions) {
    if (ix.programId !== COMPUTE_BUDGET_PROGRAM) continue
    const data = bytesOf(ix.data)
    if (data[0] === SET_LIMIT && data.length >= 5)
      budget.unitLimit = littleEndian(data.subarray(1, 5))
    if (data[0] === SET_PRICE && data.length >= 9)
      budget.microLamportsPerCu = littleEndian(data.subarray(1, 9))
  }
  return budget
}

/** The compute units a transaction is charged for: its limit, or Solana's default. */
export function unitLimitOf(budget: ComputeBudget, instructionCount: number): bigint {
  if (budget.unitLimit !== null) return budget.unitLimit
  const units = DEFAULT_UNITS_PER_INSTRUCTION * BigInt(instructionCount)
  return units < MAX_UNITS ? units : MAX_UNITS
}

/** Lamports: the limit times the price, rounded up as Solana does. */
export const priorityFeeOf = (unitLimit: bigint, microLamportsPerCu: bigint): bigint =>
  (unitLimit * microLamportsPerCu + 999_999n) / 1_000_000n

function setPrice(microLamportsPerCu: bigint): Instruction {
  const data = new Uint8Array(9)
  data[0] = SET_PRICE
  let n = microLamportsPerCu
  for (let i = 1; i < 9; i++) {
    data[i] = Number(n & 0xffn)
    n >>= 8n
  }
  return {
    programId: COMPUTE_BUDGET_PROGRAM,
    accounts: [],
    data: btoa(String.fromCharCode(...data)),
  }
}

/**
 * The compute-budget instructions with the compute unit price set to `microLamportsPerCu`: the
 * limit `/build` chose stays, and its price is replaced, or added after the limit (ADR 0015).
 */
export function withComputeUnitPrice(
  instructions: readonly Instruction[],
  microLamportsPerCu: bigint,
): Instruction[] {
  const price = setPrice(microLamportsPerCu)
  let replaced = false
  const out = instructions.map((ix) => {
    if (ix.programId !== COMPUTE_BUDGET_PROGRAM || bytesOf(ix.data)[0] !== SET_PRICE) return ix
    replaced = true
    return price
  })
  return replaced ? out : [...out, price]
}

/** The Settings choice: one of the levels from recent fees, or the price `/build` chose. */
export type PriorityLevel = 'jupiter' | 'low' | 'medium' | 'high'

/** Micro-lamports per compute unit for each level. */
export interface PriorityLevels {
  low: bigint
  medium: bigint
  high: bigint
}

/** The nearest-rank percentile of sorted values. */
function percentile(sorted: readonly number[], p: number): number {
  const rank = Math.ceil((p / 100) * sorted.length)
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))]!
}

/**
 * Low, Medium and High as the 25th, 50th and 75th percentiles of the recent slots' fees, the
 * slots that paid nothing included; null when there are none.
 */
export function priorityLevels(fees: readonly PrioritizationFee[]): PriorityLevels | null {
  if (fees.length === 0) return null
  const sorted = fees.map((f) => f.microLamportsPerCu).sort((a, b) => a - b)
  return {
    low: BigInt(percentile(sorted, 25)),
    medium: BigInt(percentile(sorted, 50)),
    high: BigInt(percentile(sorted, 75)),
  }
}

/** The compute unit price a level sets; null keeps the one `/build` chose. */
export function computeUnitPrice(
  level: PriorityLevel,
  levels: PriorityLevels | null,
): bigint | null {
  if (level === 'jupiter' || !levels) return null
  return levels[level]
}
