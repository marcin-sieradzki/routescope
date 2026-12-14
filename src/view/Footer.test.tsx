import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Footer } from './Footer.tsx'

describe('the footer', () => {
  it('says the app is unaudited and takes no fees, and links to its code', () => {
    const html = renderToStaticMarkup(<Footer />)
    expect(html).toContain('Unaudited portfolio project, no fees taken, use at your own risk.')
    expect(html).toMatch(
      /<a href="https:\/\/github\.com\/marcin-sieradzki\/routescope" target="_blank" rel="noreferrer"/,
    )
    expect(html.replace(/<[^>]+>/g, '')).toContain('Code on GitHub')
  })
})
