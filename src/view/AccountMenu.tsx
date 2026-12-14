import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu'
import type { StoreApi } from 'zustand'
import type { ConnectedAccount, WalletState } from '../flow/wallet.ts'
import type { DemoControl } from './demo.ts'
import { shortAddress } from './WalletPanel.tsx'

/** The connected account's menu, loaded once a wallet connects so Menu stays out of the first load. */
export default function AccountMenu({
  wallet,
  account,
  demo,
}: {
  wallet: StoreApi<WalletState>
  account: ConnectedAccount
  demo: DemoControl
}) {
  return (
    <Menu
      onAction={(value) => {
        if (value === 'copy') void navigator.clipboard?.writeText(account.address)
        if (value === 'disconnect') void wallet.getState().disconnect()
        if (value === 'leave-demo') demo.leave()
      }}
    >
      <MenuTrigger
        aria-label={`Wallet ${account.wallet}, ${shortAddress(account.address)}`}
        className="flex h-11 flex-none cursor-pointer items-center gap-2 rounded-full border border-line bg-chip ps-2 pe-3.5 font-number text-sm font-semibold text-text"
      >
        <span
          aria-hidden="true"
          className="size-7 rounded-full [background:conic-gradient(from_210deg,var(--accent-1),var(--accent-3),#9b8cff,var(--accent-1))] [box-shadow:inset_0_0_0_2px_rgba(255,255,255,.25)]"
        />
        {shortAddress(account.address)}
      </MenuTrigger>
      <MenuContent
        side="bottom"
        align="end"
        sideOffset={8}
        className="min-w-48 rounded-2xl border border-line-2 bg-solid p-1.5 text-text shadow-(--hero-shadow)"
      >
        <MenuItem
          value="copy"
          className="flex min-h-11 cursor-pointer items-center rounded-xl px-3 text-sm data-highlighted:bg-chip"
        >
          Copy address
        </MenuItem>
        <MenuItem
          value={demo.active ? 'leave-demo' : 'disconnect'}
          className="flex min-h-11 cursor-pointer items-center rounded-xl px-3 text-sm text-neg data-highlighted:bg-chip"
        >
          {demo.active ? 'Leave demo' : 'Disconnect'}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
