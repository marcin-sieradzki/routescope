import { createStore, type StoreApi } from 'zustand/vanilla'
import type { Clock } from '../clock.ts'
import {
  oneOf,
  PLACEHOLDER_TAKER,
  Priority,
  type Quote,
  type QuoteAnswer,
  type QuoteRequest,
} from '../model/quote.ts'
import { SOL, USDC, type Token } from '../model/tokens.ts'

export type { Quote } from '../model/quote.ts'
export type { Token } from '../model/tokens.ts'

/** What the Quote loop needs from the Jupiter adapter. */
export interface QuoteSource {
  quote(
    request: QuoteRequest,
    call: { priority: Priority; signal?: AbortSignal },
  ): Promise<QuoteAnswer>
}

/**
 * `live`: the Quote is current. `paused`: Jupiter rate-limited us; the last Quote stays until
 * `retryAt`. `stale`: the last call failed; the last Quote, if any, stays, marked.
 */
export type QuoteStatus = 'loading' | 'live' | 'paused' | 'stale' | 'no-route'

export interface QuoteState {
  pay: Token
  receive: Token
  /** In the Pay token's base units (ADR 0006). */
  payAmount: bigint
  slippageBps: number
  status: QuoteStatus
  quote: Quote | null
  /** When `quote` arrived, ms since the epoch. */
  quotedAt: number | null
  /** When the loop asks again after a rate limit. */
  retryAt: number | null
}

export interface QuoteLoop {
  store: StoreApi<QuoteState>
  start(): void
  stop(): void
  /** A new Pay amount, in base units: asks for its Quote at once, dropping the one in flight. */
  setPayAmount(amount: bigint): void
}

const REFRESH_MS = 20_000
const BACKOFF_MS = [5000, 10_000, 20_000, 30_000]

export function createQuoteLoop({
  source,
  clock,
  taker = PLACEHOLDER_TAKER,
}: {
  source: QuoteSource
  clock: Clock
  taker?: string
}): QuoteLoop {
  const store = createStore<QuoteState>(() => ({
    pay: SOL,
    receive: USDC,
    payAmount: oneOf(SOL.decimals),
    slippageBps: 50,
    status: 'loading',
    quote: null,
    quotedAt: null,
    retryAt: null,
  }))
  let running = false
  let inFlight: AbortController | null = null
  let cancelNext: (() => void) | null = null
  let failures = 0

  function schedule(ms: number) {
    cancelNext?.()
    cancelNext = clock.after(ms, () => void ask())
  }

  function settle(answer: QuoteAnswer) {
    const now = clock.now()
    switch (answer.kind) {
      case 'quote':
        failures = 0
        store.setState({ status: 'live', quote: answer.quote, quotedAt: now, retryAt: null })
        return schedule(REFRESH_MS)
      case 'no-route':
        failures = 0
        store.setState({ status: 'no-route', quote: null, quotedAt: null, retryAt: null })
        return schedule(REFRESH_MS)
      case 'rate-limited':
        store.setState({ status: 'paused', retryAt: answer.resetAt })
        return schedule(answer.resetAt - now)
      case 'failed': {
        const wait = BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)]!
        failures += 1
        store.setState({ status: 'stale', retryAt: null })
        return schedule(wait)
      }
    }
  }

  async function ask() {
    if (!running) return
    inFlight?.abort()
    const controller = new AbortController()
    inFlight = controller
    const { pay, receive, payAmount, slippageBps } = store.getState()
    let answer: QuoteAnswer
    try {
      answer = await source.quote(
        { inputMint: pay.mint, outputMint: receive.mint, amount: payAmount, slippageBps, taker },
        { priority: Priority.bestQuote, signal: controller.signal },
      )
    } catch (error) {
      if (controller.signal.aborted) return
      throw error
    }
    if (controller.signal.aborted || !running) return
    inFlight = null
    settle(answer)
  }

  return {
    store,
    start() {
      if (running) return
      running = true
      void ask()
    },
    stop() {
      running = false
      inFlight?.abort()
      inFlight = null
      cancelNext?.()
      cancelNext = null
    },
    setPayAmount(amount) {
      if (amount === store.getState().payAmount) return
      inFlight?.abort()
      inFlight = null
      cancelNext?.()
      cancelNext = null
      failures = 0
      store.setState({
        payAmount: amount,
        status: 'loading',
        quote: null,
        quotedAt: null,
        retryAt: null,
      })
      void ask()
    },
  }
}
