import { useState } from 'react'
import type { Token } from '../flow/quote-loop.ts'
import { cn } from './cn.ts'
import { LISTED_LOGOS } from './token-logos.ts'

// The design's discs: a token's own colours, or the SOL purple for one it doesn't know.
const DISC: Record<string, [from: string, to: string, ink: string]> = {
  SOL: ['#7463F7', '#2F36B8', '#FFFFFF'],
  USDC: ['#1F74DB', '#123FA6', '#FFFFFF'],
  USDT: ['#5BE3A8', '#14A070', '#03241A'],
  JUP: ['#4FE8C0', '#12A88F', '#04241D'],
  BONK: ['#FFC069', '#F0841F', '#3A1A00'],
  JTO: ['#F5DC6A', '#D1A21F', '#2A1F00'],
  mSOL: ['#FF9BD2', '#E65AA8', '#3A0A26'],
  WIF: ['#E3D0AE', '#A8895A', '#2B1E08'],
}
const GLYPH: Record<string, string> = { USDC: '$', mSOL: 'm', JTO: 'Jt' }

/** The fallback mark: a disc with the token's first letter, for a missing or broken logo. */
function Disc({ token, className }: { token: Token; className: string }) {
  const [from, to, ink] = (!token.unverified && DISC[token.symbol]) || DISC.SOL!
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid flex-none place-items-center rounded-full font-figure font-semibold shadow-(--disc-shadow)',
        className,
      )}
      style={{
        background: `radial-gradient(circle at 30% 20%, rgba(255,255,255,.5), rgba(255,255,255,0) 46%), linear-gradient(145deg, ${from}, ${to})`,
        color: ink,
      }}
    >
      {(!token.unverified && GLYPH[token.symbol]) || token.symbol.slice(0, 1).toUpperCase()}
    </span>
  )
}

/**
 * A token's logo at a fixed size: from the repo for a Listed token, else Jupiter's icon, loaded
 * lazily without a referrer, else the fallback mark.
 */
export function TokenMark({ token, size = 'md' }: { token: Token; size?: 'md' | 'lg' }) {
  const listed = LISTED_LOGOS[token.mint]
  const src = listed ?? token.icon
  const [broken, setBroken] = useState<string | null>(null)
  const box = size === 'lg' ? 'size-[38px] text-[17px]' : 'size-8 text-[15px]'
  const px = size === 'lg' ? 38 : 32
  if (!src || broken === src) return <Disc token={token} className={box} />
  return (
    <img
      src={src}
      alt=""
      width={px}
      height={px}
      loading={listed ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setBroken(src)}
      className={cn('flex-none rounded-full bg-chip object-cover shadow-(--disc-shadow)', box)}
    />
  )
}
