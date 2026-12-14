import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { fakeClock } from '../test-clock.ts'
import { ClockProvider } from './clock-context.tsx'
import { QuoteCountdown, RetryCountdown } from './Countdown.tsx'

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

describe('the countdowns', () => {
  it('count from the injected Clock, not the system’s', () => {
    const clock = fakeClock(Date.UTC(2030, 0, 1))
    const quote = renderToStaticMarkup(
      <ClockProvider clock={clock}>
        <QuoteCountdown at={clock.now() + 12_000} idle="Paused" />
      </ClockProvider>,
    )
    expect(text(quote)).toBe('New quote in 12s')
    const retry = renderToStaticMarkup(
      <ClockProvider clock={clock}>
        <RetryCountdown at={clock.now() + 6_500} />
      </ClockProvider>,
    )
    expect(text(retry)).toBe('Quotes paused, retrying in 7s')
  })
})
