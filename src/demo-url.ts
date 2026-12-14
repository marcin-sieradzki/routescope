// Demo in the URL (ADR 0009): `?demo` is read once at boot and stays in the URL. Entering or
// leaving reloads the app, so the live app and the demo never share adapters or state.
import type { KeyValueStore } from './flow/wallet.ts'

const PARAM = 'demo'
/** Session storage: set on leaving demo, so the live app boots with no wallet connected. */
const LEFT_DEMO = 'routescope:left-demo'

/** `href` with `?demo` added or removed. */
export function demoHref(href: string, on: boolean): string {
  const url = new URL(href)
  if (on) {
    if (!url.searchParams.has(PARAM)) url.search = url.search ? `${url.search}&${PARAM}` : PARAM
  } else url.searchParams.delete(PARAM)
  return url.href
}

/** Where "Leave demo" goes; the live app it boots skips the silent reconnect once. */
export function leaveDemo(href: string, session: KeyValueStore): string {
  session.setItem(LEFT_DEMO, '1')
  return demoHref(href, false)
}

/** Read once at boot: demo or live, and whether the live app may reconnect a wallet silently. */
export function bootMode(
  href: string,
  session: KeyValueStore,
): { demo: boolean; reconnect: boolean } {
  const demo = new URL(href).searchParams.has(PARAM)
  const left = session.getItem(LEFT_DEMO) !== null
  session.removeItem(LEFT_DEMO)
  return { demo, reconnect: demo || !left }
}
