import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TopLinks } from './TopLinks.tsx'

describe('the top bar links', () => {
  it("links back to Marcin's site and to the code on GitHub", () => {
    const html = renderToStaticMarkup(<TopLinks />)
    expect(html).toMatch(
      /<a href="https:\/\/www\.marcinsieradzki\.com"[^>]*>marcinsieradzki\.com<\/a>/,
    )
    expect(html).toMatch(
      /<a href="https:\/\/github\.com\/marcin-sieradzki\/routescope" target="_blank" rel="noreferrer" aria-label="Source on GitHub"/,
    )
  })
})
