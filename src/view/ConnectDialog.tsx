import { Button } from '@ui-sdk/react/button'
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@ui-sdk/react/dialog'
import type { StoreApi } from 'zustand'
import { useStore } from 'zustand'
import type { ConnectProblem, WalletState } from '../flow/wallet.ts'
import type { DemoControl } from './demo.ts'
import { isPhone, phantomBrowseLink } from './phantom.ts'

const PHANTOM_DOWNLOAD = 'https://phantom.com/download'

function problemText({ kind, wallet }: ConnectProblem): string {
  switch (kind) {
    case 'rejected':
      return `You cancelled the connection in ${wallet}. Nothing was shared.`
    case 'no-account':
      return `${wallet} has no Solana account to connect. Add one in ${wallet}, then try again.`
    case 'not-found':
      return `${wallet} is no longer available in this browser.`
    case 'failed':
      return `${wallet} didn’t connect. Unlock it and try again.`
  }
}

const rowClass =
  'flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-2xl border border-line bg-well py-2 ps-2.5 pe-3.5 text-left text-[15px] font-semibold text-text no-underline data-pending:cursor-progress'

function NoWallet() {
  if (typeof navigator !== 'undefined' && isPhone(navigator)) {
    const link = phantomBrowseLink(location.href, location.origin)
    return (
      <div className="flex flex-col gap-2">
        <a href={link} className={rowClass}>
          <span
            aria-hidden="true"
            className="grid size-8 flex-none place-items-center rounded-[10px] text-accent-ink [background:var(--accent-grad)]"
          >
            <svg viewBox="0 0 24 24" className="size-4 fill-none stroke-current stroke-[2.4]">
              <path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />
            </svg>
          </span>
          Open in Phantom
        </a>
        <p className="m-0 px-1 text-xs leading-normal text-muted">
          No wallet in this browser. Phantom’s app opens Routescope in its own browser, with your
          wallet ready to connect.
        </p>
      </div>
    )
  }
  return (
    <p className="m-0 rounded-2xl border border-line bg-well px-3.5 py-3 text-[13px] leading-normal text-muted">
      No Solana wallet found in this browser.{' '}
      <a
        href={PHANTOM_DOWNLOAD}
        target="_blank"
        rel="noreferrer"
        className="font-semibold text-accent-text"
      >
        Get Phantom
      </a>
      , then reload this page.
    </p>
  )
}

/** The connect dialog, loaded on first open: every wallet that can sign and send, Phantom first. */
export default function ConnectDialog({
  wallet,
  demo,
  open,
  onClose,
}: {
  wallet: StoreApi<WalletState>
  demo: DemoControl
  open: boolean
  onClose(): void
}) {
  const { wallets, connecting, problem, connect } = useStore(wallet)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()} presentation="auto">
      <DialogBackdrop className="bg-scrim backdrop-blur-md" />
      <DialogContent className="w-[min(420px,calc(100%-2rem))] gap-3.5 rounded-[26px] border-transparent p-[18px] shadow-(--hero-shadow) [background:var(--hero)] data-[presentation=sheet]:w-full">
        <div className="flex items-center justify-between">
          <DialogTitle className="m-0 font-figure text-[22px] font-semibold tracking-[-.01em]">
            Connect a wallet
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
        <DialogDescription className="m-0 text-[13px] leading-normal text-muted">
          See your balances and swap. Routescope only reads your address; your wallet signs and
          sends.
        </DialogDescription>
        {wallets.length > 0 ? (
          <ul aria-label="Wallets" className="m-0 flex list-none flex-col gap-2 p-0">
            {wallets.map((entry) => (
              <li key={entry.name}>
                <Button
                  disabled={connecting !== null && connecting !== entry.name}
                  onClick={async () => {
                    await connect(entry.name)
                    if (wallet.getState().account) onClose()
                  }}
                  className={rowClass}
                >
                  <img
                    src={entry.icon}
                    alt=""
                    width={32}
                    height={32}
                    className="size-8 flex-none rounded-[10px]"
                  />
                  <span className="flex-1">{entry.name}</span>
                  {connecting === entry.name && (
                    <span className="text-xs font-medium text-muted">Check your wallet…</span>
                  )}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <NoWallet />
        )}
        {problem && (
          <p role="alert" className="m-0 px-1 text-[13px] leading-normal text-neg">
            {problemText(problem)}
          </p>
        )}
        <div className="flex flex-col gap-1.5 border-t border-line pt-3.5">
          <Button onClick={demo.enter} className={rowClass}>
            <span
              aria-hidden="true"
              className="grid size-8 flex-none place-items-center rounded-[10px] border border-line-2 bg-chip"
            >
              <svg viewBox="0 0 24 24" className="size-4 fill-none stroke-current stroke-2">
                <path d="M4 7h16v12H4zM4 7l2-3h12l2 3M16 13h.01" />
              </svg>
            </span>
            Try the demo wallet
          </Button>
          <p className="m-0 px-1 text-xs leading-normal text-muted">
            Pretend balances, live Quotes, nothing sent. Never touches your wallet.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
