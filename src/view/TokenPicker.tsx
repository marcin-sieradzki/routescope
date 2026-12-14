import { Button } from '@ui-sdk/react/button'
import { lazy, Suspense, useRef, useState } from 'react'
import type { StoreApi } from 'zustand'
import type { Side, Token } from '../flow/quote-loop.ts'
import type { TokenPicker as TokenPickerFlow } from '../flow/token-picker.ts'
import type { WalletState } from '../flow/wallet.ts'
import { TokenMark } from './TokenMark.tsx'

/**
 * What the swap card hands the token picker: the search, the Quote loop's `chooseToken`, and the
 * wallet, whose balances the rows show once connected.
 */
export interface TokenChoice {
  tokens: TokenPickerFlow
  choose(side: Side, token: Token): void
  wallet?: StoreApi<WalletState>
}

const loadDialog = () => import('./TokenPickerDialog.tsx')
const TokenPickerDialog = lazy(loadDialog)

/**
 * The token chip on one side of the swap card, which opens the token picker: Listed tokens
 * filtered as you type, then Tokens v2's answer.
 */
export function TokenPicker({
  side,
  token,
  choice,
}: {
  side: Side
  token: Token
  choice: TokenChoice
}) {
  const chip = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  // Stays mounted after the first open, so the dialog can animate out and reopen at once.
  const [used, setUsed] = useState(false)
  return (
    <>
      <Button
        ref={chip}
        aria-label={`Change token you ${side}, now ${token.symbol}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={() => void loadDialog()}
        onFocus={() => void loadDialog()}
        onClick={() => {
          choice.tokens.clear()
          setUsed(true)
          setOpen(true)
        }}
        className="flex h-[46px] flex-none cursor-pointer items-center gap-2 rounded-[23px] border border-line-2 bg-tok ps-[7px] pe-3 text-base font-semibold text-text shadow-(--tok-shadow)"
      >
        <TokenMark token={token} />
        {token.symbol}
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="size-3.5 fill-none stroke-current stroke-[2.4]"
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </Button>
      {used && (
        <Suspense fallback={null}>
          <TokenPickerDialog
            side={side}
            token={token}
            choice={choice}
            open={open}
            onClose={() => setOpen(false)}
            chip={chip}
          />
        </Suspense>
      )}
    </>
  )
}
