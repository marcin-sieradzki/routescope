// The swap card's numbers, from a Quote: pure, no I/O (ADR 0005). Amounts stay bigint base units
// (ADR 0006); USD values and the rate are floats, for display only.
import type { Quote } from './quote.ts'
import { USDC, USDT, type Token } from './tokens.ts'

/** Mints worth one US dollar, so a Swap with one on either side needs no Price v3 call. */
const DOLLARS = new Set([USDC.mint, USDT.mint])

export const needsPrices = (pay: Token, receive: Token): boolean =>
  !DOLLARS.has(pay.mint) && !DOLLARS.has(receive.mint)

/** USD per whole token, by mint, as Price v3 gives it. */
export type Prices = Record<string, number>

export const minimumReceived = (quote: Quote): bigint => quote.otherAmountThreshold

export type ImpactTag = 'low' | 'medium' | 'high'

/** Jupiter's `priceImpactPct` is a fraction (0.0041 is 0.41%). */
export function priceImpact(quote: Quote): { percent: number; tag: ImpactTag } {
  const percent = Math.max(0, quote.priceImpactPct * 100)
  const tag = percent < 1 ? 'low' : percent <= 5 ? 'medium' : 'high'
  return { percent, tag }
}

const whole = (amount: bigint, decimals: number) => Number(amount) / 10 ** decimals

/** An amount of a token in USD, or null without a price. Display only (ADR 0006). */
export function usdOf(amount: bigint, token: Token, prices: Prices): number | null {
  if (DOLLARS.has(token.mint)) return whole(amount, token.decimals)
  const price = prices[token.mint]
  return price === undefined ? null : whole(amount, token.decimals) * price
}

/** Each side's USD value, or null where there is no price. */
export function usdValues(
  quote: Quote,
  pay: Token,
  receive: Token,
  prices: Prices,
): { pay: number | null; receive: number | null } {
  const paid = whole(quote.inAmount, pay.decimals)
  const got = whole(quote.outAmount, receive.decimals)
  if (DOLLARS.has(receive.mint)) return { pay: got, receive: got }
  if (DOLLARS.has(pay.mint)) return { pay: paid, receive: paid }
  const at = (token: Token, amount: number) => {
    const price = prices[token.mint]
    return price === undefined ? null : amount * price
  }
  return { pay: at(pay, paid), receive: at(receive, got) }
}

export function rate(
  quote: Quote,
  pay: Token,
  receive: Token,
): { receivePerPay: number; payPerReceive: number } {
  const paid = whole(quote.inAmount, pay.decimals)
  const got = whole(quote.outAmount, receive.decimals)
  return { receivePerPay: got / paid, payPerReceive: paid / got }
}

const COMPUTE_BUDGET = 'ComputeBudget111111111111111111111111111111'
/** Solana's base fee for the one signature a Swap carries. */
export const NETWORK_FEE = 5000n

function littleEndian(bytes: Uint8Array): bigint {
  let n = 0n
  for (let i = bytes.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(bytes[i]!)
  return n
}

/** Network fee and Priority fee in lamports; the Priority fee is the Quote's compute budget. */
export function fees(quote: Quote): { networkFee: bigint; priorityFee: bigint } {
  let limit = 0n
  let microLamports = 0n
  for (const ix of quote.instructions.computeBudgetInstructions) {
    if (ix.programId !== COMPUTE_BUDGET) continue
    const data = Uint8Array.from(atob(ix.data), (c) => c.charCodeAt(0))
    if (data[0] === 2 && data.length >= 5) limit = littleEndian(data.subarray(1, 5))
    if (data[0] === 3 && data.length >= 9) microLamports = littleEndian(data.subarray(1, 9))
  }
  const priorityFee = (limit * microLamports + 999_999n) / 1_000_000n
  return { networkFee: NETWORK_FEE, priorityFee }
}

/** A typed amount in base units; null when it isn't one. Thousands commas are allowed. */
export function parseAmount(text: string, decimals: number): bigint | null {
  const match = /^(\d*)(?:\.(\d*))?$/.exec(text.trim().replace(/,/g, ''))
  if (!match) return null
  const [, int = '', fraction = ''] = match
  if (int === '' && fraction === '') return null
  if (fraction.length > decimals) return null
  return (
    BigInt(int || '0') * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0')
  )
}

/** Base units as exact plain text, without trailing zeros. */
export function amountText(amount: bigint, decimals: number): string {
  const scale = 10n ** BigInt(decimals)
  const fraction = (amount % scale).toString().padStart(decimals, '0').replace(/0+$/, '')
  return fraction ? `${amount / scale}.${fraction}` : String(amount / scale)
}
