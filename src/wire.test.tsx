import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import oneSol from '../fixtures/jupiter/build-1-sol-usdc.json'
import twoFiftySol from '../fixtures/jupiter/build-250-sol-usdc.json'
import fiveThousandSol from '../fixtures/jupiter/build-5000-sol-usdc.json'
import { replay, type SavedAnswer } from './adapters/jupiter/replay.ts'
import { routeOf } from './flow/route.ts'
import { fakeClock } from './test-clock.ts'
import { RoutePanel } from './view/RoutePanel.tsx'
import { RouteStory } from './view/RouteStory.tsx'
import { SwapCard } from './view/SwapCard.tsx'
import { noWallet } from './test-wiring.ts'
import { wire } from './wire.ts'

/** What a screen reader reads of some markup: aria-hidden parts dropped, tags to spaces. */
const readOut = (html: string) =>
  html
    .replace(/<(span|svg|div)[^>]*aria-hidden="true"[^>]*>.*?<\/\1>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')

describe('the walking skeleton, from a saved /build answer to the swap card', () => {
  it('shows 1 SOL to USDC with the Receive amount, USD values, Price impact and fees', async () => {
    const clock = fakeClock()
    const urls: string[] = []
    const fetch = (async (url: string) => {
      urls.push(url)
      return replay(oneSol)
    }) as typeof globalThis.fetch
    const { quotes } = wire({ fetch, clock, ...noWallet() })
    quotes.start()
    await clock.advance(0)
    quotes.stop()

    expect(urls).toHaveLength(1)
    expect(urls[0]).toMatch(/^https:\/\/api\.jup\.ag\/swap\/v2\/build\?/)
    const html = renderToStaticMarkup(<SwapCard state={quotes.store.getState()} />)
    // What a screen reader reads: the token discs are aria-hidden.
    const text = html
      .replace(/<span aria-hidden="true"[^>]*>[^<]*<\/span>/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
    expect(html).toMatch(/<input[^>]*id="pay-amount"[^>]*value="1"/)
    expect(text).toContain('You pay SOL $57.99')
    expect(text).toContain('You receive 57.9919 USDC $57.99')
    expect(text).toContain('1 SOL = 57.99 USDC')
    expect(text).toContain('Price impact Low &lt;0.01%')
    expect(text).toContain('Minimum received 57.7019 USDC')
    expect(text).toContain('Network fee 0.000005 SOL Priority fee estimate 0.000614 SOL')
  })
})

describe('Try a size, from a preset to the Route', () => {
  it('sets the Pay amount, and the Route redraws from the new Quote', async () => {
    const clock = fakeClock()
    const byAmount: Record<string, SavedAnswer> = {
      '1000000000': oneSol,
      '250000000000': twoFiftySol,
      '5000000000000': fiveThousandSol,
    }
    const fetch = (async (url: string) =>
      replay(byAmount[new URL(url).searchParams.get('amount')!]!)) as typeof globalThis.fetch
    const { quotes } = wire({ fetch, clock, ...noWallet() })
    quotes.start()
    await clock.advance(0)
    expect(routeOf(quotes.store.getState())?.steps).toHaveLength(1)

    quotes.setPayAmount(5_000_000_000_000n)
    expect(quotes.store.getState().payAmount).toBe(5_000_000_000_000n)
    await clock.advance(2200)
    quotes.stop()
    const state = quotes.store.getState()
    expect(routeOf(state)?.steps.map((s) => s.dex)).toEqual([
      'BisonFi',
      'Scorch',
      'Whirlpool',
      'Raydium CLMM',
    ])

    const route = readOut(renderToStaticMarkup(<RoutePanel state={state} />))
    expect(route).toContain('Route 4 pools')
    expect(route).toContain('SOL → BisonFi → USDC 52.2%')
    expect(route).toContain('SOL → Whirlpool → USDT 23.5%')
    expect(route).toContain('USDT → Raydium CLMM → USDC 23.5%')

    const story = renderToStaticMarkup(<RouteStory state={state} setPayAmount={() => {}} />)
    expect(readOut(story)).toContain('Your 5,000 SOL is split across 4 pools')
    expect(story).toMatch(/aria-pressed="true"[^>]*>5,000 SOL</)
    expect(story).toMatch(/aria-pressed="false"[^>]*>1 SOL</)
  })

  it('draws the designed one-pool state for 1 SOL', async () => {
    const clock = fakeClock()
    const fetch = (async () => replay(oneSol)) as typeof globalThis.fetch
    const { quotes } = wire({ fetch, clock, ...noWallet() })
    quotes.start()
    await clock.advance(0)
    quotes.stop()
    const route = readOut(renderToStaticMarkup(<RoutePanel state={quotes.store.getState()} />))
    expect(route).toContain('Route 1 pool')
    expect(route).toContain('One pool, nothing to split.')
    expect(route).toContain('SOL → BisonFi → USDC 100%')
  })
})
