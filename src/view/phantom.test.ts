import { describe, expect, it } from 'vitest'
import { isPhone, phantomBrowseLink } from './phantom.ts'

describe('Open in Phantom', () => {
  it('links to Phantom’s browser with the page and this site as referrer, both encoded', () => {
    expect(
      phantomBrowseLink(
        'https://routescope.marcinsieradzki.com/?demo',
        'https://routescope.marcinsieradzki.com',
      ),
    ).toBe(
      'https://phantom.app/ul/browse/https%3A%2F%2Froutescope.marcinsieradzki.com%2F%3Fdemo?ref=https%3A%2F%2Froutescope.marcinsieradzki.com',
    )
  })

  it('tells phones and iPads from desktops', () => {
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
    const mac =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
    expect(isPhone({ userAgent: iphone, maxTouchPoints: 5 })).toBe(true)
    expect(isPhone({ userAgent: mac, maxTouchPoints: 0 })).toBe(false)
    expect(isPhone({ userAgent: mac, maxTouchPoints: 5 })).toBe(true)
  })
})
