// The Demo outcomes (ADR 0009), apart from the Demo chain so the Swap model can name them
// without pulling the Demo chain in.

/** The result the person picks for the next demo Swap (the Demo outcome control). */
export type DemoOutcome = 'success' | 'minimum-not-met' | 'rejected' | 'expired'

export const DEMO_OUTCOMES: readonly DemoOutcome[] = [
  'success',
  'minimum-not-met',
  'rejected',
  'expired',
]
