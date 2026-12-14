import { createStore, type StoreApi } from 'zustand/vanilla'
import type { Clock } from '../clock.ts'
import {
  oneOf,
  PLACEHOLDER_TAKER,
  Priority,
  type PriceAnswer,
  type Quote,
  type QuoteAnswer,
  type QuoteRequest,
} from '../model/quote.ts'
import { alternativeDexes, type Alternative } from '../model/alternatives.ts'
import { amountText, needsPrices, parseAmount, type Prices } from '../model/swap.ts'
import { pickToken, SOL, USDC, type Side, type Token } from '../model/tokens.ts'

export type { Alternative } from '../model/alternatives.ts'
export type { Quote } from '../model/quote.ts'
export type { Side, Token } from '../model/tokens.ts'

/** What the Quote loop needs from the Jupiter adapter. */
export interface QuoteSource {
  quote(
    request: QuoteRequest,
    call: { priority: Priority; signal?: AbortSignal },
  ): Promise<QuoteAnswer>
  prices(mints: string[], call: { priority: Priority; signal?: AbortSignal }): Promise<PriceAnswer>
}

/**
 * `live`: the Quote is current. `loading`: asking for the current input; a Quote still shown is
 * for an earlier amount or Slippage limit. `paused`: Jupiter rate-limited us until `retryAt`.
 * `stale`: the Quote is too old or the last refresh failed. `offline`: the browser has no network.
 * `empty`: no Pay amount to quote. Only a `live` Quote can be reviewed.
 */
export type QuoteStatus = 'loading' | 'live' | 'paused' | 'stale' | 'offline' | 'no-route' | 'empty'

export interface QuoteState {
  pay: Token
  receive: Token
  /** The Pay amount as typed. */
  payText: string
  /** The typed Pay amount in the Pay token's base units (ADR 0006); null when it isn't one. */
  payAmount: bigint | null
  slippageBps: number
  status: QuoteStatus
  quote: Quote | null
  /** When `quote` arrived, ms since the epoch. */
  quotedAt: number | null
  /** When the next refresh of a live Quote goes out; null while none is planned. */
  nextQuoteAt: number | null
  /** When the loop asks again after a rate limit. */
  retryAt: number | null
  /** USD per whole token, by mint, from Price v3. */
  prices: Prices
  /**
   * Single-DEX alternatives for the Quote's input, in the order asked; empty until the first
   * Quote for an input arrives, and dropped when the input changes.
   */
  alternatives: Alternative[]

  /** Debounced: asks 400 ms after the last change. */
  typePayAmount(text: string): void
  /** Swaps Pay and Receive, paying the Receive amount. */
  flip(): void
  /** The token picker's seam. */
  setTokens(tokens: { pay?: Token; receive?: Token }): void
  setSlippage(bps: number): void
}

export interface QuoteLoop {
  store: StoreApi<QuoteState>
  start(): void
  stop(): void
  /** Pauses while the tab is hidden. */
  setVisible(visible: boolean): void
  setOnline(online: boolean): void
  /** The Quote taker: the connected wallet, or the placeholder. */
  setTaker(address: string): void
  /**
   * Mints to price besides the pair's, such as the connected wallet's held tokens. A mint not
   * priced yet is asked at once; the rest ride the 60 s refresh, at the prices priority.
   */
  watchPrices(mints: string[]): void
  /**
   * The token picker's seam: puts `token` on `side` (picking the other side's token swaps them),
   * keeps the Pay amount as typed, and re-quotes at once.
   */
  chooseToken(side: Side, token: Token): void
  /**
   * A new Pay amount in base units (Try a size): shown as typed text, its Quote asked at once
   * with no debounce, dropping the Quote shown and the one in flight.
   */
  setPayAmount(amount: bigint): void
}

/** Only a live Quote can be reviewed; a Stale quote stays on screen, marked. */
export const canReview = (state: QuoteState): boolean =>
  state.status === 'live' && state.quote !== null

const DEBOUNCE_MS = 400
const REFRESH_MS = 20_000
const CACHE_MS = 30_000
const PRICES_MS = 60_000
const ALTERNATIVES_MS = 60_000
const BACKOFF_MS = [5000, 10_000, 20_000, 30_000]

export function createQuoteLoop({
  source,
  clock,
  taker: firstTaker = PLACEHOLDER_TAKER,
}: {
  source: QuoteSource
  clock: Clock
  taker?: string
}): QuoteLoop {
  let taker = firstTaker
  let running = false
  let visible = true
  let online = true
  let failures = 0
  let inFlight: AbortController | null = null
  let cancelNext: (() => void) | null = null
  let pricesInFlight: AbortController | null = null
  let cancelPrices: (() => void) | null = null
  let pricedAt: number | null = null
  let altInFlight: AbortController | null = null
  let cancelAlternatives: (() => void) | null = null
  /** The input the alternatives on screen were asked for, and when. */
  let altKey: string | null = null
  let altAt = -Infinity
  let watched: string[] = []
  const cache = new Map<string, { quote: Quote; at: number }>()

  const active = () => running && visible && online

  const key = ({ pay, receive, payAmount, slippageBps }: QuoteState) =>
    `${taker}|${pay.mint}|${receive.mint}|${payAmount}|${slippageBps}`

  function cached(state: QuoteState) {
    const hit = cache.get(key(state))
    return hit && clock.now() - hit.at < CACHE_MS ? hit : null
  }

  function halt() {
    inFlight?.abort()
    inFlight = null
    cancelNext?.()
    cancelNext = null
  }

  function haltPrices() {
    pricesInFlight?.abort()
    pricesInFlight = null
    cancelPrices?.()
    cancelPrices = null
  }

  /** Stops asking alternatives; ones cut short in flight are asked again with the next Quote. */
  function haltAlternatives() {
    if (altInFlight) altKey = null
    altInFlight?.abort()
    altInFlight = null
    cancelAlternatives?.()
    cancelAlternatives = null
  }

  /** The input changed: the alternatives on screen were for the old one. */
  function dropAlternatives() {
    haltAlternatives()
    altKey = null
    if (store.getState().alternatives.length > 0) store.setState({ alternatives: [] })
  }

  function planAlternatives(ms: number) {
    cancelAlternatives?.()
    cancelAlternatives = clock.after(ms, () => {
      cancelAlternatives = null
      const { quote, status } = store.getState()
      if (quote && status === 'live') void askAlternatives(quote)
    })
  }

  /**
   * Single-DEX alternatives after the best Quote, at the lowest Quote priority (ADR 0007): on a
   * new input, then every 60 s, never on the 20 s refresh.
   */
  function alternativesAfter(quote: Quote) {
    const due = altKey !== key(store.getState()) || clock.now() - altAt >= ALTERNATIVES_MS
    if (due) void askAlternatives(quote)
    else if (!cancelAlternatives && !altInFlight)
      planAlternatives(altAt + ALTERNATIVES_MS - clock.now())
  }

  async function askAlternatives(quote: Quote) {
    if (!active()) return
    haltAlternatives()
    const state = store.getState()
    const dexes = alternativeDexes(quote)
    altKey = key(state)
    altAt = clock.now()
    planAlternatives(ALTERNATIVES_MS)
    // A 60 s round keeps the rows it is refreshing on screen until their answers come.
    const shown = state.alternatives
    store.setState({
      alternatives: dexes.map(
        (dex): Alternative => shown.find((a) => a.dex === dex) ?? { dex, kind: 'loading' },
      ),
    })
    if (dexes.length === 0) return
    const controller = new AbortController()
    altInFlight = controller
    const { pay, receive, payAmount, slippageBps } = state
    const settleOne = (dex: string, answer: QuoteAnswer) => {
      const row: Alternative =
        answer.kind === 'quote'
          ? { dex, kind: 'quote', outAmount: answer.quote.outAmount }
          : answer.kind === 'no-route'
            ? { dex, kind: 'no-route' }
            : { dex, kind: 'unavailable' }
      store.setState((s) => ({
        alternatives: s.alternatives.map((a) => (a.dex === dex ? row : a)),
      }))
    }
    await Promise.all(
      dexes.map(async (dex) => {
        let answer: QuoteAnswer
        try {
          answer = await source.quote(
            {
              inputMint: pay.mint,
              outputMint: receive.mint,
              amount: payAmount!,
              slippageBps,
              taker,
              dexes: dex,
            },
            { priority: Priority.alternatives, signal: controller.signal },
          )
        } catch (error) {
          if (controller.signal.aborted) return
          throw error
        }
        if (!controller.signal.aborted) settleOne(dex, answer)
      }),
    )
    if (altInFlight === controller) altInFlight = null
  }

  /** Asks again after `ms`; only an input change may answer from the cache. */
  function schedule(ms: number, { fromCache = false } = {}) {
    cancelNext?.()
    cancelNext = clock.after(ms, () => void ask({ fromCache }))
  }

  /** Shows a live Quote and plans its refresh. */
  function show(quote: Quote, at: number) {
    const nextQuoteAt = at + REFRESH_MS
    store.setState({ status: 'live', quote, quotedAt: at, nextQuoteAt, retryAt: null })
    schedule(nextQuoteAt - clock.now())
    alternativesAfter(quote)
  }

  function settle(answer: QuoteAnswer) {
    const now = clock.now()
    switch (answer.kind) {
      case 'quote':
        failures = 0
        for (const [k, hit] of cache) if (now - hit.at >= CACHE_MS) cache.delete(k)
        cache.set(key(store.getState()), { quote: answer.quote, at: now })
        return show(answer.quote, now)
      case 'no-route':
        failures = 0
        dropAlternatives()
        store.setState({ status: 'no-route', quote: null, quotedAt: null, nextQuoteAt: null })
        return schedule(REFRESH_MS)
      case 'rate-limited':
        store.setState({ status: 'paused', retryAt: answer.resetAt, nextQuoteAt: null })
        return schedule(answer.resetAt - now)
      case 'failed': {
        const wait = BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)]!
        failures += 1
        store.setState({ status: 'stale', retryAt: null, nextQuoteAt: null })
        return schedule(wait)
      }
    }
  }

  async function ask({ fromCache = false } = {}) {
    if (!active()) return
    halt()
    const state = store.getState()
    const { pay, receive, payAmount, slippageBps } = state
    if (!payAmount) return
    const hit = fromCache ? cached(state) : null
    if (hit) return show(hit.quote, hit.at)
    const controller = new AbortController()
    inFlight = controller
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
    if (controller.signal.aborted) return
    inFlight = null
    settle(answer)
  }

  async function askPrices() {
    if (!active()) return
    haltPrices()
    const { pay, receive } = store.getState()
    const mints = [
      ...new Set([...(needsPrices(pay, receive) ? [pay.mint, receive.mint] : []), ...watched]),
    ]
    if (mints.length === 0) return
    const controller = new AbortController()
    pricesInFlight = controller
    pricedAt = clock.now()
    let answer: PriceAnswer
    try {
      answer = await source.prices(mints, {
        priority: Priority.prices,
        signal: controller.signal,
      })
    } catch (error) {
      if (controller.signal.aborted) return
      throw error
    }
    if (controller.signal.aborted) return
    pricesInFlight = null
    if (answer.kind === 'prices')
      store.setState((s) => ({ prices: { ...s.prices, ...answer.prices } }))
    cancelPrices = clock.after(PRICES_MS, () => void askPrices())
  }

  /** The input changed: drop what was asked for the old input, then ask for the new one. */
  function inputChanged({ debounce }: { debounce: boolean }) {
    halt()
    dropAlternatives()
    const state = store.getState()
    if (!state.payAmount) {
      store.setState({ status: 'empty', quote: null, quotedAt: null, nextQuoteAt: null })
      return
    }
    store.setState({ status: 'loading', nextQuoteAt: null, retryAt: null })
    if (!active()) return
    if (debounce) schedule(DEBOUNCE_MS, { fromCache: true })
    else void ask({ fromCache: true })
  }

  function tokensChanged() {
    store.setState({ quote: null, quotedAt: null })
    haltPrices()
    inputChanged({ debounce: false })
    void askPrices()
  }

  /** Back from hidden or offline: keep a fresh Quote, ask now for an old one. */
  function resume() {
    if (!active()) return
    const { quote, quotedAt } = store.getState()
    const age = quotedAt === null ? Infinity : clock.now() - quotedAt
    if (quote && age < REFRESH_MS && store.getState().status === 'live') show(quote, quotedAt!)
    else {
      if (quote && age >= CACHE_MS) store.setState({ status: 'stale' })
      void ask()
    }
    if (pricedAt === null || clock.now() - pricedAt >= PRICES_MS) void askPrices()
    else cancelPrices = clock.after(pricedAt + PRICES_MS - clock.now(), () => void askPrices())
  }

  function pause(status?: QuoteStatus) {
    halt()
    haltPrices()
    haltAlternatives()
    store.setState({ nextQuoteAt: null, ...(status && { status }) })
  }

  const store = createStore<QuoteState>((set, get) => ({
    pay: SOL,
    receive: USDC,
    payText: '1',
    payAmount: oneOf(SOL.decimals),
    slippageBps: 50,
    status: 'loading',
    quote: null,
    quotedAt: null,
    nextQuoteAt: null,
    retryAt: null,
    prices: {},
    alternatives: [],

    typePayAmount(text) {
      set({ payText: text, payAmount: parseAmount(text, get().pay.decimals) })
      inputChanged({ debounce: true })
    },
    flip() {
      const { pay, receive, quote, payText } = get()
      const text = quote ? amountText(quote.outAmount, receive.decimals) : payText
      set({
        pay: receive,
        receive: pay,
        payText: text,
        payAmount: parseAmount(text, receive.decimals),
      })
      tokensChanged()
    },
    setTokens(tokens) {
      const pay = tokens.pay ?? get().pay
      const receive = tokens.receive ?? get().receive
      set({ pay, receive, payAmount: parseAmount(get().payText, pay.decimals) })
      tokensChanged()
    },
    setSlippage(bps) {
      if (bps === get().slippageBps) return
      set({ slippageBps: bps })
      inputChanged({ debounce: false })
    },
  }))

  return {
    store,
    start() {
      if (running) return
      running = true
      resume()
    },
    stop() {
      running = false
      halt()
      haltPrices()
      haltAlternatives()
    },
    setVisible(next) {
      if (next === visible) return
      visible = next
      if (visible) resume()
      else pause()
    },
    setOnline(next) {
      if (next === online) return
      online = next
      if (online) resume()
      else pause('offline')
    },
    setTaker(address) {
      if (address === taker) return
      taker = address
      inputChanged({ debounce: false })
    },
    watchPrices(mints) {
      watched = mints
      const { prices } = store.getState()
      if (pricesInFlight || mints.every((mint) => mint in prices)) return
      haltPrices()
      void askPrices()
    },
    chooseToken(side, token) {
      const state = store.getState()
      const pair = pickToken(state, side, token)
      if (pair.pay === state.pay && pair.receive === state.receive) return
      state.setTokens(pair)
    },
    setPayAmount(amount) {
      const { pay, payAmount } = store.getState()
      if (amount === payAmount) return
      failures = 0
      store.setState({
        payText: amountText(amount, pay.decimals),
        payAmount: amount,
        quote: null,
        quotedAt: null,
      })
      inputChanged({ debounce: false })
    },
  }
}
