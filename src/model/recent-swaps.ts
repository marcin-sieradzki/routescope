// Recent swaps as they are kept in the browser: per wallet, newest first, at most 10, in a
// versioned shape. Anything that doesn't read as the current shape is discarded, never trusted.
// Pure, no I/O (ADR 0005); the Flow does the reading and writing.

/** `sending`: sent by the wallet, not yet seen in a confirmed block. `failed`: it landed with an error. */
export type RecentSwapStatus = 'sending' | 'confirmed' | 'failed' | 'expired'

export interface RecentSwapSide {
  mint: string
  symbol: string
  decimals: number
  /** In base units (ADR 0006); the Receive side is the quoted amount. */
  amount: bigint
}

export interface RecentSwap {
  /** Base58. */
  signature: string
  pay: RecentSwapSide
  receive: RecentSwapSide
  status: RecentSwapStatus
  /** When the wallet sent it, ms since the epoch. */
  sentAt: number
  /** The Built transaction's blockhash stops being valid past this block height (ADR 0003). */
  lastValidBlockHeight: number
  /** The slot it landed in, once confirmed or failed. */
  slot: number | null
}

export const RECENT_SWAPS_KEPT = 10
const VERSION = 1

/** The localStorage key for one wallet's Recent swaps. */
export const recentSwapsKey = (wallet: string): string => `routescope:recent-swaps:${wallet}`

/** A newly sent Swap goes first; the list keeps the last 10. */
export function keepRecent(swaps: readonly RecentSwap[], swap: RecentSwap): RecentSwap[] {
  return [swap, ...swaps.filter((s) => s.signature !== swap.signature)].slice(0, RECENT_SWAPS_KEPT)
}

export function settleRecent(
  swaps: readonly RecentSwap[],
  signature: string,
  settled: Pick<RecentSwap, 'status' | 'slot'>,
): RecentSwap[] {
  return swaps.map((s) => (s.signature === signature ? { ...s, ...settled } : s))
}

const side = (s: RecentSwapSide) => ({ ...s, amount: s.amount.toString() })

export function writeRecentSwaps(swaps: readonly RecentSwap[]): string {
  return JSON.stringify({
    version: VERSION,
    swaps: swaps.map((s) => ({ ...s, pay: side(s.pay), receive: side(s.receive) })),
  })
}

class BadShape extends Error {}

/**
 * The kept Recent swaps, or null when the entry is corrupted or from an older shape and must be
 * discarded. A missing entry is an empty list.
 */
export function readRecentSwaps(text: string | null): RecentSwap[] | null {
  if (text === null) return []
  try {
    const stored = record(JSON.parse(text))
    if (stored.version !== VERSION || !Array.isArray(stored.swaps)) return null
    return stored.swaps.slice(0, RECENT_SWAPS_KEPT).map(recentSwap)
  } catch (error) {
    if (error instanceof BadShape || error instanceof SyntaxError) return null
    throw error
  }
}

const STATUSES: readonly RecentSwapStatus[] = ['sending', 'confirmed', 'failed', 'expired']

function recentSwap(value: unknown): RecentSwap {
  const fields = record(value)
  const status = STATUSES.find((s) => s === fields.status)
  if (!status) throw new BadShape()
  return {
    signature: text(fields.signature),
    pay: readSide(fields.pay),
    receive: readSide(fields.receive),
    status,
    sentAt: count(fields.sentAt),
    lastValidBlockHeight: count(fields.lastValidBlockHeight),
    slot: fields.slot === null ? null : count(fields.slot),
  }
}

function readSide(value: unknown): RecentSwapSide {
  const fields = record(value)
  const amount = text(fields.amount)
  if (!/^\d+$/.test(amount)) throw new BadShape()
  return {
    mint: text(fields.mint),
    symbol: text(fields.symbol),
    decimals: count(fields.decimals),
    amount: BigInt(amount),
  }
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new BadShape()
  return value as Record<string, unknown>
}

function text(value: unknown): string {
  if (typeof value !== 'string' || value === '') throw new BadShape()
  return value
}

function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new BadShape()
  return value
}
