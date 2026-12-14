import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import oneSol from '../fixtures/jupiter/build-1-sol-usdc.json'
import twoFiftySol from '../fixtures/jupiter/build-250-sol-usdc.json'
import fiveThousandSol from '../fixtures/jupiter/build-5000-sol-usdc.json'
import bisonFiOnly from '../fixtures/jupiter/build-5000-sol-usdc-bisonfi.json'
import scorchNoRoute from '../fixtures/jupiter/build-5000-sol-usdc-scorch-no-route.json'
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

describe('Why this route, from saved /build answers to the Savings story', () => {
  it('compares 5,000 SOL with its two biggest DEXes alone and says what splitting saves', async () => {
    const clock = fakeClock()
    const urls: string[] = []
    const byDex: Record<string, SavedAnswer> = { BisonFi: bisonFiOnly, Scorch: scorchNoRoute }
    const fetch = (async (url: string) => {
      urls.push(url)
      const dex = new URL(url).searchParams.get('dexes')
      return replay(dex ? byDex[dex]! : fiveThousandSol)
    }) as typeof globalThis.fetch
    const { quotes } = wire({ fetch, clock, ...noWallet() })
    quotes.setPayAmount(5_000_000_000_000n)
    quotes.start()
    // The budget spaces calls 2.2 s apart: the best Quote, then each alternative.
    await clock.advance(4400)
    quotes.stop()
    expect(urls.map((url) => new URL(url).searchParams.get('dexes'))).toEqual([
      null,
      'BisonFi',
      'Scorch',
    ])

    const story = readOut(
      renderToStaticMarkup(<RouteStory state={quotes.store.getState()} setPayAmount={() => {}} />),
    )
    expect(story).toContain('Your 5,000 SOL is split across 4 pools')
    expect(story).toContain(
      'Splitting gets you 2,823.48 USDC ($2,823.48) more than BisonFi alone, the best single DEX for this size.',
    )
    expect(story).toContain('Price impact stays at 0.41%.')
    expect(story).toContain('One Step hops through USDT')
    expect(story).toContain('Split route Best 289,928.03 USDC')
    expect(story).toContain('BisonFi only 0.97% less 287,104.55 USDC')
    expect(story).toContain('Scorch only no route')
  })

  it('tells the one-pool story for 1 SOL, with no Savings', async () => {
    const clock = fakeClock()
    const fetch = (async () => replay(oneSol)) as typeof globalThis.fetch
    const { quotes } = wire({ fetch, clock, ...noWallet() })
    quotes.start()
    await clock.advance(0)
    quotes.stop()
    const story = readOut(
      renderToStaticMarkup(<RouteStory state={quotes.store.getState()} setPayAmount={() => {}} />),
    )
    expect(story).toContain(
      'At this size one SOL/USDC pool gives the best price on its own, so there is nothing to split and nothing to save.',
    )
    expect(story).not.toContain('more than')
  })
})
