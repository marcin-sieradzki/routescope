// The Jupiter budget's priorities (ADR 0007), apart from the budget so the Swap model can name
// them without pulling the budget in.

/**
 * Every Jupiter call goes through one budget. A lower number goes first: Review build, then best
 * Quote, token search, Single-DEX alternatives, prices.
 */
export const Priority = {
  review: 0,
  bestQuote: 1,
  tokenSearch: 2,
  alternatives: 3,
  prices: 4,
} as const
export type Priority = (typeof Priority)[keyof typeof Priority]
