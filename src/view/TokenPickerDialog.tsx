import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandStatus,
} from '@ui-sdk/react/command'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import type { RefObject } from 'react'
import type { StoreApi } from 'zustand'
import { useStore } from 'zustand'
import type { Side, Token } from '../flow/quote-loop.ts'
import type { TokenPickerState } from '../flow/token-picker.ts'
import type { WalletState } from '../flow/wallet.ts'
import { balanceByMint } from '../flow/wallet-summary.ts'
import { formatUnits } from './format.ts'
import { TokenMark } from './TokenMark.tsx'
import type { TokenChoice } from './TokenPicker.tsx'

const TITLE: Record<Side, string> = { pay: 'You pay with', receive: 'You receive' }

const STATUS: Record<TokenPickerState['status'], string | null> = {
  idle: null,
  waiting: 'Searching Jupiter…',
  searching: 'Searching Jupiter…',
  done: null,
  paused: 'Search paused by Jupiter’s rate limit, retrying shortly',
  failed: 'Can’t reach Jupiter’s token search. Listed tokens still work.',
}

const short = (mint: string) => `${mint.slice(0, 4)}…${mint.slice(-4)}`

function Tag({ tone, children }: { tone: 'warn' | 'muted'; children: string }) {
  return (
    <span
      data-tone={tone}
      className="inline-flex items-center gap-1 rounded-full border border-line-2 px-1.5 text-[11px] leading-[18px] font-medium text-muted data-[tone=warn]:border-warn data-[tone=warn]:text-warn"
    >
      {tone === 'warn' && (
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="size-3 fill-none stroke-current stroke-[2.4]"
        >
          <path d="M12 4l9 16H3zM12 10v4M12 17h.01" />
        </svg>
      )}
      {children}
    </span>
  )
}

function RowBalance({ wallet, token }: { wallet: StoreApi<WalletState>; token: Token }) {
  const holdings = useStore(wallet, (s) => s.balances.holdings)
  const amount = balanceByMint(holdings, token.mint)
  if (!amount) return null
  return (
    <span className="flex-none text-right font-number text-[13px]">
      <span className="sr-only">Balance </span>
      {formatUnits(amount, token.decimals)}
    </span>
  )
}

function TokenRow({
  token,
  current,
  wallet,
}: {
  token: Token
  current: boolean
  wallet?: StoreApi<WalletState>
}) {
  return (
    <CommandItem
      value={token.mint}
      label={`${token.symbol} ${token.name}`}
      aria-current={current || undefined}
      className="flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border border-transparent py-2 ps-2.5 pe-3 aria-[current]:border-accent data-highlighted:bg-chip"
    >
      <TokenMark token={token} size="lg" />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[15px] font-semibold">
            {token.symbol} <span className="text-[13px] font-normal text-muted">{token.name}</span>
          </span>
          {token.unverified && <Tag tone="warn">Unverified</Tag>}
          {token.token2022 && <Tag tone="muted">Token-2022</Tag>}
        </span>
        <span className="block font-number text-[11px] text-muted">{short(token.mint)}</span>
      </span>
      {wallet && <RowBalance wallet={wallet} token={token} />}
    </CommandItem>
  )
}

function TokenSearch({
  side,
  current,
  choice,
  onChosen,
}: {
  side: Side
  current: Token
  choice: TokenChoice
  onChosen(): void
}) {
  const { query, listed, found, status } = useStore(choice.tokens.store)
  const note = STATUS[status]
  return (
    <Command
      filter={false}
      query={query}
      onQueryChange={(next) => choice.tokens.setQuery(next)}
      status={status === 'searching' || status === 'waiting' ? 'loading' : 'idle'}
      onAction={(mint) => {
        const token = listed.find((t) => t.mint === mint) ?? found.find((t) => t.mint === mint)
        if (!token) return
        choice.choose(side, token)
        onChosen()
      }}
      className="flex w-full flex-col overflow-visible rounded-none border-0 bg-transparent"
    >
      <div className="mb-2 flex flex-col gap-1.5">
        <label id={`token-search-${side}`} className="text-xs text-muted">
          Search tokens by name, or paste a mint address
        </label>
        <div className="relative flex items-center">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute start-3.5 flex text-muted"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="size-[18px] fill-none stroke-current stroke-[2.2]"
            >
              <circle cx="11" cy="11" r="6.5" />
              <path d="M16 16l4.5 4.5" />
            </svg>
          </span>
          <CommandInput
            aria-labelledby={`token-search-${side}`}
            autoComplete="off"
            spellCheck={false}
            className="h-12 w-full rounded-2xl border border-field-line bg-well ps-[42px] pe-3.5 text-[15px] text-text"
          />
        </div>
      </div>
      <CommandStatus className="px-1 pb-1 text-xs text-muted">{note}</CommandStatus>
      <CommandEmpty className="px-1 pb-1 text-[13px] text-muted">
        {(state) =>
          state.empty && !state.loading && status !== 'failed'
            ? `No token matches “${state.query.trim()}”.`
            : null
        }
      </CommandEmpty>
      <CommandList className="flex max-h-[min(420px,55dvh)] flex-col gap-0.5 overflow-y-auto p-0">
        {listed.length > 0 && (
          <CommandGroup className="flex flex-col gap-0.5">
            <CommandGroupLabel className="sr-only">Listed tokens</CommandGroupLabel>
            {listed.map((token) => (
              <TokenRow
                key={token.mint}
                token={token}
                current={token.mint === current.mint}
                wallet={choice.wallet}
              />
            ))}
          </CommandGroup>
        )}
        {found.length > 0 && (
          <CommandGroup className="flex flex-col gap-0.5">
            <CommandGroupLabel className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted">
              From Jupiter
            </CommandGroupLabel>
            {found.map((token) => (
              <TokenRow
                key={token.mint}
                token={token}
                current={token.mint === current.mint}
                wallet={choice.wallet}
              />
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  )
}

/** The token picker dialog, loaded on first use so Dialog and Command stay out of the first load. */
export default function TokenPickerDialog({
  side,
  token,
  choice,
  open,
  onClose,
  chip,
}: {
  side: Side
  token: Token
  choice: TokenChoice
  open: boolean
  onClose(): void
  chip: RefObject<HTMLButtonElement | null>
}) {
  const close = () => {
    choice.tokens.clear()
    onClose()
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()} presentation="auto">
      <DialogBackdrop className="bg-scrim backdrop-blur-md" />
      <DialogContent
        initialFocus='[data-slot="command-input"]'
        finalFocus={() => chip.current}
        className="w-[min(440px,calc(100%-2rem))] gap-3.5 rounded-[26px] border-transparent p-[18px] shadow-(--hero-shadow) [background:var(--hero)] data-[presentation=sheet]:w-full"
      >
        <div className="flex items-center justify-between">
          <DialogTitle className="m-0 font-figure text-[22px] font-semibold tracking-[-.01em]">
            {TITLE[side]}
          </DialogTitle>
          <DialogClose
            aria-label="Close"
            className="grid size-11 flex-none cursor-pointer place-items-center rounded-full border border-line bg-chip text-text"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="size-4 fill-none stroke-current stroke-[2.2]"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </DialogClose>
        </div>
        <TokenSearch side={side} current={token} choice={choice} onChosen={close} />
      </DialogContent>
    </Dialog>
  )
}
