import { describe, expect, it } from 'vitest'
import { createRpcHandler } from './rpc.ts'

const KEY = 'helius-key-0f3a9c'
const PRODUCTION = 'https://routescope.marcinsieradzki.com'

/** A proxy handler whose upstream is answered by `answer`; it records what reached Helius. */
function proxyAnswering(
  answer: (body: unknown) => Response | Promise<Response> = (body) =>
    Response.json(echoResult(body)),
  env: Record<string, string | undefined> = { HELIUS_API_KEY: KEY },
) {
  const upstream: { url: string; body: unknown }[] = []
  let now = Date.UTC(2026, 11, 14, 12)
  const fetch = (async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body))
    upstream.push({ url, body })
    return answer(body)
  }) as typeof globalThis.fetch
  const handle = createRpcHandler({ env, fetch, now: () => now })
  return { handle, upstream, advance: (ms: number) => (now += ms) }
}

/** Helius' answer to each call: its id and a result naming its method. */
function echoResult(body: unknown) {
  const one = (call: { id: unknown; method: string }) => ({
    jsonrpc: '2.0',
    id: call.id,
    result: `ok:${call.method}`,
  })
  return Array.isArray(body) ? body.map(one) : one(body as { id: unknown; method: string })
}

const call = (method: string, params?: unknown, id: unknown = 1) => ({
  jsonrpc: '2.0',
  id,
  method,
  ...(params === undefined ? {} : { params }),
})

function post(
  body: unknown,
  { origin = PRODUCTION, ip = '203.0.113.7' }: { origin?: string | null; ip?: string } = {},
) {
  const headers = new Headers({ 'content-type': 'application/json', 'x-real-ip': ip })
  if (origin) headers.set('origin', origin)
  return new Request('https://routescope.marcinsieradzki.com/api/rpc', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

describe('RPC proxy handler', () => {
  it('forwards an allowed call to Helius mainnet with the key and answers with its result', async () => {
    const { handle, upstream } = proxyAnswering()
    const response = await handle(
      post(call('getBalance', ['9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin'])),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ jsonrpc: '2.0', id: 1, result: 'ok:getBalance' })
    expect(upstream).toEqual([
      {
        url: `https://mainnet.helius-rpc.com/?api-key=${KEY}`,
        body: call('getBalance', ['9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin']),
      },
    ])
  })

  it.each([
    ['getBalance', ['9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin', { commitment: 'confirmed' }]],
    [
      'getTokenAccountsByOwner',
      [
        '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
        { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
        { encoding: 'jsonParsed' },
      ],
    ],
    [
      'getTokenAccountsByOwner',
      [
        '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
        { programId: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' },
        { encoding: 'jsonParsed' },
      ],
    ],
    ['getMultipleAccounts', [keys(100), { encoding: 'base64' }]],
    [
      'simulateTransaction',
      ['AQAAAA==', { sigVerify: false, encoding: 'base64', accounts: { addresses: keys(3) } }],
    ],
    ['getSignatureStatuses', [keys(10), { searchTransactionHistory: true }]],
    ['getBlockHeight', [{ commitment: 'confirmed' }]],
    ['getBlockHeight', undefined],
    ['getRecentPrioritizationFees', [keys(2)]],
    ['getRecentPrioritizationFees', undefined],
  ])('allows %s', async (method, params) => {
    const { handle, upstream } = proxyAnswering()
    const response = await handle(post(call(method, params)))
    expect(response.status).toBe(200)
    expect(upstream).toHaveLength(1)
  })

  it.each([
    ['sendTransaction', ['AQAAAA==']],
    ['getAccountInfo', ['9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin']],
    ['getLatestBlockhash', []],
    ['getSlot', []],
    ['requestAirdrop', ['9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin', 1]],
    ['toString', []],
    ['__proto__', []],
  ])('refuses %s without calling Helius', async (method, params) => {
    const { handle, upstream } = proxyAnswering()
    const response = await handle(post(call(method, params, 7)))
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ jsonrpc: '2.0', id: 7, error: { code: -32600 } })
    expect(upstream).toEqual([])
  })

  it.each([
    ['getMultipleAccounts with 101 keys', call('getMultipleAccounts', [keys(101)])],
    [
      'a Simulation asking for 101 accounts after',
      call('simulateTransaction', ['AQAAAA==', { accounts: { addresses: keys(101) } }]),
    ],
    ['getSignatureStatuses for 11 signatures', call('getSignatureStatuses', [keys(11)])],
    [
      'getRecentPrioritizationFees for 129 accounts',
      call('getRecentPrioritizationFees', [keys(129)]),
    ],
    [
      'token accounts of another program',
      call('getTokenAccountsByOwner', [
        '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
        { programId: '11111111111111111111111111111111' },
      ]),
    ],
    [
      'token accounts by mint',
      call('getTokenAccountsByOwner', [
        '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin',
        { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
      ]),
    ],
    ['a call that is not JSON-RPC 2.0', { id: 1, method: 'getBalance', params: ['x'] }],
  ])('refuses %s', async (_, body) => {
    const { handle, upstream } = proxyAnswering()
    expect((await handle(post(body))).status).toBe(400)
    expect(upstream).toEqual([])
  })

  it('forwards a batch of up to 5 calls and answers each by its id', async () => {
    const { handle, upstream } = proxyAnswering()
    const batch = [1, 2, 3, 4, 5].map((id) => call('getBlockHeight', [], id))
    const response = await handle(post(batch))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(
      [1, 2, 3, 4, 5].map((id) => ({ jsonrpc: '2.0', id, result: 'ok:getBlockHeight' })),
    )
    expect(upstream[0]!.body).toEqual(batch)
  })

  it('refuses a batch of 6 calls, an empty batch, and a batch with one refused method', async () => {
    const { handle, upstream } = proxyAnswering()
    const six = [1, 2, 3, 4, 5, 6].map((id) => call('getBlockHeight', [], id))
    const mixed = [call('getBlockHeight', [], 1), call('sendTransaction', ['AQAAAA=='], 2)]
    for (const body of [six, [], mixed]) expect((await handle(post(body))).status).toBe(400)
    expect(upstream).toEqual([])
  })

  it('refuses a body over 16 KB, even without a Content-Length, and one that is not JSON', async () => {
    const { handle, upstream } = proxyAnswering()
    const padded = JSON.stringify(call('getBlockHeight', [{ padding: 'x'.repeat(16 * 1024) }]))
    const streamed = new Request('http://localhost:5173/api/rpc', {
      method: 'POST',
      headers: { origin: 'http://localhost:5173' },
      body: new Blob([padded]).stream(),
      duplex: 'half',
    } as RequestInit)
    expect(streamed.headers.get('content-length')).toBeNull()
    expect((await handle(post(padded))).status).toBe(413)
    expect((await handle(streamed)).status).toBe(413)
    expect((await handle(post('{"jsonrpc":'))).status).toBe(400)
    expect(upstream).toEqual([])
  })

  it('answers only POST', async () => {
    const { handle } = proxyAnswering()
    const get = new Request(`${PRODUCTION}/api/rpc`, { headers: { origin: PRODUCTION } })
    const response = await handle(get)
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('POST')
  })

  it.each([
    PRODUCTION,
    'http://localhost:5173',
    'http://127.0.0.1:4173',
    'https://routescope-a1b2c3d4e-marcin.vercel.app',
    'https://routescope-git-feature-marcin.vercel.app',
  ])('answers the Origin %s', async (origin) => {
    const { handle } = proxyAnswering(undefined, {
      HELIUS_API_KEY: KEY,
      VERCEL_URL: 'routescope-a1b2c3d4e-marcin.vercel.app',
      VERCEL_BRANCH_URL: 'routescope-git-feature-marcin.vercel.app',
    })
    expect((await handle(post(call('getBlockHeight'), { origin }))).status).toBe(200)
  })

  it.each([
    null,
    'https://evil.example',
    'https://routescope.marcinsieradzki.com.evil.example',
    'https://routescope-other-team.vercel.app',
    'http://routescope.marcinsieradzki.com',
    'null',
  ])('refuses the Origin %s without calling Helius', async (origin) => {
    const { handle, upstream } = proxyAnswering(undefined, {
      HELIUS_API_KEY: KEY,
      VERCEL_URL: 'routescope-a1b2c3d4e-marcin.vercel.app',
    })
    expect((await handle(post(call('getBlockHeight'), { origin }))).status).toBe(403)
    expect(upstream).toEqual([])
  })

  it('refuses an IP past 120 requests in 60 s, and answers it again in the next window', async () => {
    const { handle, advance } = proxyAnswering()
    for (let i = 0; i < 120; i++)
      expect((await handle(post(call('getBlockHeight'), { ip: '198.51.100.1' }))).status).toBe(200)
    const limited = await handle(post(call('getBlockHeight'), { ip: '198.51.100.1' }))
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('60')
    expect((await handle(post(call('getBlockHeight'), { ip: '198.51.100.2' }))).status).toBe(200)
    advance(60_000)
    expect((await handle(post(call('getBlockHeight'), { ip: '198.51.100.1' }))).status).toBe(200)
  })

  it('counts each call in a batch against the per-IP limit', async () => {
    const { handle } = proxyAnswering()
    const batch = [1, 2, 3, 4, 5].map((id) => call('getBlockHeight', [], id))
    for (let i = 0; i < 24; i++)
      expect((await handle(post(batch, { ip: '198.51.100.3' }))).status).toBe(200)
    // 120 calls in 24 batches: the next call is one too many.
    expect((await handle(post(call('getBlockHeight'), { ip: '198.51.100.3' }))).status).toBe(429)
  })

  it('passes an upstream error through, status and body, with the key scrubbed out', async () => {
    const lines: string[] = []
    const upstreamError = {
      jsonrpc: '2.0',
      id: 1,
      error: {
        code: -32429,
        message: `rate limited for https://mainnet.helius-rpc.com/?api-key=${KEY}`,
      },
    }
    const env = { HELIUS_API_KEY: KEY }
    const upstream = (async () =>
      Response.json(upstreamError, {
        status: 429,
        headers: { 'x-helius-key': KEY },
      })) as typeof globalThis.fetch
    const handle = createRpcHandler({ env, fetch: upstream, log: (line) => lines.push(line) })
    const response = await handle(post(call('getBlockHeight')))
    expect(response.status).toBe(429)
    const text = await response.text()
    expect(JSON.parse(text)).toEqual({
      ...upstreamError,
      error: {
        code: -32429,
        message: 'rate limited for https://mainnet.helius-rpc.com/?api-key=[redacted]',
      },
    })
    expectNoKey(text, response, lines)
  })

  it('answers "RPC unavailable" when Helius cannot be reached, never quoting the fetch error', async () => {
    const lines: string[] = []
    const unreachable = (async (url: string) => {
      throw new TypeError(`fetch failed: ${url}`, { cause: new Error(url) })
    }) as typeof globalThis.fetch
    const handle = createRpcHandler({
      env: { HELIUS_API_KEY: KEY },
      fetch: unreachable,
      log: (line) => lines.push(line),
    })
    const response = await handle(post(call('getBlockHeight')))
    expect(response.status).toBe(502)
    const text = await response.text()
    expect(JSON.parse(text).error.message).toBe('RPC unavailable')
    expectNoKey(text, response, lines)
    expect(lines).toEqual(['rpc: upstream unreachable (getBlockHeight)'])
  })

  it('answers "RPC unavailable" when HELIUS_API_KEY is not set', async () => {
    const { handle, upstream } = proxyAnswering(undefined, {})
    const response = await handle(post(call('getBlockHeight')))
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ error: { message: 'RPC unavailable' } })
    expect(upstream).toEqual([])
  })

  it('answers no Helius header, only its content type', async () => {
    const { handle } = proxyAnswering(() =>
      Response.json(
        { jsonrpc: '2.0', id: 1, result: 1 },
        { headers: { 'x-upstream-url': `https://mainnet.helius-rpc.com/?api-key=${KEY}` } },
      ),
    )
    const response = await handle(post(call('getBlockHeight')))
    expect(response.headers.get('x-upstream-url')).toBeNull()
    expect(response.headers.get('content-type')).toBe('application/json')
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
})

function keys(count: number): string[] {
  return Array.from(
    { length: count },
    (_, i) => `Key${String(i).padStart(3, '0')}1111111111111111111111111111111111`,
  )
}

function expectNoKey(text: string, response: Response, lines: string[]) {
  expect(text).not.toContain(KEY)
  for (const [, value] of response.headers) expect(value).not.toContain(KEY)
  for (const line of lines) expect(line).not.toContain(KEY)
}
