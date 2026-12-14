// The Route against its Single-DEX alternatives, as the View reads it: the Swap model's Savings
// and shortfalls, passed through so the View never imports the model (ADR 0005).
import { savings, shortfall } from '../model/alternatives.ts'
import { usdOf } from '../model/swap.ts'
import type { QuoteState } from './quote-loop.ts'

export type AlternativeRow = { dex: string } & (
  | { kind: 'loading' | 'no-route' | 'unavailable' }
  /** `percentLess` is display only; negative when the alternative got more than the Route. */
  | { kind: 'quote'; outAmount: bigint; percentLess: number }
)

export interface Comparison {
  /** The Route's Receive amount, in base units. */
  routeOut: bigint
  rows: AlternativeRow[]
  /** In the Receive token's base units, and in USD when there is a price. */
  savings: { amount: bigint; usd: number | null; versus: string } | null
}

/** The Quote on screen against its alternatives, or null while there is no Quote. */
export function compareRoute({
  quote,
  alternatives,
  receive,
  prices,
}: Pick<QuoteState, 'quote' | 'alternatives' | 'receive' | 'prices'>): Comparison | null {
  if (!quote) return null
  const saved = savings(quote, alternatives)
  return {
    routeOut: quote.outAmount,
    rows: alternatives.map((alternative) =>
      alternative.kind === 'quote'
        ? { ...alternative, percentLess: shortfall(quote, alternative.outAmount).percent }
        : alternative,
    ),
    savings: saved && { ...saved, usd: usdOf(saved.amount, receive, prices) },
  }
}
