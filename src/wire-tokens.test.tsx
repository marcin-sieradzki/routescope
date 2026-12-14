import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import oneSol from '../fixtures/jupiter/build-1-sol-usdc.json'
import usd from '../fixtures/jupiter/tokens-search-usd.json'
import { replay } from './adapters/jupiter/replay.ts'
import { fakeClock } from './test-clock.ts'
import { SwapCard } from './view/SwapCard.tsx'
import { noWallet } from './test-wiring.ts'
import { wire } from './wire.ts'

function wired() {
  const clock = fakeClock()
  const calls: { url: string; at: number }[] = []
  const fetch = (async (url: string) => {
    calls.push({ url, at: clock.now() })
    return replay(url.includes('/tokens/v2/') ? usd : oneSol)
  }) as typeof globalThis.fetch
  return { ...wire({ fetch, clock, ...noWallet() }), calls, clock }
}

describe('the token picker, wired to Jupiter', () => {
  it('searches Tokens v2 through the same budget as the Quotes (ADR 0007)', async () => {
    const { quotes, tokens, calls, clock } = wired()
    quotes.start()
    tokens.setQuery('usd')
    await clock.advance(2200)
    quotes.stop()
    expect(calls.map((c) => [new URL(c.url).pathname, c.at - calls[0]!.at])).toEqual([
      ['/swap/v2/build', 0],
      ['/tokens/v2/search', 2200],
    ])
    expect(tokens.store.getState().found.map((t) => t.symbol)).toEqual(['PYUSD', 'USDC'])
  })

  it('draws the token chips as buttons that open the picker, with the Listed logos from the repo', () => {
    const { quotes, tokens } = wired()
    const html = renderToStaticMarkup(
      <SwapCard state={quotes.store.getState()} choice={{ tokens, choose: quotes.chooseToken }} />,
    )
    expect(html).toContain('aria-label="Change token you pay, now SOL"')
    expect(html).toContain('aria-label="Change token you receive, now USDC"')
    const images = [...html.matchAll(/<img[^>]*src="([^"]+)"/g)].map((m) => m[1]!)
    expect(images).toHaveLength(2)
    for (const src of images) expect(src).not.toMatch(/^(https?:)?\/\//)
  })
})
