// The connected wallet's numbers for the View, through the Swap model, so the View never
// imports the model (ADR 0005).
import { fees } from '../model/swap.ts'
import { LISTED, SOL, USDC, USDT, type Token } from '../model/tokens.ts'
import {
  balanceOf,
  halfPay,
  heldPriceMints,
  maxPay,
  overBalance,
  walletWorth,
  type Holdings,
} from '../model/wallet.ts'
import type { QuoteState } from './quote-loop.ts'
import type { WalletState } from './wallet.ts'

/** The Priority fee Max leaves before a Quote gives one: 0.001 SOL, above a busy day's median. */
const PRIORITY_FEE_BEFORE_QUOTE = 1_000_000n

export interface PaySizing {
  payBalance: bigint
  receiveBalance: bigint
  half: bigint
  max: bigint
  /** The typed Pay amount is more than the wallet holds: "More than your balance". */
  over: boolean
}

/** The swap card's balances, Half and Max; null with no balances to read. */
export function paySizing(
  wallet: WalletState,
  quotes: QuoteState,
  microLamportsPerCu: bigint | null = null,
): PaySizing | null {
  const holdings = wallet.balances.holdings
  if (!holdings) return null
  const { pay, receive, quote, payAmount } = quotes
  const sizing = {
    holdings,
    pay,
    receive,
    priorityFee: quote ? fees(quote, microLamportsPerCu).priorityFee : PRIORITY_FEE_BEFORE_QUOTE,
  }
  return {
    payBalance: balanceOf(holdings, pay),
    receiveBalance: balanceOf(holdings, receive),
    half: halfPay(sizing),
    max: maxPay(sizing),
    over: overBalance(holdings, pay, payAmount),
  }
}

export interface Holding {
  /** A Listed token as listed; another token named by its shortened mint. */
  token: Token
  amount: bigint
  /** Null without a price. */
  usd: number | null
}

export interface WalletSummary {
  /** USD, display only; null until SOL has a price. */
  usd: number | null
  /** Held tokens with no price, left out of `usd`. */
  unpriced: number
  lamports: bigint
  /** Token accounts holding something. */
  tokenCount: number
  /** SOL, then the held tokens, the biggest USD value first and the unpriced last. */
  holdings: Holding[]
}

const DOLLARS = new Set([USDC.mint, USDT.mint])
const byMint = new Map(LISTED.map((t) => [t.mint, t]))

function holdingsOf(holdings: Holdings, prices: QuoteState['prices']): Holding[] {
  const usd = (mint: string, amount: bigint, decimals: number) => {
    const price = DOLLARS.has(mint) ? 1 : prices[mint]
    return price === undefined ? null : (Number(amount) / 10 ** decimals) * price
  }
  const amounts = new Map<string, { amount: bigint; decimals: number }>()
  for (const t of holdings.tokens) {
    if (t.amount === 0n) continue
    const seen = amounts.get(t.mint)
    amounts.set(t.mint, { amount: (seen?.amount ?? 0n) + t.amount, decimals: t.decimals })
  }
  const tokens = [...amounts].map(([mint, { amount, decimals }]) => ({
    token: byMint.get(mint) ?? {
      symbol: `${mint.slice(0, 4)}…${mint.slice(-4)}`,
      name: '',
      mint,
      decimals,
    },
    amount,
    usd: usd(mint, amount, decimals),
  }))
  tokens.sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1))
  return [
    {
      token: SOL,
      amount: holdings.lamports,
      usd: usd(SOL.mint, holdings.lamports, SOL.decimals),
    },
    ...tokens,
  ]
}

export function walletSummary(
  holdings: Holdings,
  quotes: Pick<QuoteState, 'prices'>,
): WalletSummary {
  return {
    ...walletWorth(holdings, quotes.prices),
    lamports: holdings.lamports,
    tokenCount: holdings.tokens.filter((t) => t.amount > 0n).length,
    holdings: holdingsOf(holdings, quotes.prices),
  }
}

/** The held Listed tokens the wallet total needs prices for. */
export const priceMintsFor = (holdings: Holdings | null): string[] =>
  holdings ? heldPriceMints(holdings, LISTED) : []

/** A balance by mint, for the token picker's rows; null with no balances. */
export function balanceByMint(holdings: Holdings | null, mint: string): bigint | null {
  if (!holdings) return null
  return balanceOf(holdings, { mint, decimals: 0, symbol: '', name: '' })
}
