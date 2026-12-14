// A connected wallet's balances, read by the swap card: pure, no I/O (ADR 0005). Amounts are
// bigint base units (ADR 0006); the USD total is a float, for display only.
import { NETWORK_FEE, type Prices } from './swap.ts'
import { SOL, USDC, USDT, type Token } from './tokens.ts'

import type { WalletBalances as Holdings } from '../adapters/rpc/rpc.ts'

export type { RpcAnswer, TokenBalance, WalletBalances as Holdings } from '../adapters/rpc/rpc.ts'
export type {
  ConnectAnswer,
  ConnectedAccount,
  WalletEntry,
} from '../adapters/wallet/wallet-standard.ts'

/** Lamports a 165-byte token account holds to be rent-exempt. */
export const TOKEN_ACCOUNT_RENT = 2_039_280n
/**
 * Lamports a Token-2022 account holds to be rent-exempt. Its size depends on the mint's
 * extensions, so this reserves for 512 bytes, more than any common set needs:
 * (128 + 512) bytes × 6,960 lamports.
 */
export const TOKEN_2022_ACCOUNT_RENT = 4_454_400n

const accountRent = (token: Token) =>
  token.token2022 ? TOKEN_2022_ACCOUNT_RENT : TOKEN_ACCOUNT_RENT

const DOLLARS = new Set([USDC.mint, USDT.mint])

/** SOL in lamports; a token as the sum of the wallet's accounts for its mint. */
export function balanceOf(holdings: Holdings, token: Token): bigint {
  if (token.mint === SOL.mint) return holdings.lamports
  let sum = 0n
  for (const account of holdings.tokens) if (account.mint === token.mint) sum += account.amount
  return sum
}

const hasAccount = (holdings: Holdings, mint: string) =>
  mint === SOL.mint || holdings.tokens.some((account) => account.mint === mint)

export const overBalance = (holdings: Holdings, pay: Token, amount: bigint | null): boolean =>
  amount !== null && amount > balanceOf(holdings, pay)

export interface Sizing {
  holdings: Holdings
  pay: Token
  receive: Token
  /** Lamports, from the current Quote's compute budget. */
  priorityFee: bigint
}

/**
 * The SOL a Swap needs besides its Pay amount: the Network fee, the Priority fee, Rent for the
 * wrapped SOL account Jupiter opens and closes when SOL is on either side, and Rent for a
 * Receive token account the wallet doesn't have yet, by its token program.
 */
function solNeeded({ holdings, pay, receive, priorityFee }: Sizing): bigint {
  let rent = 0n
  if (pay.mint === SOL.mint || receive.mint === SOL.mint) rent += TOKEN_ACCOUNT_RENT
  if (!hasAccount(holdings, receive.mint)) rent += accountRent(receive)
  return NETWORK_FEE + priorityFee + rent
}

/** The most the wallet can pay: a token's whole balance, or SOL less what the Swap needs. */
export function maxPay(sizing: Sizing): bigint {
  const balance = balanceOf(sizing.holdings, sizing.pay)
  if (sizing.pay.mint !== SOL.mint) return balance
  const left = balance - solNeeded(sizing)
  return left > 0n ? left : 0n
}

export function halfPay(sizing: Sizing): bigint {
  const half = balanceOf(sizing.holdings, sizing.pay) / 2n
  const max = maxPay(sizing)
  return half < max ? half : max
}

const whole = (amount: bigint, decimals: number) => Number(amount) / 10 ** decimals

/**
 * The wallet's USD total: SOL and each token at its price, dollars at one. `usd` is null until
 * SOL has a price; `unpriced` counts held tokens left out for want of one.
 */
export function walletWorth(
  holdings: Holdings,
  prices: Prices,
): { usd: number | null; unpriced: number } {
  const solPrice = prices[SOL.mint]
  let usd = solPrice === undefined ? 0 : whole(holdings.lamports, SOL.decimals) * solPrice
  let unpriced = 0
  for (const account of holdings.tokens) {
    if (account.amount === 0n) continue
    const price = DOLLARS.has(account.mint) ? 1 : prices[account.mint]
    if (price === undefined) unpriced += 1
    else usd += whole(account.amount, account.decimals) * price
  }
  return { usd: solPrice === undefined ? null : usd, unpriced }
}

/** The mints the wallet total needs from Price v3: SOL and held Listed tokens, not dollars. */
export function heldPriceMints(holdings: Holdings, listed: readonly Token[]): string[] {
  const held = new Set(holdings.tokens.filter((a) => a.amount > 0n).map((a) => a.mint))
  return listed
    .filter((t) => !DOLLARS.has(t.mint) && (t.mint === SOL.mint || held.has(t.mint)))
    .map((t) => t.mint)
}
