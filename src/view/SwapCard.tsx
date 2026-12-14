import type { QuoteState, Token } from '../flow/quote-loop.ts'
import { formatUnits } from './format.ts'

const DISC: Record<string, { from: string; to: string; ink: string; glyph: string }> = {
  SOL: { from: '#7463F7', to: '#2F36B8', ink: '#FFFFFF', glyph: 'S' },
  USDC: { from: '#1F74DB', to: '#123FA6', ink: '#FFFFFF', glyph: '$' },
}

function TokenMark({ token }: { token: Token }) {
  const disc = DISC[token.symbol] ?? { from: '#7463F7', to: '#2F36B8', ink: '#FFFFFF', glyph: '' }
  return (
    <span
      aria-hidden="true"
      className="grid size-8 place-items-center rounded-full font-figure text-[15px] font-semibold shadow-(--disc-shadow)"
      style={{
        background: `radial-gradient(circle at 30% 20%, rgba(255,255,255,.5), rgba(255,255,255,0) 46%), linear-gradient(145deg, ${disc.from}, ${disc.to})`,
        color: disc.ink,
      }}
    >
      {disc.glyph || token.symbol.slice(0, 1)}
    </span>
  )
}

function TokenChip({ token }: { token: Token }) {
  return (
    <span className="flex h-[46px] flex-none items-center gap-2 rounded-[23px] border border-line-2 bg-tok ps-[7px] pe-3 text-base font-semibold shadow-(--tok-shadow)">
      <TokenMark token={token} />
      {token.symbol}
    </span>
  )
}

const trimZeros = (text: string) => (text.includes('.') ? text.replace(/\.?0+$/, '') : text)

const STATUS: Record<QuoteState['status'], string | null> = {
  loading: 'Getting a quote…',
  live: null,
  paused: 'Quotes paused by Jupiter’s rate limit, retrying shortly',
  stale: 'This quote is out of date, retrying',
  'no-route': 'No route for this pair or size',
}

/** The swap card, drawn from the Quote loop's state. */
export function SwapCard({ state }: { state: QuoteState }) {
  const { pay, receive, payAmount, quote, status } = state
  const receiveText = quote ? formatUnits(quote.outAmount, receive.decimals) : '—'
  const note = status === 'stale' && !quote ? 'Can’t reach Jupiter, retrying' : STATUS[status]
  return (
    <section
      aria-labelledby="swap-title"
      className="flex w-full flex-col gap-1.5 rounded-[26px] border border-transparent p-3.5 shadow-(--hero-shadow) [background:var(--hero)] md:p-4"
    >
      <div className="flex items-center justify-between px-1 pb-2">
        <h1 id="swap-title" className="m-0 font-figure text-[22px] font-semibold tracking-[-.01em]">
          Swap
        </h1>
      </div>
      <div className="rounded-[20px] border border-line bg-well px-3.5 pt-3 pb-3.5">
        <div className="flex min-h-8 items-center text-xs font-medium text-muted">You pay</div>
        <div className="mt-1.5 flex items-center gap-2.5">
          <span className="min-w-0 flex-1 font-figure text-[30px] leading-[1.1] font-semibold tracking-[-.02em] tabular-nums md:text-[38px]">
            {trimZeros(formatUnits(payAmount, pay.decimals))}
          </span>
          <TokenChip token={pay} />
        </div>
      </div>
      <div className="rounded-[20px] border border-line bg-well px-3.5 pt-3 pb-3.5">
        <div className="flex min-h-8 items-center text-xs font-medium text-muted">You receive</div>
        <div className="mt-1.5 flex items-center gap-2.5">
          <output
            aria-live="polite"
            data-status={status}
            className="min-w-0 flex-1 truncate font-figure text-[30px] leading-[1.1] font-semibold tracking-[-.02em] tabular-nums data-[status=paused]:text-muted data-[status=stale]:text-muted md:text-[38px]"
          >
            {receiveText}
          </output>
          <TokenChip token={receive} />
        </div>
        {note && <p className="m-0 mt-1.5 text-xs text-muted">{note}</p>}
      </div>
      {quote && (
        <dl className="m-0 mb-2 grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-[9px] rounded-2xl border border-line px-3.5 py-3 text-[13px]">
          <dt className="text-muted">Minimum received</dt>
          <dd className="m-0 text-right font-number">
            {formatUnits(quote.otherAmountThreshold, receive.decimals)} {receive.symbol}
          </dd>
          <dt className="text-muted">Slippage limit</dt>
          <dd className="m-0 text-right font-number">{quote.slippageBps / 100}%</dd>
        </dl>
      )}
      <p className="mx-1.5 mt-1.5 mb-0 text-center text-xs leading-normal text-muted">
        Quotes and routes work without a wallet. Connect to see your balances, simulate and swap.
      </p>
    </section>
  )
}
