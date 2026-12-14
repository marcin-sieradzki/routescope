import { createStore, type StoreApi } from 'zustand/vanilla'
import type { Clock } from '../clock.ts'
import type { Chain } from '../model/chain.ts'
import type { Quote } from '../model/quote.ts'
import { fees } from '../model/swap.ts'
import {
  computeUnitPrice,
  priorityFeeOf,
  readComputeBudget,
  priorityLevels,
  type PriorityLevel,
  type PriorityLevels,
} from '../model/priority-fee.ts'

export type { PriorityLevel, PriorityLevels } from '../model/priority-fee.ts'

/** What the Settings Priority fee needs from the chain. */
export type PriorityFeeSource = Pick<Chain, 'priorityFees'>

/**
 * The Settings Priority fee (ADR 0015). `levels` are micro-lamports per compute unit from
 * `getRecentPrioritizationFees`; until they load, every level means Jupiter's price.
 */
export interface PriorityFeeState {
  level: PriorityLevel
  levels: PriorityLevels | null
  status: 'idle' | 'loading' | 'ready' | 'unavailable'
  choose(level: PriorityLevel): void
}

export interface PriorityFeeFlow {
  store: StoreApi<PriorityFeeState>
  /** Reads the levels again if they are older than a minute: when Settings or a Review opens. */
  refresh(): void
}

/** Fees are local to the accounts a transaction writes; every Swap goes through Jupiter's program. */
const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'
const FRESH_MS = 60_000

/** The compute unit price the Settings choice sets; null keeps the one `/build` chose. */
export const chosenPrice = (state: Pick<PriorityFeeState, 'level' | 'levels'>): bigint | null =>
  computeUnitPrice(state.level, state.levels)

export function createPriorityFeeFlow({
  source,
  clock,
}: {
  source: PriorityFeeSource
  clock: Clock
}): PriorityFeeFlow {
  let readAt = -Infinity
  let reading = false

  async function read() {
    reading = true
    readAt = clock.now()
    store.setState({ status: 'loading' })
    const answer = await source.priorityFees([JUPITER_PROGRAM])
    reading = false
    const levels = answer.kind === 'ok' ? priorityLevels(answer.value) : null
    if (levels) store.setState({ levels, status: 'ready' })
    else {
      readAt = -Infinity
      store.setState({ status: 'unavailable' })
    }
  }

  const store = createStore<PriorityFeeState>((set) => ({
    level: 'jupiter',
    levels: null,
    status: 'idle',
    choose(level) {
      set({ level })
    },
  }))

  return {
    store,
    refresh() {
      if (reading || clock.now() - readAt < FRESH_MS) return
      void read()
    },
  }
}

export const PRIORITY_LEVELS: readonly PriorityLevel[] = ['jupiter', 'low', 'medium', 'high']

/** Each level's Priority fee in lamports for this Quote; null for a level not loaded yet. */
export function levelFees(
  levels: PriorityLevels | null,
  quote: Quote | null,
): Record<PriorityLevel, bigint | null> {
  if (!quote) return { jupiter: null, low: null, medium: null, high: null }
  const limit = readComputeBudget(quote.instructions.computeBudgetInstructions).unitLimit
  const at = (price: bigint) => (limit === null ? null : priorityFeeOf(limit, price))
  return {
    jupiter: fees(quote).priorityFee,
    low: levels ? at(levels.low) : null,
    medium: levels ? at(levels.medium) : null,
    high: levels ? at(levels.high) : null,
  }
}
