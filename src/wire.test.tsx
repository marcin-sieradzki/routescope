import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import oneSol from '../fixtures/jupiter/build-1-sol-usdc.json'
import { replay } from './adapters/jupiter/replay.ts'
import { fakeClock } from './test-clock.ts'
import { SwapCard } from './view/SwapCard.tsx'
import { wire } from './wire.ts'

describe('the walking skeleton, from a saved /build answer to the swap card', () => {
  it('shows 1 SOL to USDC with the Receive amount', async () => {
    const clock = fakeClock()
    const urls: string[] = []
    const fetch = (async (url: string) => {
      urls.push(url)
      return replay(oneSol)
    }) as typeof globalThis.fetch
    const { quotes } = wire({ fetch, clock })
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
    expect(text).toContain('You pay 1 SOL')
    expect(text).toContain('You receive 57.9919 USDC')
    expect(text).toContain('Minimum received 57.7019 USDC')
  })
})
