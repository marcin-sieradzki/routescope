/** Phantom's browse deep link: opens `page` inside Phantom's own browser on a phone. */
export const phantomBrowseLink = (page: string, origin: string): string =>
  `https://phantom.app/ul/browse/${encodeURIComponent(page)}?ref=${encodeURIComponent(origin)}`

/** A phone or tablet, where wallets are apps rather than browser extensions. */
export function isPhone(navigator: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): boolean {
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return true
  // iPadOS reports itself as a Mac; only its touch points give it away.
  return /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1
}
