// A response as the fixtures keep it: the shape every saved answer in fixtures/ has, so a
// Capture replaces its hand-made stand-in 1:1 by name.
import type { SavedAnswer } from '../src/adapters/jupiter/replay.ts'

/**
 * The URL a saved RPC call carries: the proxy as the app asks it in production. Captures are
 * asked through the same proxy handler running locally under `npm run capture`.
 */
export const FIXTURE_RPC_URL = 'https://routescope.marcinsieradzki.com/api/rpc'

/** The headers the app reads (ADR 0007); the rest (cookies, CDN ids) is noise in a fixture. */
const KEPT_HEADERS = ['content-type', 'date', 'x-ratelimit-remaining', 'x-ratelimit-reset']

export interface Capture extends SavedAnswer {
  note: string
  request: { url: string; body?: unknown }
}

export async function toCapture({
  request,
  response,
  note,
  capturedAt,
}: {
  request: Capture['request']
  response: Response
  note: string
  /** When it was recorded, as an ISO date. */
  capturedAt: string
}): Promise<Capture> {
  const headers: Record<string, string> = {}
  for (const name of KEPT_HEADERS) {
    const value = response.headers.get(name)
    if (value !== null) headers[name] = value
  }
  const text = await response.text()
  let body: unknown = text
  if (/json/i.test(headers['content-type'] ?? ''))
    try {
      body = JSON.parse(text)
    } catch {
      // Kept as text: a broken answer is worth recording as it came.
    }
  return { capturedAt, note, request, response: { status: response.status, headers, body } }
}
