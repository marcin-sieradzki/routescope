// The swap card's numbers from the Quote loop's state, through the Swap model, so the View
// never imports the model (ADR 0005).
import {
  fees,
  minimumReceived,
  priceImpact,
  rate,
  usdValues,
  type ImpactTag,
} from '../model/swap.ts'
import type { QuoteState } from './quote-loop.ts'

export type { ImpactTag } from '../model/swap.ts'

export interface SwapSummary {
  receiveAmount: bigint
  minimumReceived: bigint
  priceImpact: { percent: number; tag: ImpactTag }
  usd: { pay: number | null; receive: number | null }
  rate: { receivePerPay: number; payPerReceive: number }
  /** Lamports. */
  networkFee: bigint
  /** Lamports: the Quote's compute unit limit at the Settings price. */
  priorityFee: bigint
}

/** `microLamportsPerCu` is the Settings Priority fee's price; null keeps Jupiter's (ADR 0015). */
export function summarize(
  { quote, pay, receive, prices }: QuoteState,
  microLamportsPerCu: bigint | null = null,
): SwapSummary | null {
  if (!quote) return null
  return {
    receiveAmount: quote.outAmount,
    minimumReceived: minimumReceived(quote),
    priceImpact: priceImpact(quote),
    usd: usdValues(quote, pay, receive, prices),
    rate: rate(quote, pay, receive),
    ...fees(quote, microLamportsPerCu),
  }
}
