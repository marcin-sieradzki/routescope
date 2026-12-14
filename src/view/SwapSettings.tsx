import { Dialog, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'

const SLIPPAGE_BPS = [10, 50, 100, 300]

/**
 * Swap settings: the Slippage limit and what it does. Mounted only while open and loaded on
 * first open, so the dialog stays out of the first load.
 */
export default function SwapSettings({
  slippageBps,
  setSlippage,
  close,
}: {
  slippageBps: number
  setSlippage(bps: number): void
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
      </DialogContent>
    </Dialog>
  )
}
