// The Review's reading of a Simulation (ADR 0010): Balance changes and Authority changes from the
// account states before and after, the SOL line itemised into Network fee, Priority fee and
// Rent, whether "Nothing else leaves your wallet" holds, and failures in plain words. Pure.
import {
  decodeTokenAccount,
  SYSTEM_PROGRAM,
  type AccountState,
  type TokenAccount,
} from './accounts.ts'
import { JUPITER_PROGRAM } from '../adapters/solana/constants.ts'
import { SOL } from './tokens.ts'

export { SOL_MINT } from '../adapters/solana/constants.ts'

export interface SolChange {
  before: bigint
  after: bigint
  /** `after - before`: what the wallet's SOL balance moves by. */
  change: bigint
  networkFee: bigint
  priorityFee: bigint
  /** Rent locked in token accounts the Swap opens, less Rent returned from ones it closes. */
  rent: bigint
  /** What is left once fees and Rent are taken out: the SOL paid or received by the Swap. */
  swap: bigint
}

export interface TokenChange {
  /** The token account's address. */
  address: string
  mint: string
  program: TokenAccount['program']
  before: bigint
  after: bigint
  change: bigint
  /** The Swap opens this account. */
  opened: boolean
}

export type AuthorityChange =
  | { kind: 'owner'; address: string; mint: string; from: string; to: string }
  | {
      kind: 'delegate'
      address: string
      mint: string
      from: string | null
      to: string | null
      /** How much the new delegate may spend. */
      amount: bigint
    }
  | {
      kind: 'close-authority'
      address: string
      mint: string
      from: string | null
      to: string | null
    }
  /** The wallet account itself handed to another program. */
  | { kind: 'program'; address: string; from: string; to: string }

export interface BalanceChanges {
  sol: SolChange
  /** The wallet's token accounts whose amount the Swap changes, in the order asked. */
  tokens: TokenChange[]
  authority: AuthorityChange[]
}

export interface Simulated {
  wallet: string
  /** The accounts asked, the same order as `before` and `after`. */
  addresses: readonly string[]
  before: readonly (AccountState | null)[]
  after: readonly (AccountState | null)[]
  networkFee: bigint
  priorityFee: bigint
}

/**
 * Balance changes and Authority changes for the wallet and each token account it owns before or
 * after the Swap.
 */
export function balanceChanges({
  wallet,
  addresses,
  before,
  after,
  networkFee,
  priorityFee,
}: Simulated): BalanceChanges {
  const tokens: TokenChange[] = []
  const authority: AuthorityChange[] = []
  let rent = 0n
  let solBefore = 0n
  let solAfter = 0n
  addresses.forEach((address, i) => {
    const was = before[i] ?? null
    const is = after[i] ?? null
    if (address === wallet) {
      solBefore = was?.lamports ?? 0n
      solAfter = is?.lamports ?? 0n
      const from = was?.owner ?? SYSTEM_PROGRAM
      const to = is?.owner ?? SYSTEM_PROGRAM
      if (from !== to) authority.push({ kind: 'program', address, from, to })
      return
    }
    const old = decodeTokenAccount(was)
    const now = decodeTokenAccount(is)
    if (old?.owner !== wallet && now?.owner !== wallet) return
    if (!old && now) rent += is!.lamports
    if (old && !now) rent -= was!.lamports
    const mint = (now ?? old)!.mint
    const amountBefore = old?.amount ?? 0n
    const amountAfter = now?.owner === wallet ? now.amount : 0n
    if (amountBefore !== amountAfter)
      tokens.push({
        address,
        mint,
        program: (now ?? old)!.program,
        before: amountBefore,
        after: amountAfter,
        change: amountAfter - amountBefore,
        opened: !old,
      })
    if (old && now) authority.push(...authorityChanges(address, old, now))
  })
  const change = solAfter - solBefore
  return {
    sol: {
      before: solBefore,
      after: solAfter,
      change,
      networkFee,
      priorityFee,
      rent,
      swap: change + networkFee + priorityFee + rent,
    },
    tokens,
    authority,
  }
}

function authorityChanges(address: string, old: TokenAccount, now: TokenAccount) {
  const changes: AuthorityChange[] = []
  const { mint } = now
  if (old.owner !== now.owner)
    changes.push({ kind: 'owner', address, mint, from: old.owner, to: now.owner })
  if (old.delegate !== now.delegate || (now.delegate && old.delegatedAmount < now.delegatedAmount))
    changes.push({
      kind: 'delegate',
      address,
      mint,
      from: old.delegate,
      to: now.delegate,
      amount: now.delegate ? now.delegatedAmount : 0n,
    })
  if (old.closeAuthority !== now.closeAuthority)
    changes.push({
      kind: 'close-authority',
      address,
      mint,
      from: old.closeAuthority,
      to: now.closeAuthority,
    })
  return changes
}

/**
 * "Nothing else leaves your wallet": no Authority change, no Balance change below zero but the
 * Pay token's and the fees, and no more of the Pay token leaving than `payAmount`, the Quote's
 * `inAmount`. Wrapped SOL counts as SOL.
 */
export function nothingElseLeaves(
  changes: BalanceChanges,
  payMint: string,
  payAmount: bigint,
): boolean {
  if (changes.authority.length > 0) return false
  if (payMint !== SOL.mint && changes.sol.swap < 0n) return false
  if (!changes.tokens.every((t) => t.change >= 0n || t.mint === payMint)) return false
  let paid = payMint === SOL.mint ? -changes.sol.swap : 0n
  for (const t of changes.tokens) if (t.mint === payMint) paid -= t.change
  return paid <= payAmount
}

/** Why a Simulation failed, in the words the Review uses. */
export type SimulationFailure =
  | { kind: 'minimum-not-met' }
  | { kind: 'not-enough-sol' }
  | { kind: 'not-enough-token' }
  | { kind: 'expired-blockhash' }
  | { kind: 'other'; error: string }

/** Jupiter's SlippageToleranceExceeded. */
const SLIPPAGE_EXCEEDED = 6001
/** The Token programs' InsufficientFunds. */
const TOKEN_INSUFFICIENT_FUNDS = 1

const asRecord = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** The program that failed first: the one that raised the error, before its callers. */
function firstFailed(logs: readonly string[]): string | null {
  for (const line of logs) {
    const failed = /^Program (\S+) failed: /.exec(line)
    if (failed) return failed[1]!
  }
  return null
}

/** Solana's transaction error and the program log, in plain words. */
export function explainFailure(err: unknown, logs: readonly string[]): SimulationFailure {
  const text = logs.join('\n')
  if (err === 'BlockhashNotFound') return { kind: 'expired-blockhash' }
  if (err === 'InsufficientFundsForFee' || asRecord(err)?.InsufficientFundsForRent !== undefined)
    return { kind: 'not-enough-sol' }
  if (/insufficient lamports/i.test(text)) return { kind: 'not-enough-sol' }
  const instruction = asRecord(err)?.InstructionError
  if (Array.isArray(instruction)) {
    const custom = asRecord(instruction[1])?.Custom
    if (custom === SLIPPAGE_EXCEEDED && firstFailed(logs) === JUPITER_PROGRAM)
      return { kind: 'minimum-not-met' }
    if (custom === TOKEN_INSUFFICIENT_FUNDS && /Error: insufficient funds/i.test(text))
      return { kind: 'not-enough-token' }
  }
  return { kind: 'other', error: typeof err === 'string' ? err : JSON.stringify(err) }
}
