import { Button } from '@ui-sdk/react/button'
import { lazy, Suspense } from 'react'
import type { StoreApi } from 'zustand'
import { useStore } from 'zustand'
import type { WalletState } from '../flow/wallet.ts'
import type { DemoControl } from './demo.ts'
import { useUi } from './ui-store.ts'
import { shortAddress } from './WalletPanel.tsx'

const AccountMenu = lazy(() => import('./AccountMenu.tsx'))

/** The header's wallet control: "Connect wallet", or the connected account with Disconnect, or Leave demo. */
export function WalletButton({
  wallet,
  demo,
}: {
  wallet: StoreApi<WalletState>
  demo: DemoControl
}) {
  const account = useStore(wallet, (s) => s.account)
  const setConnectOpen = useUi((s) => s.setConnectOpen)
  if (!account)
    return (
      <Button
        onClick={() => setConnectOpen(true)}
        className="h-11 flex-none rounded-full border-0 px-4 text-sm font-semibold text-accent-ink shadow-(--mark-glow) [background:var(--accent-grad)] md:px-[18px]"
      >
        <span className="md:hidden">Connect</span>
        <span className="hidden md:inline">Connect wallet</span>
      </Button>
    )
  return (
    <Suspense
      fallback={
        <span className="flex h-11 flex-none items-center rounded-full border border-line bg-chip px-3.5 font-number text-sm font-semibold">
          {shortAddress(account.address)}
        </span>
      }
    >
      <AccountMenu wallet={wallet} account={account} demo={demo} />
    </Suspense>
  )
}
