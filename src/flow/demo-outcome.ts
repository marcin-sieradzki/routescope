// The Demo outcome control (ADR 0009): which result the next demo Swap gets. The Demo chain and
// the Demo wallet read it; picking another one checks the open Review again under it.
import { createStore, type StoreApi } from 'zustand/vanilla'
import { DEMO_OUTCOMES, type DemoOutcome } from '../model/chain.ts'

export { DEMO_OUTCOMES, type DemoOutcome } from '../model/chain.ts'

export interface DemoOutcomeState {
  outcome: DemoOutcome
  choose(outcome: DemoOutcome): void
}

export function createDemoOutcome({
  onChange = () => {},
}: {
  /** Runs after the person picks another Demo outcome. */
  onChange?: (outcome: DemoOutcome) => void
} = {}): { store: StoreApi<DemoOutcomeState> } {
  const store = createStore<DemoOutcomeState>((set, get) => ({
    outcome: DEMO_OUTCOMES[0]!,
    choose(outcome) {
      if (outcome === get().outcome) return
      set({ outcome })
      onChange(outcome)
    },
  }))
  return { store }
}
