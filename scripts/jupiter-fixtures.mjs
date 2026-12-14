// Answers a Playwright page's Jupiter calls from the Captures in fixtures/jupiter (api.jup.ag is
// blocked from the cloud, and no script here calls it). A `/build` gets the Capture with the same
// mints, amount and `dexes`, else the nearest amount for those mints (Single-DEX ones: exact
// amount only), else the no-route Capture.
// Every other outside host is refused, so nothing leaves the machine. Used by scripts/a11y.mjs.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = new URL('../fixtures/jupiter/', import.meta.url).pathname
const captures = readdirSync(dir)
  .filter((name) => name.endsWith('.json') && name !== 'build-429.json')
  .map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')))
  .map((saved) => ({ ...saved, url: new URL(saved.request.url) }))

const KEYS = ['inputMint', 'outputMint', 'dexes']
const same = (a, b) => KEYS.every((key) => a.searchParams.get(key) === b.searchParams.get(key))

/** The Capture that answers `url`. */
export function captureFor(url) {
  const asked = new URL(url)
  const path = captures.filter((c) => c.url.pathname === asked.pathname)
  if (asked.pathname !== '/swap/v2/build') {
    return path.find((c) => c.url.search === asked.search) ?? path[0]
  }
  const amount = BigInt(asked.searchParams.get('amount') ?? '0')
  const distance = (c) => {
    const d = BigInt(c.url.searchParams.get('amount')) - amount
    return d < 0n ? -d : d
  }
  // A Single-DEX `/build` needs its own Capture; the nearest amount would draw a false Saving.
  const candidates = path
    .filter((c) => same(c.url, asked) && c.url.searchParams.get('amount') !== '1')
    .filter((c) => !asked.searchParams.has('dexes') || distance(c) === 0n)
    .sort((a, b) => (distance(a) < distance(b) ? -1 : 1))
  return candidates[0] ?? path.find((c) => c.request.url.includes('amount=1&'))
}

/** Routes the page's Jupiter calls to fixtures and aborts every other outside request. */
export async function answerJupiter(page, origin) {
  await page.route(
    (url) => url.origin !== origin && !url.protocol.startsWith('data'),
    async (route) => {
      const url = route.request().url()
      if (!url.startsWith('https://api.jup.ag/')) return route.abort()
      const saved = captureFor(url)
      if (!saved) return route.fulfill({ status: 404, body: '{}' })
      const { status, headers, body } = saved.response
      await route.fulfill({
        status,
        headers: { ...headers, 'access-control-allow-origin': '*' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      })
    },
  )
}
