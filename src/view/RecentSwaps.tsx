import { useState } from 'react'
import type { StoreApi } from 'zustand'
import { useStore } from 'zustand'
import type { RecentSwap, RecentSwapsState } from '../flow/recent-swaps.ts'
import { cn } from './cn.ts'
import { formatUnits, recentWhen, solscanTx } from './format.ts'

const STATUS: Record<RecentSwap['status'], { text: string; tone: string } | null> = {
  sending: { text: 'Sending', tone: 'text-accent-text' },
  confirmed: null,
  failed: { text: 'Failed', tone: 'text-warn' },
  expired: { text: 'Expired', tone: 'text-muted' },
}

function Row({ swap, now, demo }: { swap: RecentSwap; now: number; demo: boolean }) {
  const { pay, receive, status } = swap
  const text = `${formatUnits(pay.amount, pay.decimals)} ${pay.symbol} → ${formatUnits(receive.amount, receive.decimals)} ${receive.symbol}`
  const badge = STATUS[status]
  const landed = !demo && (status === 'confirmed' || status === 'failed')
  return (
    <li className="flex items-center gap-2.5 border-t border-line px-0.5 py-2 text-[13px]">
      <span
        aria-hidden="true"
        className="grid size-[26px] flex-none place-items-center rounded-full bg-chip text-accent-text"
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          className="fill-none stroke-current stroke-[2.6]"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />
        </svg>
      </span>
      <span className="min-w-0 flex-1 font-number text-[12.5px] [overflow-wrap:anywhere]">
        {landed ? (
          <a
            href={solscanTx(swap.signature)}
            target="_blank"
            rel="noreferrer"
            className="text-text no-underline hover:underline"
          >
            {text}
          </a>
        ) : (
          text
        )}
        {badge && <span className={cn('ms-2 font-text text-xs', badge.tone)}>{badge.text}</span>}
      </span>
      <span className="text-xs whitespace-nowrap text-muted">{recentWhen(swap.sentAt, now)}</span>
    </li>
  )
}

/** Recent swaps from this browser for the connected wallet, newest first. */
export function RecentSwaps({
  recent,
  demo = false,
}: {
  recent: StoreApi<RecentSwapsState>
  /** Demo swaps are kept in memory and have no Solscan link (ADR 0009). */
  demo?: boolean
}) {
  const swaps = useStore(recent, (s) => s.swaps)
  const [now] = useState(Date.now)
  if (swaps.length === 0) return null
  return (
    <>
      <h3
        id="recent-swaps"
        className="mx-0.5 mt-4 mb-1 text-[11px] font-semibold tracking-[.08em] text-muted uppercase"
      >
        Recent swaps
      </h3>
      {demo && <p className="mx-0.5 mt-0 mb-1 text-xs text-muted">Demo: no transaction on-chain</p>}
      <ul aria-labelledby="recent-swaps" className="m-0 flex list-none flex-col p-0">
        {swaps.map((swap) => (
          <Row key={swap.signature} swap={swap} now={now} demo={demo} />
        ))}
      </ul>
    </>
  )
}
