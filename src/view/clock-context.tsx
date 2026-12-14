import { createContext, useContext, type ReactNode } from 'react'
import { systemClock, type Clock } from '../clock.ts'

// The Clock the entry point wires the Flow with, for the View's countdowns, so they count on the
// same time as the Quote loop and tests can drive them with a fake clock.
const ClockContext = createContext<Clock>(systemClock)

export function ClockProvider({ clock, children }: { clock: Clock; children: ReactNode }) {
  return <ClockContext value={clock}>{children}</ClockContext>
}

export const useClock = (): Clock => useContext(ClockContext)
