import { Button } from '@ui-sdk/react/button'
import { Input } from '@ui-sdk/react/input'
import { lazy, Suspense, useState } from 'react'
import { chosenPrice, levelFees, type PriorityFeeState } from '../flow/priority-fee.ts'
import { canReview, type QuoteState, type Token } from '../flow/quote-loop.ts'
import { summarize, type ImpactTag, type SwapSummary } from '../flow/swap-summary.ts'
import type { WalletState } from '../flow/wallet.ts'
import { paySizing, type PaySizing } from '../flow/wallet-summary.ts'
import { cn } from './cn.ts'
import { QuoteCountdown, RetryCountdown } from './Countdown.tsx'
import {
  formatPercent,
  formatRate,
  formatSol,
  formatUnits,
  formatUsd,
  recordedLabel,
} from './format.ts'
import { TokenMark } from './TokenMark.tsx'
import { TokenPicker, type TokenChoice } from './TokenPicker.tsx'
import { useUi } from './ui-store.ts'

const SwapSettings = lazy(() => import('./SwapSettings.tsx'))

function TokenChip({ token }: { token: Token }) {
  return (
    <span className="flex h-[46px] flex-none items-center gap-2 rounded-[23px] border border-line-2 bg-tok ps-[7px] pe-3 text-base font-semibold shadow-(--tok-shadow)">
      <TokenMark token={token} />
      {token.symbol}
    </span>
  )
}

const IMPACT: Record<ImpactTag, { label: string; className: string }> = {
  low: { label: 'Low', className: 'text-pos bg-pos/14' },
  medium: { label: 'Medium', className: 'text-warn bg-warn/16' },
  high: { label: 'High', className: 'text-neg bg-neg/16' },
}

/** Why there is no live Quote, in the card's chip and under the Receive amount. */
function idleText(status: QuoteState['status']): string {
  switch (status) {
    case 'loading':
      return 'Getting a quote…'
    case 'empty':
      return 'Enter an amount'
    case 'no-route':
      return 'No route'
    case 'offline':
      return 'Offline'
    default:
      return 'Stale quote'
  }
}

function StatusNote({ state }: { state: QuoteState }) {
  const { status, quote } = state
  if (status === 'paused')
    return (
      <p role="status" className="m-0 mt-1.5 text-xs text-muted">
        <RetryCountdown at={state.retryAt} />.{' '}
        <a href="?demo" className="font-semibold text-accent-text">
          Open the demo instead
        </a>
      </p>
    )
  const note =
    status === 'live' && quote?.recorded
      ? `${recordedLabel(quote.recorded.capturedAt)}: Jupiter can’t answer right now`
      : status === 'stale'
        ? quote
          ? 'Stale quote: the last refresh failed, retrying'
          : 'Can’t reach Jupiter, retrying'
        : status === 'offline'
          ? 'You’re offline. Quotes resume when you’re back online'
          : status === 'no-route'
            ? 'No route for this pair or size. Try another amount or token'
            : null
  return note ? (
    <p role="status" className="m-0 mt-1.5 text-xs text-muted">
      {note}
    </p>
  ) : null
}

function Rate({ state, summary }: { state: QuoteState; summary: SwapSummary }) {
  const [inverted, setInverted] = useState(false)
  const { pay, receive } = state
  const text = inverted
    ? `1 ${receive.symbol} = ${formatRate(summary.rate.payPerReceive)} ${pay.symbol}`
    : `1 ${pay.symbol} = ${formatRate(summary.rate.receivePerPay)} ${receive.symbol}`
  return (
    <Button
      onClick={() => setInverted(!inverted)}
      className="flex min-h-11 items-center justify-between gap-2 border-0 bg-transparent py-1 ps-1.5 pe-1 text-left font-number text-[13px] font-medium text-text"
    >
      <span>{text}</span>
      <span className="flex h-7 flex-none items-center gap-1.5 rounded-full bg-chip px-2.5 font-text text-xs font-medium text-muted">
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="fill-none stroke-current stroke-[2.4]"
        >
          <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />
        </svg>
        Flip rate
      </span>
    </Button>
  )
}

function Details({
  state,
  summary,
  stale,
}: {
  state: QuoteState
  summary: SwapSummary
  stale: boolean
}) {
  const { receive, slippageBps } = state
  const impact = IMPACT[summary.priceImpact.tag]
  return (
    <dl
      data-stale={stale || undefined}
      className="m-0 mb-2 grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-[9px] rounded-2xl border border-line px-3.5 py-3 text-[13px] data-stale:opacity-70"
    >
      <dt className="text-muted">Price impact</dt>
      <dd className="m-0 flex items-center justify-end gap-2 font-number">
        <span
          className={cn(
            'rounded-full px-2 py-0.5 font-text text-[11px] font-semibold',
            impact.className,
          )}
        >
          {impact.label}
        </span>
        {formatPercent(summary.priceImpact.percent)}
      </dd>
      <dt className="text-muted">Minimum received</dt>
      <dd className="m-0 text-right font-number">
        {formatUnits(summary.minimumReceived, receive.decimals, 'down')} {receive.symbol}
      </dd>
      <dt className="text-muted">Slippage limit</dt>
      <dd className="m-0 text-right font-number">{slippageBps / 100}%</dd>
      <dt className="text-muted">Network fee</dt>
      <dd className="m-0 text-right font-number">{formatSol(summary.networkFee)}</dd>
      <dt className="text-muted">Priority fee estimate</dt>
      <dd className="m-0 text-right font-number">{formatSol(summary.priorityFee)}</dd>
    </dl>
  )
}

/** The Settings Priority fee and how to read its levels again. */
export interface PriorityFeeChoice {
  state: PriorityFeeState
  refresh(): void
}

function SettingsButton({
  state,
  priorityFee,
}: {
  state: QuoteState
  priorityFee?: PriorityFeeChoice
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        aria-label="Swap settings"
        onClick={() => {
          priorityFee?.refresh()
          setOpen(true)
        }}
        className="grid size-11 flex-none place-items-center rounded-[14px] border border-line bg-chip text-text"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="fill-none stroke-current stroke-2"
          strokeLinecap="round"
        >
          <path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 4v6M8 14v6" />
        </svg>
      </Button>
      {open && (
        <Suspense>
          <SwapSettings
            slippageBps={state.slippageBps}
            setSlippage={state.setSlippage}
            priorityFee={priorityFee?.state}
            levelFees={priorityFee && levelFees(priorityFee.state.levels, state.quote)}
            close={() => setOpen(false)}
          />
        </Suspense>
      )}
    </>
  )
}

const sizeButton =
  'min-h-8 rounded-full border border-line-2 bg-chip px-[11px] text-xs font-semibold text-accent-text'

function PayBalance({
  sizing,
  token,
  setPayAmount,
}: {
  sizing: PaySizing
  token: Token
  setPayAmount(amount: bigint): void
}) {
  return (
    <span className="flex items-center gap-1.5">
      <span>
        Balance{' '}
        <span className="font-number text-text">
          {formatUnits(sizing.payBalance, token.decimals)}
        </span>
      </span>
      <Button
        aria-label={`Pay half your ${token.symbol}`}
        disabled={sizing.half === 0n}
        onClick={() => setPayAmount(sizing.half)}
        className={sizeButton}
      >
        Half
      </Button>
      <Button
        aria-label={`Max: pay the most ${token.symbol} you can, leaving SOL for fees`}
        disabled={sizing.max === 0n}
        onClick={() => setPayAmount(sizing.max)}
        className={sizeButton}
      >
        Max
      </Button>
    </span>
  )
}

function PrimaryButton({
  state,
  connected,
  sizing,
  openReview,
}: {
  state: QuoteState
  connected: boolean
  sizing: PaySizing | null
  openReview?: () => void
}) {
  const setConnectOpen = useUi((s) => s.setConnectOpen)
  const off = 'h-14 rounded-[18px] border-0 bg-chip text-[17px] font-semibold text-muted'
  if (!connected)
    return (
      <Button
        onClick={() => setConnectOpen(true)}
        className="h-14 rounded-[18px] border-0 text-[17px] font-semibold text-accent-ink shadow-(--mark-glow) [background:var(--accent-grad)]"
      >
        Connect wallet to swap
      </Button>
    )
  if (!sizing?.over && canReview(state) && openReview)
    return (
      <Button
        onClick={openReview}
        className="h-14 rounded-[18px] border-0 text-[17px] font-semibold text-accent-ink shadow-(--mark-glow) [background:var(--accent-grad)]"
      >
        Review swap
      </Button>
    )
  const label = sizing?.over
    ? `Not enough ${state.pay.symbol}`
    : canReview(state)
      ? 'Review swap'
      : idleText(state.status)
  return (
    <Button disabled className={off}>
      {label}
    </Button>
  )
}

/**
 * The swap card, drawn from the Quote loop's state; with `choice`, its token chips open the token
 * picker; with a connected `wallet`, it shows balances, Half and Max.
 */
export function SwapCard({
  state,
  choice,
  wallet,
  setPayAmount,
  priorityFee,
  openReview,
}: {
  state: QuoteState
  choice?: TokenChoice
  wallet?: WalletState
  setPayAmount?: (amount: bigint) => void
  priorityFee?: PriorityFeeChoice
  openReview?: () => void
}) {
  const { pay, receive, payText, status } = state
  const price = priorityFee ? chosenPrice(priorityFee.state) : null
  const summary = summarize(state, price)
  const stale = summary !== null && status !== 'live'
  const connected = Boolean(wallet?.account)
  const sizing = wallet ? paySizing(wallet, state, price) : null
  return (
    <section
      aria-labelledby="swap-title"
      className="flex w-full flex-col gap-1.5 rounded-[26px] border border-transparent p-3.5 shadow-(--hero-shadow) [background:var(--hero)] md:p-4"
    >
      <div className="flex items-center justify-between gap-2 px-1 pb-2">
        <h1 id="swap-title" className="m-0 font-figure text-[22px] font-semibold tracking-[-.01em]">
          Swap
        </h1>
        <span className="flex items-center gap-2">
          <QuoteCountdown at={state.nextQuoteAt} idle={idleText(status)} />
          <SettingsButton state={state} priorityFee={priorityFee} />
        </span>
      </div>
      <div className="rounded-[20px] border border-line bg-well px-3.5 pt-3 pb-3.5">
        <div className="flex min-h-8 items-center justify-between gap-2 text-xs font-medium text-muted">
          <label htmlFor="pay-amount">You pay</label>
          {sizing && setPayAmount && (
            <PayBalance sizing={sizing} token={pay} setPayAmount={setPayAmount} />
          )}
        </div>
        <div className="mt-1.5 flex items-center gap-2.5">
          <Input
            id="pay-amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={payText}
            onValueChange={(value) => state.typePayAmount(value)}
            className="w-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 font-figure text-[30px] leading-[1.1] font-semibold tracking-[-.02em] text-text tabular-nums shadow-none outline-offset-4 placeholder:text-muted md:text-[38px]"
          />
          {choice ? (
            <TokenPicker side="pay" token={pay} choice={choice} />
          ) : (
            <TokenChip token={pay} />
          )}
        </div>
        <div className="mt-1.5 flex min-h-4 justify-between gap-2 text-xs">
          <span className="font-number text-muted">
            {summary?.usd.pay != null && formatUsd(summary.usd.pay)}
          </span>
          {sizing?.over && <span className="font-semibold text-neg">More than your balance</span>}
        </div>
      </div>
      <div className="relative z-[1] -my-[17px] flex justify-center">
        <Button
          aria-label="Swap the two tokens"
          onClick={() => state.flip()}
          className="grid size-11 place-items-center rounded-full border border-line-2 bg-solid text-accent-text shadow-[0_6px_16px_rgba(0,0,0,.5)]"
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="fill-none stroke-current stroke-[2.3]"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M8 4v16M4 16l4 4 4-4M16 20V4M12 8l4-4 4 4" />
          </svg>
        </Button>
      </div>
      <div className="rounded-[20px] border border-line bg-well px-3.5 pt-3 pb-3.5">
        <div className="flex min-h-8 items-center justify-between gap-2 text-xs font-medium text-muted">
          <span>You receive</span>
          {sizing && (
            <span>
              Balance{' '}
              <span className="font-number text-text">
                {formatUnits(sizing.receiveBalance, receive.decimals)}
              </span>
            </span>
          )}
        </div>
        <div className="mt-1.5 flex items-center gap-2.5">
          <output
            htmlFor="pay-amount"
            aria-live="polite"
            data-status={status}
            className="min-w-0 flex-1 truncate font-figure text-[30px] leading-[1.1] font-semibold tracking-[-.02em] tabular-nums data-[status=live]:text-text md:text-[38px] [&:not([data-status=live])]:text-muted"
          >
            {summary ? formatUnits(summary.receiveAmount, receive.decimals) : '—'}
          </output>
          {choice ? (
            <TokenPicker side="receive" token={receive} choice={choice} />
          ) : (
            <TokenChip token={receive} />
          )}
        </div>
        <div className="mt-1.5 min-h-4 font-number text-xs text-muted">
          {summary?.usd.receive != null && formatUsd(summary.usd.receive)}
        </div>
        <StatusNote state={state} />
      </div>
      {summary && <Rate state={state} summary={summary} />}
      {summary && <Details state={state} summary={summary} stale={stale} />}
      <PrimaryButton state={state} connected={connected} sizing={sizing} openReview={openReview} />
      {!connected && (
        <p className="mx-1.5 mt-1.5 mb-0 text-center text-xs leading-normal text-muted">
          Quotes and routes work without a wallet. Connect to see your balances, simulate and swap.
        </p>
      )}
    </section>
  )
}
