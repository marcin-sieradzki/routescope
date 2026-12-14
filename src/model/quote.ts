// The Swap model's view of a Quote. The Jupiter adapter parses it into plain values; the Flow
// reads these names from here, never from the adapter (ADR 0005).
export type {
  PriceAnswer,
  Quote,
  QuoteAnswer,
  QuoteRequest,
  RoutePlanStep,
} from '../adapters/jupiter/jupiter.ts'
export { Priority } from '../adapters/jupiter/priority.ts'

/**
 * The Quote taker without a wallet (ADR 0002): a valid address with no known key, which never
 * signs. `/build` needs a taker; the Route and amounts don't depend on it.
 */
export const PLACEHOLDER_TAKER = '2UviS61zvbaMAAGRbU23HrDiGwS64Hj59D95KaPn7GR1'

/** One unit of a token, in base units: 1 SOL is 10^9 lamports. */
export const oneOf = (decimals: number): bigint => 10n ** BigInt(decimals)
