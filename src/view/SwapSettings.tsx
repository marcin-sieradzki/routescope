import { Dialog, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'

import { PRIORITY_LEVELS, type PriorityFeeState, type PriorityLevel } from '../flow/priority-fee.ts'
import { formatSol } from './format.ts'

const SLIPPAGE_BPS = [10, 50, 100, 300]

const LEVEL_NAMES: Record<PriorityLevel, string> = {
  jupiter: 'Jupiter',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
}

/**
 * Swap settings: the Slippage limit and what it does. Mounted only while open and loaded on
 * first open, so the dialog stays out of the first load.
 */
export default function SwapSettings({
  slippageBps,
  setSlippage,
  priorityFee,
  levelFees,
  close,
}: {
  slippageBps: number
  setSlippage(bps: number): void
  /** Absent where there is no Priority fee to choose, as in a test of the slippage alone. */
  priorityFee?: PriorityFeeState
  /** Each level's Priority fee in lamports for the current Quote. */
  levelFees?: Record<PriorityLevel, bigint | null>
  close(): void
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="top-auto bottom-0 m-0 flex w-full max-w-none flex-col gap-4 rounded-t-[26px] border border-line bg-solid p-5 pb-7 text-text shadow-(--hero-shadow) backdrop:bg-[rgb(3_4_8/0.72)] md:top-0 md:m-auto md:h-fit md:w-[400px] md:rounded-[26px] md:pb-5">
        <div className="flex items-center justify-between">
          <DialogTitle className="m-0 font-figure text-xl font-semibold">Swap settings</DialogTitle>
          <DialogClose className="h-11 rounded-[14px] border border-line bg-chip px-3.5 text-sm font-semibold text-text">
            Done
          </DialogClose>
        </div>
        <div>
          <div id="slippage-label" className="mb-2 font-semibold">
            Slippage limit
          </div>
          <SegmentedControl
            aria-labelledby="slippage-label"
            aria-describedby="slippage-help"
            value={String(slippageBps)}
            onValueChange={(value) => setSlippage(Number(value))}
            className="grid grid-cols-4 gap-0.5 rounded-full border border-line bg-well p-[3px]"
          >
            <SegmentedControlIndicator className="rounded-full border-line-2 bg-chip not-data-visible:hidden" />
            {SLIPPAGE_BPS.map((bps) => (
              <SegmentedControlItem
                key={bps}
                value={String(bps)}
                className="min-h-11 rounded-full border-0 bg-transparent font-number text-[13px] font-medium text-muted data-checked:text-text"
              >
                {bps / 100}%
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          <p id="slippage-help" className="mx-0.5 mt-2 mb-0 text-xs leading-normal text-muted">
            If the price moves more than this before the swap lands, it fails and only the network
            fee is spent. Minimum received is the quoted amount less this limit.
          </p>
        </div>
        {priorityFee && (
          <div>
            <div id="priority-label" className="mb-2 font-semibold">
              Priority fee
            </div>
            <SegmentedControl
              aria-labelledby="priority-label"
              aria-describedby="priority-help"
              value={priorityFee.level}
              onValueChange={(value) => priorityFee.choose(value as PriorityLevel)}
              className="grid grid-cols-4 gap-0.5 rounded-[20px] border border-line bg-well p-[3px]"
            >
              <SegmentedControlIndicator className="rounded-2xl border-line-2 bg-chip not-data-visible:hidden" />
              {PRIORITY_LEVELS.map((level) => {
                const lamports = levelFees?.[level] ?? null
                return (
                  <SegmentedControlItem
                    key={level}
                    value={level}
                    disabled={level !== 'jupiter' && !priorityFee.levels}
                    className="flex min-h-14 flex-col items-center justify-center rounded-2xl border-0 bg-transparent px-1 text-[13px] font-semibold text-muted data-checked:text-text data-disabled:opacity-60"
                  >
                    <span>{LEVEL_NAMES[level]}</span>
                    <span className="mt-0.5 font-number text-[10.5px] font-normal">
                      {lamports === null ? '…' : formatSol(lamports).replace(' SOL', '')}
                    </span>
                  </SegmentedControlItem>
                )
              })}
            </SegmentedControl>
            <p id="priority-help" className="mx-0.5 mt-2 mb-0 text-xs leading-normal text-muted">
              A higher fee gets the swap into a block sooner when the network is busy. Low, Medium
              and High come from recent priority fees; Jupiter is the fee its quote chose. Amounts
              are in SOL.
              {priorityFee.status === 'unavailable' && ' Recent fees are unavailable right now.'}
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
