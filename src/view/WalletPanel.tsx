import { Button } from '@ui-sdk/react/button'
import type { ReactNode } from 'react'
import type { QuoteState } from '../flow/quote-loop.ts'
import type { WalletState } from '../flow/wallet.ts'
import { walletSummary } from '../flow/wallet-summary.ts'
import { formatUnits, formatUsd } from './format.ts'
import { TokenMark } from './TokenMark.tsx'

export const shortAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`

/**
 * The connected wallet: its USD total and its SOL and token balances, read through the proxy.
 * `children` go last, under the balances: Recent swaps.
 */
export function WalletPanel({
  wallet,
  quotes,
  children,
}: {
  wallet: WalletState
  /** Only the prices, for the USD total. */
  quotes: Pick<QuoteState, 'prices'>
  children?: ReactNode
}) {
  const { account, balances } = wallet
  if (!account) return null
  const summary = balances.holdings ? walletSummary(balances.holdings, quotes) : null
  return (
    <section
      aria-labelledby="wallet-title"
      aria-busy={balances.status === 'loading' || undefined}
      className="w-full rounded-[22px] border border-line p-4 shadow-(--card-shadow) backdrop-blur-[16px] [background:var(--card)]"
    >
      <div className="flex items-baseline justify-between px-0.5">
        <h2 id="wallet-title" className="m-0 font-figure text-[17px] font-semibold">
          Wallet
        </h2>
        <span className="font-figure text-2xl font-semibold tracking-[-.02em]">
          {summary?.usd != null ? formatUsd(summary.usd) : '—'}
        </span>
      </div>
      <div className="mt-3 rounded-2xl border border-line bg-well px-3 py-[11px]">
        <div className="flex items-center gap-2.5">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">Solana</span>
            <span className="block text-xs text-muted">
              {summary
                ? `${summary.tokenCount} ${summary.tokenCount === 1 ? 'token' : 'tokens'} and SOL`
                : balances.status === 'loading'
                  ? 'Reading balances…'
                  : 'No balances'}
            </span>
          </span>
          <span className="flex-none text-right">
            <span className="block font-number text-xs text-muted">
              {shortAddress(account.address)}
            </span>
            <span className="block text-xs text-muted">{account.wallet}</span>
          </span>
        </div>
        {summary && (
          <ul
            aria-label="Balances"
            className="m-0 mt-2 flex list-none flex-col border-t border-dashed border-line p-0 pt-1"
          >
            {summary.holdings.map(({ token, amount, usd }) => (
              <li key={token.mint} className="flex items-center gap-2.5 py-1.5 text-[13px]">
                <TokenMark token={token} />
                <span className="min-w-0 flex-1 truncate font-semibold">{token.symbol}</span>
                <span className="flex-none text-right font-number">
                  <span className="block">{formatUnits(amount, token.decimals)}</span>
                  <span className="block text-xs text-muted">
                    {usd === null ? 'No price' : formatUsd(usd)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {balances.status === 'unavailable' && (
        <div
          role="status"
          className="mt-2.5 flex items-center justify-between gap-2 rounded-2xl border border-warn px-3 py-2 text-[13px]"
        >
          <span>
            <span className="font-semibold text-warn">RPC unavailable.</span>{' '}
            <span className="text-muted">
              {summary ? 'These balances may be old.' : 'Balances can’t be read right now.'}
            </span>
          </span>
          <Button
            onClick={() => wallet.refreshBalances()}
            className="min-h-11 flex-none rounded-[14px] border border-line bg-chip px-3.5 text-[13px] font-semibold text-text"
          >
            Retry
          </Button>
        </div>
      )}
      {summary && summary.unpriced > 0 && (
        <p className="m-0 mt-2 px-0.5 text-xs text-muted">
          The total leaves out {summary.unpriced} {summary.unpriced === 1 ? 'token' : 'tokens'}{' '}
          without a price.
        </p>
      )}
      {children}
    </section>
  )
}
