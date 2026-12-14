import { Button } from '@ui-sdk/react/button'
import { BASE_ETH, BASE_USDC, type BaseState } from '../flow/base.ts'
import { cn } from './cn.ts'
import { discOf } from './token-disc.ts'
import { formatUnits } from './format.ts'
import { TokenMark } from './TokenMark.tsx'
import { shortAddress } from './WalletPanel.tsx'

const BASE = discOf('BASE')

const buttonClass =
  'min-h-11 flex-none cursor-pointer rounded-[14px] border border-line bg-chip px-3.5 text-[13px] font-semibold text-text'

function subline({ status, balances }: BaseState): string {
  if (balances) return 'ETH and USDC'
  switch (status) {
    case 'finding':
    case 'loading':
      return 'Reading balances…'
    case 'asking':
      return 'Waiting for Phantom…'
    case 'refused':
      return 'Phantom didn’t share its Base address.'
    case 'unavailable':
      return 'Base RPC unavailable.'
    default:
      return 'Phantom is multichain: your ETH and USDC on Base.'
  }
}

/**
 * The Base panel (ADR 0016): the connected Phantom account's ETH and USDC on Base, read-only.
 * Shown only for Phantom or the Demo wallet; it never prompts without a press.
 */
export function BasePanel({ base: state }: { base: BaseState }) {
  const { status, address, balances } = state
  if (status === 'hidden') return null
  return (
    <section
      aria-labelledby="base-title"
      aria-busy={status === 'finding' || status === 'loading' || undefined}
      className="w-full rounded-[22px] border border-line p-4 shadow-(--card-shadow) backdrop-blur-[16px] [background:var(--card)]"
    >
      <div className="rounded-2xl border border-line bg-well px-3 py-[11px]">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="grid size-[34px] flex-none place-items-center rounded-full font-figure text-[15px] font-semibold shadow-(--disc-shadow)"
            style={{
              background: `radial-gradient(circle at 30% 20%, rgba(255,255,255,.5), rgba(255,255,255,0) 46%), linear-gradient(145deg, ${BASE.from}, ${BASE.to})`,
              color: BASE.ink,
            }}
          >
            B
          </span>
          <span className="min-w-0 flex-1">
            <h2 id="base-title" className="m-0 text-sm font-semibold">
              Base
            </h2>
            <span role="status" className="block text-xs text-muted">
              {subline(state)}
            </span>
          </span>
          {address && (
            <span className="flex-none text-right font-number text-xs text-muted">
              {shortAddress(address)}
            </span>
          )}
        </div>
        {balances && (
          <ul
            aria-label="Base balances"
            className="m-0 mt-2 flex list-none flex-col border-t border-dashed border-line p-0 pt-1"
          >
            {[
              { token: BASE_ETH, amount: balances.eth },
              { token: BASE_USDC, amount: balances.usdc },
            ].map(({ token, amount }) => (
              <li key={token.symbol} className="flex items-center gap-2.5 py-1.5 text-[13px]">
                <TokenMark token={token} />
                <span className="min-w-0 flex-1 truncate font-semibold">{token.symbol}</span>
                <span className="flex-none text-right font-number">
                  {formatUnits(amount, token.decimals)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {balances && (
          <p className="m-0 mt-2 border-t border-dashed border-line pt-2 font-number text-[11px] leading-[1.45] [overflow-wrap:anywhere] text-muted">
            ethers.js · getBalance + ERC-20 balanceOf · read-only
          </p>
        )}
      </div>
      {(status === 'ask' || status === 'asking' || status === 'refused') && (
        <Button
          onClick={() => state.show()}
          disabled={status === 'asking'}
          className={cn(buttonClass, 'mt-2.5 w-full disabled:cursor-default disabled:opacity-60')}
        >
          Show Base balances
        </Button>
      )}
      {status === 'unavailable' && (
        <Button onClick={() => state.retry()} className={cn(buttonClass, 'mt-2.5 w-full')}>
          Retry
        </Button>
      )}
    </section>
  )
}
