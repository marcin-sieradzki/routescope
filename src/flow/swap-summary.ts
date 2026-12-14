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
  /** Lamports, from the Quote's compute budget. */
  priorityFee: bigint
}

export function summarize({ quote, pay, receive, prices }: QuoteState): SwapSummary | null {
  if (!quote) return null
  return {
    receiveAmount: quote.outAmount,
    minimumReceived: minimumReceived(quote),
    priceImpact: priceImpact(quote),
    usd: usdValues(quote, pay, receive, prices),
    rate: rate(quote, pay, receive),
    ...fees(quote),
  }
}
