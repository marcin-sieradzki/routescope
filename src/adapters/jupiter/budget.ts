import type { Clock } from '../../clock.ts'

/**
 * Every Jupiter call goes through one budget (ADR 0007). A lower number goes first: Review build,
 * then best Quote, token search, Single-DEX alternatives, prices.
 */
export const Priority = {
  review: 0,
  bestQuote: 1,
  tokenSearch: 2,
  alternatives: 3,
  prices: 4,
} as const
export type Priority = (typeof Priority)[keyof typeof Priority]

export interface BudgetCall {
  priority: Priority
  /** Aborting drops the call if it is still waiting, or cancels it in flight. */
  signal?: AbortSignal
}

export interface Budget {
  fetch(url: string, call: BudgetCall): Promise<Response>
}

/** Jupiter answered 429; no call goes out before `resetAt` (ms since the epoch). */
export class RateLimited extends Error {
  readonly resetAt: number
  constructor(resetAt: number) {
    super(`Jupiter rate limit, retry at ${new Date(resetAt).toISOString()}`)
    this.name = 'RateLimited'
    this.resetAt = resetAt
  }
}

export interface BudgetOptions {
  fetch: typeof globalThis.fetch
  clock: Clock
  /** Keyless Jupiter allows about 0.5 calls a second; 2.2 s leaves a margin. */
  spacingMs?: number
  /** How long to hold calls after a 429 that names no reset time. */
  fallbackWaitMs?: number
  /** The longest a reset time holds calls, in case Jupiter's clock and ours disagree. */
  maxWaitMs?: number
}

interface Waiting {
  url: string
  call: BudgetCall
  order: number
  resolve(response: Response): void
  reject(error: unknown): void
  forget(): void
}

const aborted = () => new DOMException('The Jupiter call was aborted', 'AbortError')

export function createBudget({
  fetch,
  clock,
  spacingMs = 2200,
  fallbackWaitMs = 10_000,
  maxWaitMs = 60_000,
}: BudgetOptions): Budget {
  const waiting: Waiting[] = []
  let order = 0
  let lastStart = -Infinity
  let heldUntil = -Infinity
  let cancelTimer: (() => void) | null = null

  /**
   * When calls may go again, on the local clock. `x-ratelimit-reset` is a time on Jupiter's clock,
   * so it is read against Jupiter's `Date` header when the browser exposes it, else against the
   * local clock, and never more than `maxWaitMs` ahead. Null without a reset still ahead.
   */
  function resetTime(response: Response): number | null {
    const reset = Number(response.headers.get('x-ratelimit-reset') ?? NaN)
    if (!Number.isFinite(reset) || reset <= 0) return null
    const now = clock.now()
    const sent = Date.parse(response.headers.get('date') ?? '')
    const wait = reset * 1000 - (Number.isFinite(sent) ? sent : now)
    if (wait <= 0) return null
    return now + Math.min(wait, maxWaitMs)
  }

  function pump() {
    cancelTimer?.()
    cancelTimer = null
    if (waiting.length === 0) return
    const readyAt = Math.max(lastStart + spacingMs, heldUntil)
    const now = clock.now()
    if (now < readyAt) {
      cancelTimer = clock.after(readyAt - now, pump)
      return
    }
    waiting.sort((a, b) => a.call.priority - b.call.priority || a.order - b.order)
    const next = waiting.shift()!
    next.forget()
    lastStart = now
    void send(next)
    pump()
  }

  async function send({ url, call, resolve, reject }: Waiting) {
    try {
      const response = await fetch(url, { signal: call.signal })
      if (response.status === 429) {
        const resetAt = resetTime(response) ?? clock.now() + fallbackWaitMs
        heldUntil = Math.max(heldUntil, resetAt)
        reject(new RateLimited(resetAt))
        pump()
        return
      }
      if (response.headers.get('x-ratelimit-remaining') === '0') {
        const resetAt = resetTime(response)
        if (resetAt !== null) heldUntil = Math.max(heldUntil, resetAt)
        pump()
      }
      resolve(response)
    } catch (error) {
      reject(error)
    }
  }

  return {
    fetch(url, call) {
      return new Promise<Response>((resolve, reject) => {
        const { signal } = call
        if (signal?.aborted) return reject(aborted())
        const onAbort = () => {
          const at = waiting.indexOf(entry)
          if (at >= 0) waiting.splice(at, 1)
          reject(aborted())
          pump()
        }
        const entry: Waiting = {
          url,
          call,
          order: order++,
          resolve,
          reject,
          forget: () => signal?.removeEventListener('abort', onAbort),
        }
        signal?.addEventListener('abort', onAbort, { once: true })
        waiting.push(entry)
        pump()
      })
    },
  }
}
