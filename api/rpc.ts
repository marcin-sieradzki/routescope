// `POST /api/rpc`: the one Vercel Function (ADRs 0001, 0011). It passes JSON-RPC to Helius
// with `HELIUS_API_KEY`, but only reads and Simulation the app needs, only from this site, and
// only so often per IP. A plain `(Request) => Response` handler, so tests call it directly and
// `npm run dev` mounts it through a Vite middleware (vite.config.ts).
//
// The key appears in one place: the upstream URL. No Response and no log line is built from
// that URL, from an upstream fetch error, or from upstream text without the key scrubbed out.

export const PRODUCTION_ORIGIN = 'https://routescope.marcinsieradzki.com'
export const HELIUS_MAINNET = 'https://mainnet.helius-rpc.com/'

export const MAX_BODY_BYTES = 16 * 1024
export const MAX_BATCH = 5
export const MAX_ACCOUNT_KEYS = 100
/** Recent swaps keeps the last 10, all checked in one call. */
export const MAX_SIGNATURES = 10
/** Solana's own limit for `getRecentPrioritizationFees`. */
export const MAX_FEE_ACCOUNTS = 128
/**
 * The per-IP counter, kept per warm instance (best effort): the WAF rule's 120 a minute, but
 * counting each call in a batch, as Helius does.
 */
export const IP_LIMIT = { calls: 120, windowMs: 60_000 }
const UPSTREAM_TIMEOUT_MS = 10_000

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'

interface Call {
  jsonrpc: '2.0'
  id: string | number | null
  method: string
  params?: unknown
}

type Check = (params: unknown) => string | null

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const listUpTo =
  (max: number, what: string) =>
  (value: unknown): string | null => {
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string'))
      return `${what} must be a list of strings`
    return value.length > max ? `at most ${max} ${what}` : null
  }

/** The allowed methods and what each may be asked (ADR 0011). */
const ALLOWED: Record<string, Check> = {
  getBalance: (params) =>
    Array.isArray(params) && typeof params[0] === 'string' ? null : 'expected [address]',
  getTokenAccountsByOwner: (params) => {
    if (!Array.isArray(params) || typeof params[0] !== 'string') return 'expected [owner, filter]'
    const filter = params[1]
    if (!isRecord(filter) || Object.keys(filter).length !== 1) return 'expected { programId }'
    return filter.programId === TOKEN_PROGRAM || filter.programId === TOKEN_2022_PROGRAM
      ? null
      : 'programId must be the Token or Token-2022 program'
  },
  getMultipleAccounts: (params) =>
    Array.isArray(params) ? listUpTo(MAX_ACCOUNT_KEYS, 'keys')(params[0]) : 'expected [keys]',
  simulateTransaction: (params) => {
    if (!Array.isArray(params) || typeof params[0] !== 'string')
      return 'expected [transaction, config]'
    const accounts = isRecord(params[1]) ? params[1].accounts : undefined
    if (accounts === undefined) return null
    return isRecord(accounts)
      ? listUpTo(MAX_ACCOUNT_KEYS, 'accounts')(accounts.addresses)
      : 'accounts must be { addresses }'
  },
  getSignatureStatuses: (params) =>
    Array.isArray(params)
      ? listUpTo(MAX_SIGNATURES, 'signatures')(params[0])
      : 'expected [signatures]',
  getBlockHeight: () => null,
  getRecentPrioritizationFees: (params) =>
    params === undefined || (Array.isArray(params) && params.length === 0)
      ? null
      : Array.isArray(params)
        ? listUpTo(MAX_FEE_ACCOUNTS, 'accounts')(params[0])
        : 'expected [accounts]',
}

export interface RpcHandlerOptions {
  /** `HELIUS_API_KEY`, and Vercel's system variables naming this deployment's URLs. */
  env: Record<string, string | undefined>
  fetch: typeof globalThis.fetch
  now?: () => number
  log?: (line: string) => void
}

export function createRpcHandler({
  env,
  fetch,
  now = Date.now,
  log = (line) => console.warn(line),
}: RpcHandlerOptions): (request: Request) => Promise<Response> {
  const origins = allowedOrigins(env)
  const counter = ipCounter(now)

  return async function handle(request) {
    if (request.method !== 'POST') return refuse(405, -32600, 'Only POST', { allow: 'POST' })
    const origin = request.headers.get('origin')
    if (!origin || !isAllowedOrigin(origin, origins))
      return refuse(403, -32600, 'Origin not allowed')

    const text = await readCapped(request, MAX_BODY_BYTES)
    let body: unknown
    let parsed = false
    if (text !== null)
      try {
        body = JSON.parse(text)
        parsed = true
      } catch {
        // Refused below, once counted.
      }
    // The per-IP counter counts calls, so a batch costs what its calls cost upstream.
    if (!counter.take(clientIp(request), Array.isArray(body) ? Math.max(1, body.length) : 1)) {
      log('rpc: per-IP limit reached')
      return refuse(429, -32005, 'Too many requests', {
        'retry-after': String(Math.ceil(IP_LIMIT.windowMs / 1000)),
      })
    }
    if (text === null) return refuse(413, -32600, `Body over ${MAX_BODY_BYTES} bytes`)
    if (!parsed) return refuse(400, -32700, 'Parse error')
    const batch = Array.isArray(body)
    const calls = batch ? (body as unknown[]) : [body]
    if (calls.length === 0) return refuse(400, -32600, 'Empty batch')
    if (calls.length > MAX_BATCH) return refuse(400, -32600, `Batch over ${MAX_BATCH} calls`)
    const forwarded: Call[] = []
    for (const value of calls) {
      const checked = checkCall(value)
      if (typeof checked === 'string') return refuse(400, -32600, checked, {}, idOf(value))
      forwarded.push(checked)
    }

    const key = env.HELIUS_API_KEY
    if (!key) {
      log('rpc: HELIUS_API_KEY is not set')
      return refuse(503, -32603, 'RPC unavailable')
    }
    const methods = forwarded.map((call) => call.method).join(',')
    let upstream: Response
    let answer: string
    try {
      upstream = await fetch(`${HELIUS_MAINNET}?api-key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(batch ? forwarded : forwarded[0]),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      })
      answer = await upstream.text()
    } catch {
      // The error may quote the URL, and so the key: neither its message nor its cause is used.
      log(`rpc: upstream unreachable (${methods})`)
      return refuse(502, -32603, 'RPC unavailable')
    }
    if (!upstream.ok) log(`rpc: upstream answered ${upstream.status} (${methods})`)
    return new Response(scrub(answer, key), {
      status: upstream.status,
      headers: {
        'content-type': upstream.headers.get('content-type') ?? 'application/json',
        'cache-control': 'no-store',
      },
    })
  }
}

function checkCall(value: unknown): Call | string {
  if (!isRecord(value) || value.jsonrpc !== '2.0' || typeof value.method !== 'string')
    return 'Not a JSON-RPC 2.0 call'
  const id = value.id ?? null
  if (id !== null && typeof id !== 'string' && typeof id !== 'number') return 'Bad id'
  const check = Object.hasOwn(ALLOWED, value.method) ? ALLOWED[value.method] : undefined
  if (!check) return `Method not allowed: ${value.method.slice(0, 64)}`
  const problem = check(value.params)
  if (problem) return `${value.method}: ${problem}`
  return {
    jsonrpc: '2.0',
    id,
    method: value.method,
    ...(value.params === undefined ? {} : { params: value.params }),
  }
}

const idOf = (value: unknown) =>
  isRecord(value) && (typeof value.id === 'string' || typeof value.id === 'number')
    ? value.id
    : null

function refuse(
  status: number,
  code: number,
  message: string,
  headers: Record<string, string> = {},
  id: string | number | null = null,
): Response {
  return Response.json(
    { jsonrpc: '2.0', id, error: { code, message } },
    { status, headers: { 'cache-control': 'no-store', ...headers } },
  )
}

/** Removes the key, and its URL-encoded form, from upstream text before it is answered. */
function scrub(text: string, key: string): string {
  let clean = text.split(key).join('[redacted]')
  const encoded = encodeURIComponent(key)
  if (encoded !== key) clean = clean.split(encoded).join('[redacted]')
  return clean
}

/**
 * The production domain, this deployment's own Vercel URLs (a preview's page and its function
 * are one deployment, so `VERCEL_URL` / `VERCEL_BRANCH_URL` name exactly this project's
 * previews), and localhost on any port.
 */
function allowedOrigins(env: Record<string, string | undefined>): Set<string> {
  const hosts = [env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL]
  return new Set([
    PRODUCTION_ORIGIN,
    ...hosts.filter((host): host is string => !!host).map((host) => `https://${host}`),
  ])
}

function isAllowedOrigin(origin: string, allowed: Set<string>): boolean {
  if (allowed.has(origin)) return true
  try {
    const url = new URL(origin)
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]') &&
      url.origin === origin
    )
  } catch {
    return false
  }
}

/** Vercel sets `x-real-ip` to the client's address; `x-forwarded-for`'s first entry otherwise. */
function clientIp(request: Request): string {
  const real = request.headers.get('x-real-ip')
  if (real) return real.trim()
  const forwarded = request.headers.get('x-forwarded-for')
  return forwarded?.split(',')[0]?.trim() || 'unknown'
}

/** A fixed-window counter per IP, held in this instance's memory only. */
function ipCounter(now: () => number) {
  const windows = new Map<string, { start: number; count: number }>()
  return {
    /** Counts `calls` against `ip`; false once its window is over the limit. */
    take(ip: string, calls: number): boolean {
      const at = now()
      if (windows.size > 10_000) {
        for (const [key, window] of windows)
          if (at - window.start >= IP_LIMIT.windowMs) windows.delete(key)
      }
      const window = windows.get(ip)
      if (!window || at - window.start >= IP_LIMIT.windowMs) {
        windows.set(ip, { start: at, count: calls })
        return calls <= IP_LIMIT.calls
      }
      window.count += calls
      return window.count <= IP_LIMIT.calls
    },
  }
}

/** The body as text, or null once it passes `max` bytes (whatever Content-Length claims). */
async function readCapped(request: Request, max: number): Promise<string | null> {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) return null
  if (!request.body) return ''
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

// Vercel's Web-standard `fetch` export: one handler for every HTTP method, on Node.js.
export default {
  fetch: createRpcHandler({ env: process.env, fetch: globalThis.fetch }),
}
