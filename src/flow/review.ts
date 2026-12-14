import { createStore, type StoreApi } from 'zustand/vanilla'
import type { Clock } from '../clock.ts'
import { chargesTransferFee } from '../model/accounts.ts'
import type {
  AccountState,
  BuiltTransaction,
  Chain,
  RpcAnswer,
  Simulation,
} from '../model/chain.ts'
import { withComputeUnitPrice } from '../model/priority-fee.ts'
import { Priority, type Quote, type QuoteAnswer, type QuoteRequest } from '../model/quote.ts'
import {
  balanceChanges,
  explainFailure,
  nothingElseLeaves,
  type BalanceChanges,
  type SimulationFailure,
} from '../model/review.ts'
import { fees } from '../model/swap.ts'
import type { Token } from '../model/tokens.ts'
import { chosenPrice, type PriorityFeeFlow } from './priority-fee.ts'
import type { RecentSwap, RecentSwapsFlow } from './recent-swaps.ts'

export type { AuthorityChange, BalanceChanges, SimulationFailure } from '../model/review.ts'
export { SOL_MINT } from '../model/review.ts'
export type { BuiltTransaction, Chain } from '../model/chain.ts'

/** What the Review needs from the Jupiter adapter: a `/build` at the Review's top priority. */
export interface ReviewQuoteSource {
  quote(
    request: QuoteRequest,
    call: { priority: Priority; signal?: AbortSignal },
  ): Promise<QuoteAnswer>
}

/**
 * What signing needs from the Wallet port: Wallet Standard or the Demo wallet (ADR 0003, 0009).
 * `from` is the account the transaction was built for; the port refuses if the wallet has since
 * switched to another.
 */
export interface Signer {
  signAndSend(
    transaction: Uint8Array,
    from: string,
  ): Promise<
    { kind: 'sent'; signature: string } | { kind: 'rejected' } | { kind: 'failed'; message: string }
  >
}

/** The Swap the Review opens on: the Quote loop's input and its current Quote. */
export interface ReviewInput {
  pay: Token
  receive: Token
  payAmount: bigint | null
  slippageBps: number
  quote: Quote | null
  quotedAt: number | null
  /** Only a live Quote may be reused. */
  live: boolean
}

/**
 * `building`: asking Jupiter for a Quote for the wallet and assembling the Built transaction.
 * `simulating`: reading the before-state and Simulating. `ready`: "Sign in wallet".
 * `failed`: the Simulation failed and signing is blocked. `refused`: a Token-2022 transfer-fee
 * token, never reviewed. `unavailable`: Jupiter or the RPC proxy did not answer; it tries again.
 * `paused`: rebuilding stopped after 2 minutes or while hidden; "Refresh quote" starts it again.
 *
 * After "Sign in wallet" nothing is rebuilt (ADR 0003). `signing`: "Waiting for your wallet".
 * `sending`: sent, "Sending, confirming". `confirmed`: seen in a confirmed block. `rejected`: the
 * person said no in the wallet. `not-sent`: the wallet failed to send it. `expired`: it never
 * landed before its blockhash stopped being valid. `landed-failed`: it landed with an error.
 */
export type ReviewStatus =
  | 'closed'
  | 'building'
  | 'simulating'
  | 'ready'
  | 'failed'
  | 'refused'
  | 'unavailable'
  | 'paused'
  | 'signing'
  | 'sending'
  | 'confirmed'
  | 'rejected'
  | 'not-sent'
  | 'expired'
  | 'landed-failed'

/** Statuses from "Sign in wallet" on: the Review never rebuilds in them. */
export const SIGNED_STATUSES: readonly ReviewStatus[] = [
  'signing',
  'sending',
  'confirmed',
  'rejected',
  'not-sent',
  'expired',
  'landed-failed',
]

/** `build`: the Built transaction could not be assembled (web3.js didn't load, or it was too big). */
export type ReviewProblem = 'rpc' | 'jupiter' | 'no-route' | 'build' | 'transfer-fee'

export interface SimulationReport {
  slot: number | null
  unitsConsumed: number | null
  logs: string[]
}

export interface ReviewState {
  status: ReviewStatus
  pay: Token | null
  receive: Token | null
  quote: Quote | null
  /** When `quote` was quoted, ms since the epoch. */
  quotedAt: number | null
  built: BuiltTransaction | null
  /** Lamports in the Built transaction. */
  networkFee: bigint
  priorityFee: bigint
  simulation: SimulationReport | null
  changes: BalanceChanges | null
  /** "Nothing else leaves your wallet", only when it is true (ADR 0010). */
  nothingElse: boolean
  failure: SimulationFailure | null
  problem: ReviewProblem | null
  /** The mint of the Token-2022 transfer-fee token a `refused` Review names. */
  refusedMint: string | null
  /** A rebuild changed the Minimum received: "Updated quote". */
  updated: boolean
  /** The Minimum received the person last pressed for; signing a lower one needs a fresh press. */
  acceptedMinimum: bigint | null
  /** The Swap the wallet sent from this Review, as kept in Recent swaps. */
  sent: RecentSwap | null
  /** What the wallet said when it failed to send. */
  walletError: string | null

  /** Accepts a Minimum received that fell: the fresh press (ADR 0010). */
  accept(): void
  /** "Refresh quote": rebuilds now and rebuilds while open for another 2 minutes. */
  refresh(): void
  /** "Sign in wallet": the Wallet port signs and sends the Built transaction (ADR 0003). */
  sign(): void
  close(): void
}

export interface ReviewFlow {
  store: StoreApi<ReviewState>
  /** Opens the Review on the Quote loop's current Swap, for the connected wallet. */
  open(input: ReviewInput, wallet: string): void
  /** Stops rebuilding while the tab is hidden. */
  setVisible(visible: boolean): void
}

/** The Minimum received fell since the person last pressed: signing needs a fresh press. */
export const minimumFell = (state: ReviewState): boolean =>
  state.quote !== null &&
  state.acceptedMinimum !== null &&
  state.quote.otherAmountThreshold < state.acceptedMinimum

export const canSign = (state: ReviewState): boolean =>
  state.status === 'ready' && !minimumFell(state)

const QUOTE_MAX_AGE_MS = 20_000
const OPEN_FOR_MS = 120_000
const EXPIRY_MARGIN_BLOCKS = 30
/** Slots are at least 400 ms, so counting one block per 400 ms never underestimates the height. */
const MS_PER_BLOCK = 400
const RETRY_MS = 5000

const CLOSED = {
  status: 'closed',
  pay: null,
  receive: null,
  quote: null,
  quotedAt: null,
  built: null,
  networkFee: 0n,
  priorityFee: 0n,
  simulation: null,
  changes: null,
  nothingElse: false,
  failure: null,
  problem: null,
  refusedMint: null,
  updated: false,
  acceptedMinimum: null,
  sent: null,
  walletError: null,
} as const satisfies Partial<ReviewState>

export function createReviewFlow({
  quotes,
  chain,
  priorityFee,
  clock,
  wallet: signer,
  recent,
}: {
  quotes: ReviewQuoteSource
  chain: Chain
  priorityFee: PriorityFeeFlow
  clock: Clock
  wallet: Signer
  recent: RecentSwapsFlow
}): ReviewFlow {
  let input: ReviewInput | null = null
  let wallet = ''
  let round = 0
  let inFlight: AbortController | null = null
  let cancelNext: (() => void) | null = null
  /** Rebuilding stops after this, ms since the epoch. */
  let rebuildUntil = 0
  let visible = true
  /** The block height and when it was read, to tell when the blockhash nears expiry. */
  let height: { value: number; at: number } | null = null

  function halt() {
    round++
    inFlight?.abort()
    inFlight = null
    cancelNext?.()
    cancelNext = null
  }

  function pause() {
    halt()
    store.setState({ status: 'paused' })
  }

  /** When the Built transaction must be rebuilt: its Quote is 20 s old or its blockhash nears expiry. */
  function dueAt(quote: Quote, quotedAt: number): number {
    let due = quotedAt + QUOTE_MAX_AGE_MS
    if (height) {
      const blocksLeft = quote.blockhash.lastValidBlockHeight - EXPIRY_MARGIN_BLOCKS - height.value
      due = Math.min(due, height.at + blocksLeft * MS_PER_BLOCK)
    }
    return due
  }

  function planNext(at: number) {
    cancelNext?.()
    cancelNext = clock.after(at - clock.now(), () => {
      cancelNext = null
      if (clock.now() >= rebuildUntil) pause()
      else void rebuild({ reuse: false })
    })
  }

  async function quoteFor(signal: AbortSignal): Promise<QuoteAnswer> {
    const { pay, receive, payAmount, slippageBps } = input!
    return quotes.quote(
      {
        inputMint: pay.mint,
        outputMint: receive.mint,
        amount: payAmount!,
        slippageBps,
        taker: wallet,
      },
      { priority: Priority.review, signal },
    )
  }

  function failedQuote(answer: Exclude<QuoteAnswer, { kind: 'quote' }>) {
    store.setState({
      status: 'unavailable',
      problem: answer.kind === 'no-route' ? 'no-route' : 'jupiter',
    })
    planNext(answer.kind === 'rate-limited' ? answer.resetAt : clock.now() + RETRY_MS)
  }

  async function rebuild({ reuse }: { reuse: boolean }) {
    halt()
    const mine = round
    const controller = new AbortController()
    inFlight = controller
    const signal = controller.signal
    const stale = () => mine !== round
    const { pay, receive } = input!
    store.setState({ status: 'building', problem: null })

    let quote: Quote
    let quotedAt: number
    const current = input!
    if (
      reuse &&
      current.live &&
      current.quote?.taker === wallet &&
      current.quotedAt !== null &&
      clock.now() - current.quotedAt < QUOTE_MAX_AGE_MS
    ) {
      quote = current.quote
      quotedAt = current.quotedAt
    } else {
      let answer: QuoteAnswer
      try {
        answer = await quoteFor(signal)
      } catch {
        if (stale() || signal.aborted) return
        return unavailable('jupiter')
      }
      if (stale()) return
      if (answer.kind !== 'quote') return failedQuote(answer)
      quote = answer.quote
      quotedAt = clock.now()
    }

    // The Settings Priority fee replaces the compute unit price `/build` chose (ADR 0015).
    const price = chosenPrice(priorityFee.store.getState())
    if (price !== null)
      quote = {
        ...quote,
        instructions: {
          ...quote.instructions,
          computeBudgetInstructions: withComputeUnitPrice(
            quote.instructions.computeBudgetInstructions,
            price,
          ),
        },
      }
    let built: BuiltTransaction
    try {
      built = await chain.build(quote)
    } catch {
      if (stale()) return
      return unavailable('build')
    }
    if (stale()) return
    const { networkFee, priorityFee: priority } = fees(quote)
    const before = store.getState()
    const shown = before.quote?.otherAmountThreshold
    const next = quote.otherAmountThreshold
    const accepted = before.acceptedMinimum
    store.setState({
      status: 'simulating',
      quote,
      quotedAt,
      built,
      networkFee,
      priorityFee: priority,
      updated: before.updated || (shown !== undefined && shown !== next),
      // A better Minimum received is taken silently; a worse one waits for a press.
      acceptedMinimum: accepted === null || next > accepted ? next : accepted,
    })

    // Both mints, after the writable accounts, even when the Built transaction writes one.
    const read = [...built.writable, pay.mint, receive.mint]
    let states: RpcAnswer<(AccountState | null)[]>
    let blockHeight: RpcAnswer<number>
    let simulation: RpcAnswer<Simulation>
    let beforeStates: (AccountState | null)[]
    try {
      ;[states, blockHeight] = await Promise.all([
        chain.accounts(read, { signal }),
        chain.blockHeight({ signal }),
      ])
      if (stale()) return
      if (blockHeight.kind === 'ok') height = { value: blockHeight.value, at: clock.now() }
      if (states.kind !== 'ok') return unavailable('rpc')
      beforeStates = states.value
      const mintStates = beforeStates.slice(built.writable.length)
      const fee = mintStates.findIndex(chargesTransferFee)
      if (fee >= 0) {
        halt()
        store.setState({
          status: 'refused',
          problem: 'transfer-fee',
          refusedMint: read[built.writable.length + fee]!,
        })
        return
      }
      simulation = await chain.simulate(built, built.writable, { signal })
    } catch {
      if (stale() || signal.aborted) return
      return unavailable('rpc')
    }
    if (stale()) return
    if (simulation.kind !== 'ok') return unavailable('rpc')
    inFlight = null
    const { err, logs, accounts, unitsConsumed } = simulation.value
    const report = { slot: simulation.slot ?? null, unitsConsumed, logs }
    if (err !== null) {
      store.setState({
        status: 'failed',
        simulation: report,
        changes: null,
        nothingElse: false,
        failure: explainFailure(err, logs),
      })
    } else {
      const changes = balanceChanges({
        wallet,
        addresses: built.writable,
        before: beforeStates.slice(0, built.writable.length),
        after: accounts,
        networkFee,
        priorityFee: priority,
      })
      store.setState({
        status: 'ready',
        simulation: report,
        changes,
        nothingElse: nothingElseLeaves(changes, pay.mint, quote.inAmount),
        failure: null,
      })
    }
    planNext(dueAt(quote, quotedAt))

    function unavailable(problem: ReviewProblem) {
      inFlight = null
      store.setState({ status: 'unavailable', problem })
      planNext(clock.now() + RETRY_MS)
    }
  }

  const store = createStore<ReviewState>((set, get) => ({
    ...CLOSED,
    accept() {
      const { quote } = get()
      if (quote) set({ acceptedMinimum: quote.otherAmountThreshold, updated: false })
    },
    refresh() {
      const { status } = get()
      if (status === 'closed' || status === 'signing' || status === 'sending' || !input) return
      set({ sent: null, walletError: null })
      rebuildUntil = clock.now() + OPEN_FOR_MS
      void rebuild({ reuse: false })
    },
    sign() {
      const state = get()
      const { built, quote, pay, receive } = state
      if (!canSign(state) || !built || !quote || !pay || !receive) return
      // Only what was built for the wallet the Review opened for.
      if (built.quote.taker !== wallet) return
      // Never rebuild after Sign: the person signs what they reviewed.
      halt()
      const mine = round
      const from = wallet
      set({ status: 'signing' })
      void signer.signAndSend(built.bytes, from).then((answer) => {
        const here = mine === round
        if (answer.kind === 'rejected') {
          if (here) set({ status: 'rejected' })
          return
        }
        if (answer.kind === 'failed') {
          if (here) set({ status: 'not-sent', walletError: answer.message })
          return
        }
        // Sent, even if the Review was closed meanwhile: it is kept and confirmed all the same.
        const swap: RecentSwap = {
          signature: answer.signature,
          pay: {
            mint: pay.mint,
            symbol: pay.symbol,
            decimals: pay.decimals,
            amount: quote.inAmount,
          },
          receive: {
            mint: receive.mint,
            symbol: receive.symbol,
            decimals: receive.decimals,
            amount: quote.outAmount,
          },
          status: 'sending',
          sentAt: clock.now(),
          lastValidBlockHeight: quote.blockhash.lastValidBlockHeight,
          slot: null,
        }
        recent.sent(from, swap)
        if (here) set({ status: 'sending', sent: swap })
      })
    },
    close() {
      // Until the wallet answers, the Review stays: reopening it could sign the Swap twice.
      if (get().status === 'signing') return
      halt()
      input = null
      set(CLOSED)
    },
  }))

  recent.onSettled((_wallet, swap) => {
    if (store.getState().sent?.signature !== swap.signature) return
    const status =
      swap.status === 'confirmed'
        ? 'confirmed'
        : swap.status === 'expired'
          ? 'expired'
          : swap.status === 'failed'
            ? 'landed-failed'
            : 'sending'
    store.setState({ status, sent: swap })
  })

  return {
    store,
    open(next, address) {
      if (!next.payAmount || store.getState().status === 'signing') return
      halt()
      input = next
      wallet = address
      height = null
      rebuildUntil = clock.now() + OPEN_FOR_MS
      store.setState({ ...CLOSED, status: 'building', pay: next.pay, receive: next.receive })
      priorityFee.refresh()
      if (visible) void rebuild({ reuse: true })
      else pause()
    },
    setVisible(next) {
      if (next === visible) return
      visible = next
      const { status } = store.getState()
      if (
        !visible &&
        status !== 'closed' &&
        status !== 'refused' &&
        !SIGNED_STATUSES.includes(status)
      )
        pause()
    },
  }
}
