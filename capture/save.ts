// `POST /capture/save`: writes a Capture from the capture page into fixtures/, mounted only by
// `npm run capture` (vite.config.ts). A plain `(Request) => Response` handler with the file
// system and Prettier passed in, so tests call it directly.
//
// It is the last check that `HELIUS_API_KEY` never reaches a Capture: the page never sees the
// key, but anything the proxy or Helius answered passes through here, and a file holding the key
// (or any `api-key=` parameter) is refused, never written.

/** A fixture's name under fixtures/: the folders Captures replace, lower-case kebab names. */
const FIXTURE_NAME = /^(jupiter|rpc|review)\/[a-z0-9]+(-[a-z0-9]+)*\.json$/

export interface SaveOptions {
  env: Record<string, string | undefined>
  /** Writes `text` to `fixtures/<file>`. */
  write(file: string, text: string): Promise<void>
  /** Formats JSON text as `npm run format` would. */
  format(text: string): Promise<string>
}

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function isCapture(value: unknown): boolean {
  if (!isRecord(value) || !isRecord(value.request) || !isRecord(value.response)) return false
  const at = value.capturedAt
  return (
    typeof at === 'string' &&
    /^\d{4}-\d{2}-\d{2}/.test(at) &&
    !Number.isNaN(new Date(at).getTime()) &&
    typeof value.request.url === 'string' &&
    typeof value.response.status === 'number'
  )
}

export function createSaveHandler({ env, write, format }: SaveOptions) {
  const key = env.HELIUS_API_KEY?.trim() || null
  const leaks = (text: string) => (key !== null && text.includes(key)) || /api-key=/i.test(text)

  return async function save(request: Request): Promise<Response> {
    if (request.method !== 'POST') return answer(405, { error: 'POST a Capture' })
    let payload: unknown
    try {
      payload = await request.json()
    } catch {
      return answer(400, { error: 'expected JSON { file, capture }' })
    }
    if (!isRecord(payload)) return answer(400, { error: 'expected JSON { file, capture }' })
    const { file, capture } = payload
    if (typeof file !== 'string' || !FIXTURE_NAME.test(file))
      return answer(400, { error: 'file must be jupiter/, rpc/ or review/<name>.json' })
    if (!isCapture(capture))
      return answer(400, {
        error: 'capture must have capturedAt (an ISO date), request and response',
      })
    const text = await format(`${JSON.stringify(capture, null, 2)}\n`)
    if (leaks(text))
      return answer(422, { error: `${file} contains the Helius key or an api-key; not saved` })
    await write(file, text)
    return answer(200, { saved: `fixtures/${file}` })
  }
}
