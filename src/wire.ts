// The entry point's wiring (ADR 0005): real adapters into the Flow. The only module besides
// main.tsx that may import every layer.
import { createBudget } from './adapters/jupiter/budget.ts'
import { createJupiter } from './adapters/jupiter/jupiter.ts'
import type { Clock } from './clock.ts'
import { createQuoteLoop, type QuoteLoop } from './flow/quote-loop.ts'

export function wire({ fetch, clock }: { fetch: typeof globalThis.fetch; clock: Clock }): {
  quotes: QuoteLoop
} {
  const jupiter = createJupiter({ budget: createBudget({ fetch, clock }) })
  return { quotes: createQuoteLoop({ source: jupiter, clock }) }
}
