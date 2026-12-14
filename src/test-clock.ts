import type { Clock } from './clock.ts'

export interface FakeClock extends Clock {
  /** Moves time forward, running each timer due on the way and the promises it settles. */
  advance(ms: number): Promise<void>
}

/** Lets pending promises (a fake fetch's answer, a store update) settle. */
export const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

export function fakeClock(start = Date.UTC(2026, 11, 14, 12)): FakeClock {
  let now = start
  let nextId = 0
  const timers = new Map<number, { at: number; run: () => void }>()
  return {
    now: () => now,
    after(ms, run) {
      const id = nextId++
      timers.set(id, { at: now + Math.max(0, ms), run })
      return () => timers.delete(id)
    },
    async advance(ms) {
      const target = now + ms
      await settle()
      for (;;) {
        let due: [number, { at: number; run: () => void }] | undefined
        for (const entry of timers) if (!due || entry[1].at < due[1].at) due = entry
        if (!due || due[1].at > target) break
        timers.delete(due[0])
        now = due[1].at
        due[1].run()
        await settle()
      }
      now = target
    },
  }
}
