import { useState } from 'react'
import type { Token } from '../flow/quote-loop.ts'
import { cn } from './cn.ts'
import { discOf, glyphOf } from './token-disc.ts'
import { LISTED_LOGOS } from './token-logos.ts'

/** The fallback mark: a disc with the token's first letter, for a missing or broken logo. */
function Disc({ token, className }: { token: Token; className: string }) {
  // An Unverified token never wears a Listed token's colours.
  const { from, to, ink } = discOf(token.unverified ? '' : token.symbol)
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
      {token.unverified ? token.symbol.slice(0, 1).toUpperCase() : glyphOf(token.symbol)}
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
