// SPL Token and Token-2022 accounts and mints, decoded by hand from their raw bytes (ADR 0010):
// no `@solana/spl-token`, so the Swap model stays pure and out of the first load.
import type { AccountState } from '../adapters/rpc/rpc.ts'
import { base58 } from './base58.ts'

export type { AccountState } from '../adapters/rpc/rpc.ts'

export const SYSTEM_PROGRAM = '11111111111111111111111111111111'
export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'

/** Both programs share the first 165 bytes; Token-2022 adds an account type byte and TLV after. */
const ACCOUNT_SIZE = 165
const ACCOUNT_TYPE_MINT = 1
const ACCOUNT_TYPE_ACCOUNT = 2
const TRANSFER_FEE_CONFIG = 1

export interface TokenAccount {
  program: 'token' | 'token-2022'
  mint: string
  /** The wallet that owns the tokens. */
  owner: string
  amount: bigint
  /** Who may spend `delegatedAmount` of it without the owner, if anyone. */
  delegate: string | null
  delegatedAmount: bigint
  /** Who may close it and take its Rent, besides the owner. */
  closeAuthority: string | null
}

function u64(data: Uint8Array, at: number): bigint {
  let n = 0n
  for (let i = at + 7; i >= at; i--) n = (n << 8n) | BigInt(data[i]!)
  return n
}

const u16 = (data: Uint8Array, at: number) => data[at]! | (data[at + 1]! << 8)
const u32 = (data: Uint8Array, at: number) => u16(data, at) + u16(data, at + 2) * 0x10000

const key = (data: Uint8Array, at: number) => base58(data.subarray(at, at + 32))

/** A `COption<Pubkey>`: a u32 tag, then the key. */
const optionalKey = (data: Uint8Array, at: number) =>
  u32(data, at) === 1 ? key(data, at + 4) : null

function programOf(state: AccountState): TokenAccount['program'] | null {
  if (state.owner === TOKEN_PROGRAM) return 'token'
  if (state.owner === TOKEN_2022_PROGRAM) return 'token-2022'
  return null
}

/** An initialized token account of either program, or null for anything else. */
export function decodeTokenAccount(state: AccountState | null): TokenAccount | null {
  if (!state) return null
  const program = programOf(state)
  const { data } = state
  if (!program || data.length < ACCOUNT_SIZE) return null
  if (data.length > ACCOUNT_SIZE && data[ACCOUNT_SIZE] !== ACCOUNT_TYPE_ACCOUNT) return null
  if (program === 'token' && data.length !== ACCOUNT_SIZE) return null
  // 0 is uninitialized; 1 initialized, 2 frozen.
  if (data[108] === 0) return null
  return {
    program,
    mint: key(data, 0),
    owner: key(data, 32),
    amount: u64(data, 64),
    delegate: optionalKey(data, 72),
    delegatedAmount: u64(data, 121),
    closeAuthority: optionalKey(data, 129),
  }
}

export interface TransferFee {
  /** The fee before and from its newer epoch, in basis points of each transfer. */
  olderBps: number
  newerBps: number
}

/**
 * A Token-2022 mint's TransferFeeConfig extension (TLV type 1), or null when the mint has none.
 * A classic Token mint never has one.
 */
export function transferFeeOf(mint: AccountState | null): TransferFee | null {
  if (!mint || mint.owner !== TOKEN_2022_PROGRAM) return null
  const { data } = mint
  if (data.length <= ACCOUNT_SIZE || data[ACCOUNT_SIZE] !== ACCOUNT_TYPE_MINT) return null
  let at = ACCOUNT_SIZE + 1
  while (at + 4 <= data.length) {
    const type = u16(data, at)
    const length = u16(data, at + 2)
    const value = at + 4
    if (type === 0) return null
    if (type === TRANSFER_FEE_CONFIG && value + 108 <= data.length)
      return { olderBps: u16(data, value + 88), newerBps: u16(data, value + 106) }
    at = value + length
  }
  return null
}

/** A mint Routescope refuses to Review: its transfer fee would make Minimum received wrong. */
export const chargesTransferFee = (mint: AccountState | null): boolean => {
  const fee = transferFeeOf(mint)
  return fee !== null && (fee.olderBps > 0 || fee.newerBps > 0)
}
