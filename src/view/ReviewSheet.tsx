import { Button } from '@ui-sdk/react/button'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@ui-sdk/react/collapsible'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'
import type { StoreApi } from 'zustand'
import { useStore } from 'zustand'
import { DEMO_OUTCOMES, type DemoOutcome, type DemoOutcomeState } from '../flow/demo-outcome.ts'
import type { Token } from '../flow/quote-loop.ts'
import {
  canSign,
  minimumFell,
  SIGNED_STATUSES,
  type AuthorityChange,
  type ReviewState,
  type SimulationFailure,
} from '../flow/review.ts'
import { cn } from './cn.ts'
import { formatSol, formatUnits, shortSignature, solscanTx } from './format.ts'
import { TokenMark } from './TokenMark.tsx'

const SOL_MINT = 'So11111111111111111111111111111111111111112'
const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`
const MINUS = '−'

function tokenFor(mint: string, state: ReviewState): Token | null {
  if (state.pay?.mint === mint) return state.pay
  if (state.receive?.mint === mint) return state.receive
  return null
}

function signedUnits(amount: bigint, decimals: number): string {
  const sign = amount < 0n ? MINUS : '+'
  return `${sign}${formatUnits(amount < 0n ? -amount : amount, decimals)}`
}

function signedSol(lamports: bigint): string {
  const sign = lamports < 0n ? MINUS : lamports > 0n ? '+' : ''
  return `${sign}${formatSol(lamports < 0n ? -lamports : lamports)}`
}

function failureText(failure: SimulationFailure, state: ReviewState): string {
  switch (failure.kind) {
    case 'minimum-not-met':
      return `The price moved past your Slippage limit, so you would get less than the Minimum received. Nothing was sent. Try again, or raise the Slippage limit in Settings.`
    case 'not-enough-sol':
      return 'Not enough SOL for this swap and its fees and Rent. Lower the amount, or add SOL.'
    case 'not-enough-token':
      return `Not enough ${state.pay?.symbol ?? 'tokens'} in your wallet for this amount.`
    case 'expired-blockhash':
      return 'The transaction expired before it was checked. A new one is being built.'
    case 'other':
      return 'The simulation failed, so this swap would fail too. The program log says why.'
  }
}

function authorityText(change: AuthorityChange, state: ReviewState): string {
  const symbol =
    change.kind === 'program' ? 'SOL' : (tokenFor(change.mint, state)?.symbol ?? short(change.mint))
  switch (change.kind) {
    case 'owner':
      return `Your ${symbol} account would belong to ${short(change.to)}`
    case 'delegate':
      return change.to
        ? `${short(change.to)} could spend your ${symbol} without asking`
        : `The spender of your ${symbol} account is removed`
    case 'close-authority':
      return change.to
        ? `${short(change.to)} could close your ${symbol} account and take its Rent`
        : `The close authority of your ${symbol} account is removed`
    case 'program':
      return `Your wallet account would be handed to the program ${short(change.to)}`
  }
}

type StepTone = 'done' | 'active' | 'waiting' | 'bad'

const STEP_ICON: Record<StepTone, string> = {
  done: 'M5 12.5l4.5 4.5L19 7.5',
  active: 'M12 7v5l3 2',
  waiting: 'M12 12h.01',
  bad: 'M12 7v6M12 17h.01',
}

const STEP_TONE: Record<StepTone, string> = {
  done: 'bg-pos-bg text-pos',
  active: 'bg-accent-soft text-accent-text',
  waiting: 'bg-chip text-muted',
  bad: 'bg-warn/16 text-warn',
}

function Step({ tone, text, sub }: { tone: StepTone; text: string; sub: string }) {
  return (
    <li className="flex items-start gap-2.5 text-[13px] leading-[1.45]">
      <span
        aria-hidden="true"
        className={cn('grid size-6 flex-none place-items-center rounded-full', STEP_TONE[tone])}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          className="fill-none stroke-current stroke-3"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={STEP_ICON[tone]} />
        </svg>
      </span>
      <span className="min-w-0">
        <span className="block font-medium">{text}</span>
        <span className="block font-number text-[11.5px] [overflow-wrap:anywhere] text-muted">
          {sub}
        </span>
      </span>
    </li>
  )
}

function Steps({ state, demo }: { state: ReviewState; demo: boolean }) {
  const { status, built, simulation, changes, nothingElse, failure, pay } = state
  const building = status === 'building'
  const tables = built ? Object.keys(built.quote.addressesByLookupTableAddress).length : 0
  const signed = SIGNED_STATUSES.includes(status)
  const checked = status === 'ready' || signed
  const simulated = simulation !== null && (checked || status === 'failed')
  const simulatedSub = simulation
    ? `${failure ? 'failed' : 'ok'} · ${simulation.unitsConsumed?.toLocaleString('en-US') ?? '—'} compute units · slot ${simulation.slot?.toLocaleString('en-US') ?? '—'}`
    : ''
  return (
    <div>
      <h3 className="m-0 mb-2.5 text-base font-semibold">Checked before you sign</h3>
      <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
        <Step
          tone={built ? 'done' : building ? 'active' : 'waiting'}
          text={
            demo
              ? 'Built a demo transaction from the Quote'
              : 'Built the swap transaction for your wallet'
          }
          sub={
            built
              ? demo
                ? 'derived from the Quote · Jupiter /build · nothing goes on-chain'
                : `Jupiter /build · v0 transaction, ${tables} lookup table${tables === 1 ? '' : 's'}`
              : building
                ? 'working…'
                : 'waiting'
          }
        />
        <Step
          tone={
            simulated ? (failure ? 'bad' : 'done') : status === 'simulating' ? 'active' : 'waiting'
          }
          text={
            demo
              ? 'Derived the Simulation from the Quote'
              : 'Simulated it on mainnet with simulateTransaction'
          }
          sub={
            simulated
              ? demo
                ? `not a mainnet Simulation · ${simulatedSub}`
                : simulatedSub
              : status === 'simulating'
                ? 'working…'
                : 'waiting'
          }
        />
        {checked && changes && nothingElse && (
          <Step
            tone="done"
            text="Nothing else leaves your wallet"
            sub={`only ${pay?.symbol ?? ''} and the fees; no Authority change`}
          />
        )}
        {checked && changes && !nothingElse && (
          <Step
            tone="bad"
            text="Something else changes in your wallet"
            sub="read the changes below before you sign"
          />
        )}
      </ol>
    </div>
  )
}

function Row({
  label,
  value,
  tone,
  part = false,
}: {
  label: string
  value: string
  tone?: 'pos' | 'neg'
  /** A part of the SOL change above it, set in and muted. */
  part?: boolean
}) {
  return (
    <div
      className={cn(
        'flex justify-between gap-3 py-[3px] font-number text-[13px]',
        part && 'ps-4 text-muted',
      )}
    >
      <dt className="m-0">{label}</dt>
      <dd
        className={cn(
          'm-0 font-medium',
          tone === 'pos' && 'text-pos',
          tone === 'neg' && 'text-neg',
        )}
      >
        {value}
      </dd>
    </div>
  )
}

function Changes({ state, demo }: { state: ReviewState; demo: boolean }) {
  const { changes } = state
  if (!changes) return null
  const { sol } = changes
  const fee = (label: string, lamports: bigint) =>
    lamports === 0n ? null : <Row key={label} label={label} value={signedSol(-lamports)} part />
  return (
    <section
      aria-labelledby="balance-changes"
      className="rounded-2xl border border-line bg-well px-3.5 py-3"
    >
      <h3 id="balance-changes" className="m-0 mb-1.5 text-xs font-normal text-muted">
        {demo ? 'Balance changes, derived from the Quote' : 'Simulated balance changes'}
      </h3>
      <dl className="m-0">
        <Row label="SOL" value={signedSol(sol.change)} tone={sol.change < 0n ? 'neg' : 'pos'} />
        {/* A <dl> holds only <dt>/<dd> groups, so the SOL change's parts are rows of their own. */}
        {sol.swap !== 0n && <Row label="Swap" value={signedSol(sol.swap)} part />}
        {fee('Network fee', sol.networkFee)}
        {fee('Priority fee', sol.priorityFee)}
        {sol.rent !== 0n &&
          (sol.rent > 0n ? (
            <Row label="Rent (new token account)" value={signedSol(-sol.rent)} part />
          ) : (
            <Row label="Rent returned" value={signedSol(-sol.rent)} part />
          ))}
        {changes.tokens.map((t) => {
          const token = tokenFor(t.mint, state)
          const symbol =
            t.mint === SOL_MINT ? 'Wrapped SOL' : (token?.symbol ?? `${short(t.mint)} (base units)`)
          return (
            <Row
              key={t.address}
              label={t.opened ? `${symbol} (new account)` : symbol}
              value={signedUnits(t.change, t.mint === SOL_MINT ? 9 : (token?.decimals ?? 0))}
              tone={t.change < 0n ? 'neg' : 'pos'}
            />
          )
        })}
      </dl>
      {changes.authority.length > 0 && (
        <div role="alert" className="mt-2.5 border-t border-line pt-2.5">
          <p className="m-0 mb-1 text-[13px] font-semibold text-warn">Authority change</p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px] leading-normal">
            {changes.authority.map((change) => (
              <li key={`${change.kind}:${change.address}`}>{authorityText(change, state)}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function Failure({ state }: { state: ReviewState }) {
  const { failure, simulation } = state
  if (!failure) return null
  return (
    <div role="alert" className="rounded-2xl border border-line bg-well px-3.5 py-3 text-[13px]">
      <p className="m-0 font-semibold text-neg">This swap would fail</p>
      <p className="m-0 mt-1 leading-normal">{failureText(failure, state)}</p>
      {simulation && simulation.logs.length > 0 && (
        <Collapsible className="mt-2">
          <CollapsibleTrigger className="min-h-11 cursor-pointer border-0 bg-transparent p-0 text-[13px] font-semibold text-accent-text">
            Program log
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <pre className="m-0 max-h-48 overflow-auto rounded-xl bg-chip p-2.5 font-number text-[11px] leading-normal whitespace-pre-wrap text-text-2">
              {simulation.logs.join('\n')}
            </pre>
          </CollapsiblePanel>
        </Collapsible>
      )}
    </div>
  )
}

function Notes({ state }: { state: ReviewState }) {
  const { status, problem, pay, receive, refusedMint } = state
  const unverified = [pay, receive].filter((t): t is Token => Boolean(t?.unverified))
  const refused = refusedMint ? tokenFor(refusedMint, state) : null
  return (
    <>
      {unverified.map((token) => (
        <p
          key={token.mint}
          role="note"
          className="m-0 rounded-2xl border border-line bg-well px-3.5 py-3 text-[13px] leading-normal"
        >
          <span className="font-semibold text-warn">Unverified token. </span>
          Jupiter hasn’t verified {token.symbol} ({short(token.mint)}). Check it is the token you
          mean before you sign.
        </p>
      ))}
      {status === 'refused' && (
        <p
          role="alert"
          className="m-0 rounded-2xl border border-line bg-well px-3.5 py-3 text-[13px]"
        >
          <span className="font-semibold text-warn">Can’t review this swap. </span>
          {refused?.symbol ?? (refusedMint && short(refusedMint))} charges a fee on every transfer,
          so its Minimum received would be wrong. Routescope quotes it, but won’t ask you to sign
          it.
        </p>
      )}
      {status === 'unavailable' && (
        <p role="status" className="m-0 text-[13px] text-muted">
          {problem === 'rpc'
            ? 'RPC unavailable: can’t check the transaction right now. Retrying…'
            : problem === 'build'
              ? 'Couldn’t build the transaction. Retrying…'
              : problem === 'no-route'
                ? 'No route for this pair or size right now. Retrying…'
                : 'Can’t reach Jupiter for a new quote. Retrying…'}
        </p>
      )}
      {status === 'paused' && (
        <p role="status" className="m-0 text-[13px] text-muted">
          The quote stopped refreshing. Refresh it to check the swap again before you sign.
        </p>
      )}
    </>
  )
}

function Solscan({ signature, demo }: { signature: string; demo: boolean }) {
  if (demo)
    return (
      <span className="text-[13px]">
        Signature <span className="font-number">{shortSignature(signature)}</span> · Demo: no
        transaction on-chain
      </span>
    )
  return (
    <span className="text-[13px]">
      Signature <span className="font-number">{shortSignature(signature)}</span> ·{' '}
      <a
        href={solscanTx(signature)}
        target="_blank"
        rel="noreferrer"
        className="font-semibold text-accent-text"
      >
        View on Solscan
      </a>
    </span>
  )
}

/** What happened to the Swap once "Sign in wallet" was pressed (ADR 0003). */
function Outcome({ state, demo }: { state: ReviewState; demo: boolean }) {
  const { status, sent, walletError } = state
  if (status === 'confirmed' && sent)
    return (
      <div
        role="status"
        className="flex items-start gap-3 rounded-2xl border border-pos-line bg-pos-bg p-3.5"
      >
        <span
          aria-hidden="true"
          className="grid size-7 flex-none place-items-center rounded-full bg-pos text-pos-ink"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            className="fill-none stroke-current stroke-[3.2]"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="font-semibold text-pos">
            Swap confirmed in slot {sent.slot?.toLocaleString('en-US')}
          </span>
          <Solscan signature={sent.signature} demo={demo} />
        </span>
      </div>
    )
  const notice = (title: string, body: string, signature?: string) => (
    <div role="alert" className="rounded-2xl border border-line bg-well px-3.5 py-3 text-[13px]">
      <p className="m-0 font-semibold text-warn">{title}</p>
      <p className="m-0 mt-1 leading-normal">{body}</p>
      {signature && (
        <p className="m-0 mt-1">
          <Solscan signature={signature} demo={demo} />
        </p>
      )}
    </div>
  )
  switch (status) {
    case 'rejected':
      return notice('You rejected the swap in your wallet', 'Nothing was sent.')
    case 'not-sent':
      return notice(
        'Your wallet didn’t send the swap',
        `${walletError ?? 'It gave no reason'}. Nothing was sent.`,
      )
    case 'expired':
      return notice(
        'The swap expired',
        'It didn’t land before its blockhash stopped being valid, so nothing left your wallet. Refresh the quote to try again.',
      )
    case 'landed-failed':
      return notice(
        'The swap failed on-chain',
        `It landed in slot ${sent?.slot?.toLocaleString('en-US') ?? '—'} but failed, so only the fees were paid.`,
        sent?.signature,
      )
    default:
      return null
  }
}

const OUTCOME_NAMES: Record<DemoOutcome, string> = {
  success: 'Success',
  'minimum-not-met': 'Minimum received not met',
  rejected: 'Rejected in wallet',
  expired: 'Expired',
}

/** The Demo outcome control (ADR 0009): what the next demo Swap does. */
function DemoOutcomeControl({
  control,
  status,
}: {
  control: StoreApi<DemoOutcomeState>
  status: ReviewState['status']
}) {
  const { outcome, choose } = useStore(control)
  const busy = status === 'signing' || status === 'sending'
  return (
    <div>
      <div id="demo-outcome-label" className="mb-2 text-[13px] font-semibold">
        Demo outcome
      </div>
      <SegmentedControl
        aria-labelledby="demo-outcome-label"
        aria-describedby="demo-outcome-help"
        value={outcome}
        onValueChange={(value) => choose(value as DemoOutcome)}
        className="grid grid-cols-4 gap-0.5 rounded-[18px] border border-line bg-well p-[3px]"
      >
        <SegmentedControlIndicator className="rounded-[15px] border-line-2 bg-chip not-data-visible:hidden" />
        {DEMO_OUTCOMES.map((value) => (
          <SegmentedControlItem
            key={value}
            value={value}
            disabled={busy}
            className="min-h-12 min-w-0 rounded-[15px] border-0 bg-transparent px-1 text-[12px] leading-tight whitespace-normal font-semibold text-muted data-checked:text-text data-disabled:opacity-60"
          >
            {OUTCOME_NAMES[value]}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <p id="demo-outcome-help" className="mx-0.5 mt-1.5 mb-0 text-xs leading-normal text-muted">
        What the next demo swap does. Nothing is signed or sent.
      </p>
    </div>
  )
}

function MainButton({ state }: { state: ReviewState }) {
  const on =
    'h-14 rounded-[18px] border-0 text-[17px] font-semibold text-accent-ink shadow-(--mark-glow) [background:var(--accent-grad)]'
  const off = 'h-14 rounded-[18px] border-0 bg-chip text-[17px] font-semibold text-muted'
  if (state.status === 'confirmed')
    return (
      <Button onClick={state.close} className={on}>
        Done
      </Button>
    )
  if (
    state.status === 'rejected' ||
    state.status === 'not-sent' ||
    state.status === 'expired' ||
    state.status === 'landed-failed'
  )
    return (
      <Button onClick={state.refresh} className={on}>
        Refresh quote
      </Button>
    )
  if (state.status === 'paused')
    return (
      <Button onClick={state.refresh} className={on}>
        Refresh quote
      </Button>
    )
  if (state.status === 'ready' && minimumFell(state))
    return (
      <Button onClick={state.accept} className={on}>
        Accept updated quote
      </Button>
    )
  if (canSign(state))
    return (
      <Button onClick={state.sign} className={on}>
        Sign in wallet
      </Button>
    )
  const label =
    state.status === 'signing'
      ? 'Waiting for your wallet…'
      : state.status === 'sending'
        ? 'Sending, confirming…'
        : state.status === 'failed'
          ? 'Can’t sign: the swap would fail'
          : state.status === 'refused'
            ? 'Can’t review this token'
            : 'Checking…'
  return (
    <Button disabled className={off}>
      {label}
    </Button>
  )
}

function Amounts({ state }: { state: ReviewState }) {
  const { pay, receive, quote, updated } = state
  if (!pay || !receive) return null
  const fell = minimumFell(state)
  return (
    <div className="relative flex flex-col rounded-[20px] border border-line bg-well">
      <div className="flex items-center gap-3 p-3.5">
        <TokenMark token={pay} />
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-muted">You pay</span>
          <span className="block font-figure text-[22px] font-semibold tracking-[-.01em] [overflow-wrap:anywhere] tabular-nums">
            {quote ? `${formatUnits(quote.inAmount, pay.decimals)} ${pay.symbol}` : '—'}
          </span>
        </span>
      </div>
      <div aria-hidden="true" className="mx-3.5 h-px bg-line" />
      <div className="flex items-center gap-3 p-3.5">
        <TokenMark token={receive} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-xs text-muted">
            You receive
            {updated && (
              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-text">
                Updated quote
              </span>
            )}
          </span>
          <span className="block font-figure text-[22px] font-semibold tracking-[-.01em] [overflow-wrap:anywhere] tabular-nums">
            {quote ? `≈ ${formatUnits(quote.outAmount, receive.decimals)} ${receive.symbol}` : '—'}
          </span>
          {quote && (
            <span
              className={cn('mt-0.5 block font-number text-xs text-muted', fell && 'text-warn')}
            >
              at least {formatUnits(quote.otherAmountThreshold, receive.decimals, 'down')}{' '}
              {receive.symbol}
              {fell && ', lower than before'}
            </span>
          )}
        </span>
      </div>
    </div>
  )
}

/** The Review sheet (ADR 0010): a dialog on desktop, a bottom sheet on phones. Loaded on open. */
export default function ReviewSheet({
  review,
  demoOutcome = null,
}: {
  review: StoreApi<ReviewState>
  /** The Demo outcome control: present only in demo, where checks are derived from the Quote. */
  demoOutcome?: StoreApi<DemoOutcomeState> | null
}) {
  const state = useStore(review)
  const demo = demoOutcome !== null
  return (
    <Dialog
      open={state.status !== 'closed'}
      onOpenChange={(open) => {
        if (!open) state.close()
      }}
    >
      <DialogContent className="top-auto *:shrink-0 bottom-0 m-0 flex max-h-full w-full max-w-none flex-col gap-3.5 overflow-y-auto rounded-t-[26px] border border-transparent p-4 pb-5 text-text shadow-(--hero-shadow) [background:var(--hero)] backdrop:bg-[rgb(3_4_8/0.72)] md:top-0 md:m-auto md:h-fit md:max-h-[calc(100%-48px)] md:w-[460px] md:rounded-[26px] md:p-5">
        <div className="flex items-center justify-between">
          <DialogTitle className="m-0 font-figure text-[22px] font-semibold tracking-[-.01em]">
            {state.status === 'confirmed' ? 'Swap done' : 'Review swap'}
          </DialogTitle>
          <DialogClose
            aria-label="Close"
            disabled={state.status === 'signing'}
            className="grid size-11 flex-none place-items-center rounded-full border border-line bg-chip text-text disabled:opacity-60"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="fill-none stroke-current stroke-[2.2]"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </DialogClose>
        </div>
        <Amounts state={state} />
        <Notes state={state} />
        {state.status !== 'refused' && <Steps state={state} demo={demo} />}
        <Failure state={state} />
        {/* Only Balance changes from the Simulation of what is signed now, never an older one. */}
        {(state.status === 'ready' || SIGNED_STATUSES.includes(state.status)) && (
          <Changes state={state} demo={demo} />
        )}
        <Outcome state={state} demo={demo} />
        {demoOutcome && <DemoOutcomeControl control={demoOutcome} status={state.status} />}
        <MainButton state={state} />
        <p className="m-0 text-center text-xs leading-normal text-muted">
          {demo
            ? 'Demo: nothing is signed or sent on-chain.'
            : 'Your wallet may add to this transaction before it signs.'}
        </p>
      </DialogContent>
    </Dialog>
  )
}
