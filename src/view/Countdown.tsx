import { useEffect, useState } from 'react'
import { useClock } from './clock-context.tsx'

/** Whole seconds until `at` (ms since the epoch), ticking once a second; null without a target. */
function useSecondsLeft(at: number | null): number | null {
  const clock = useClock()
  const [now, setNow] = useState(() => clock.now())
  useEffect(() => {
    if (at === null) return
    let cancel = clock.after(0, function tick() {
      setNow(clock.now())
      cancel = clock.after(1000, tick)
    })
    return () => cancel()
  }, [at, clock])
  return at === null ? null : Math.max(0, Math.ceil((at - now) / 1000))
}

const RING = 88
const REFRESH_S = 20

/**
 * "New quote in Ns" with its ring. A leaf, so its ticking never re-renders the swap card
 * (ADR 0004). With no refresh planned, as for a Stale quote, it shows why instead.
 */
export function QuoteCountdown({ at, idle }: { at: number | null; idle: string }) {
  const left = useSecondsLeft(at)
  return (
    <span className="flex h-10 items-center gap-2 rounded-full border border-line bg-chip ps-3 pe-1 text-xs text-muted">
      <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true">
        {left !== null && (
          <circle
            cx="7"
            cy="7"
            r="3"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.4"
            className="motion-safe:animate-ping"
            style={{ transformOrigin: 'center' }}
          />
        )}
        <circle cx="7" cy="7" r="3" fill={left === null ? 'var(--muted)' : 'var(--accent)'} />
      </svg>
      {left === null ? (
        <span className="pe-2">{idle}</span>
      ) : (
        <>
          <span>New quote in</span>
          <span className="relative grid size-8 flex-none place-items-center">
            <svg
              width="32"
              height="32"
              viewBox="0 0 36 36"
              aria-hidden="true"
              className="absolute inset-0"
            >
              <circle cx="18" cy="18" r="14" fill="none" stroke="var(--track)" strokeWidth="3.5" />
              <circle
                cx="18"
                cy="18"
                r="14"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={RING}
                strokeDashoffset={(RING * (1 - Math.min(left, REFRESH_S) / REFRESH_S)).toFixed(1)}
                transform="rotate(-90 18 18)"
                className="transition-[stroke-dashoffset] duration-1000 ease-linear"
              />
            </svg>
            <span className="relative font-number text-[10.5px] font-medium text-text">
              {left}s
            </span>
          </span>
        </>
      )}
    </span>
  )
}

/** "Quotes paused, retrying in Ns" after Jupiter's rate limit. */
export function RetryCountdown({ at }: { at: number | null }) {
  const left = useSecondsLeft(at)
  return <>Quotes paused, retrying in {left ?? 0}s</>
}
