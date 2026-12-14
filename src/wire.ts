// The entry point's wiring (ADR 0005): real adapters into the Flow. The only module besides
// main.tsx that may import every layer.
import { createBudget } from './adapters/jupiter/budget.ts'
import { createJupiter } from './adapters/jupiter/jupiter.ts'
import { createTokenSearch } from './adapters/jupiter/tokens.ts'
import type { Clock } from './clock.ts'
import { createQuoteLoop, type QuoteLoop } from './flow/quote-loop.ts'
import { createTokenPicker, type TokenPicker } from './flow/token-picker.ts'

export function wire({ fetch, clock }: { fetch: typeof globalThis.fetch; clock: Clock }): {
  quotes: QuoteLoop
  tokens: TokenPicker
} {
  // One budget for every Jupiter call (ADR 0007).
  const budget = createBudget({ fetch, clock })
  const jupiter = createJupiter({ budget })
  return {
    quotes: createQuoteLoop({ source: jupiter, clock }),
    tokens: createTokenPicker({ source: createTokenSearch({ budget }), clock }),
  }
}
