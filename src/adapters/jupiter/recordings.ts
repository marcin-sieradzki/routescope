// The Captures the demo's Recorded quotes come from: every saved `/build` answer in fixtures/,
// each in its own lazy chunk, loaded only when Jupiter first fails in demo (ADR 0009).
import type { SavedAnswer } from './replay.ts'

const captures = import.meta.glob<SavedAnswer>('../../../fixtures/jupiter/build-*.json', {
  import: 'default',
})

export const loadRecordings = (): Promise<SavedAnswer[]> =>
  Promise.all(Object.values(captures).map((load) => load()))
