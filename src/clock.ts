// Time as the adapters and the Flow see it: passed in, so tests drive it with a fake clock.
export interface Clock {
  /** Milliseconds since the Unix epoch. */
  now(): number
  /** Runs `run` after `ms`; the returned function cancels it. */
  after(ms: number, run: () => void): () => void
}

export const systemClock: Clock = {
  now: () => Date.now(),
  after(ms, run) {
    const id = setTimeout(run, ms)
    return () => clearTimeout(id)
  },
}
