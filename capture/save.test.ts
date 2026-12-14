import { describe, expect, it } from 'vitest'
import { createSaveHandler } from './save.ts'

const KEY = '3f9c1e7a-55b2-4d8e-9a61-0c2b7d4e8f10'
const AT = '2026-12-15T09:30:00.000Z'

const capture = (body: unknown = { jsonrpc: '2.0', id: 1, result: 367802115 }) => ({
  capturedAt: AT,
  note: 'Block height.',
  request: { url: 'https://routescope.marcinsieradzki.com/api/rpc' },
  response: { status: 200, headers: { 'content-type': 'application/json' }, body },
})

function setup() {
  const written = new Map<string, string>()
  const save = createSaveHandler({
    env: { HELIUS_API_KEY: KEY },
    write: async (file, text) => {
      written.set(file, text)
    },
    format: async (text) => text,
  })
  const post = (payload: unknown) =>
    save(
      new Request('http://localhost:5173/capture/save', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    )
  return { written, post }
}

describe('saving a Capture into fixtures/', () => {
  it('writes it under fixtures/ by the name of the fixture it replaces', async () => {
    const { written, post } = setup()
    const response = await post({ file: 'rpc/get-block-height.json', capture: capture() })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ saved: 'fixtures/rpc/get-block-height.json' })
    expect(JSON.parse(written.get('rpc/get-block-height.json')!)).toEqual(capture())
  })

  it('refuses a Capture that contains the Helius key, anywhere', async () => {
    const { written, post } = setup()
    const leaky = capture({
      jsonrpc: '2.0',
      id: 1,
      error: { code: -32000, message: `upstream https://mainnet.helius-rpc.com/?api-key=${KEY}` },
    })
    const response = await post({ file: 'rpc/get-block-height.json', capture: leaky })
    expect(response.status).toBe(422)
    expect(await response.text()).not.toContain(KEY)
    expect(written.size).toBe(0)
  })

  it('refuses an api-key parameter even when the key is not set here', async () => {
    const written = new Map<string, string>()
    const save = createSaveHandler({
      env: {},
      write: async (file, text) => void written.set(file, text),
      format: async (text) => text,
    })
    const leaky = capture({ message: 'https://mainnet.helius-rpc.com/?api-key=anything' })
    const response = await save(
      new Request('http://localhost/capture/save', {
        method: 'POST',
        body: JSON.stringify({ file: 'rpc/get-balance.json', capture: leaky }),
      }),
    )
    expect(response.status).toBe(422)
    expect(written.size).toBe(0)
  })

  it('writes only fixture names: no other folder, no path out of fixtures/', async () => {
    const { written, post } = setup()
    for (const file of [
      '../.env.local',
      'rpc/../../package.json',
      'base/eth-get-balance.json',
      'jupiter/Build.json',
      'jupiter/build.txt',
      '/etc/passwd',
    ])
      expect((await post({ file, capture: capture() })).status).toBe(400)
    expect(written.size).toBe(0)
  })

  it('refuses a file that is not a Capture with its date', async () => {
    const { written, post } = setup()
    const handMade = { ...capture(), capturedAt: 'hand-made' }
    expect((await post({ file: 'rpc/get-balance.json', capture: handMade })).status).toBe(400)
    expect((await post({ file: 'rpc/get-balance.json', capture: { note: 'x' } })).status).toBe(400)
    expect((await post({ file: 'rpc/get-balance.json' })).status).toBe(400)
    expect(written.size).toBe(0)
  })

  it('answers only POST', async () => {
    const { written } = setup()
    const save = createSaveHandler({
      env: {},
      write: async (file, text) => void written.set(file, text),
      format: async (text) => text,
    })
    expect((await save(new Request('http://localhost/capture/save'))).status).toBe(405)
  })

  it('saves the file formatted as the repo formats JSON, ending in a newline', async () => {
    const written = new Map<string, string>()
    const save = createSaveHandler({
      env: {},
      write: async (file, text) => void written.set(file, text),
      format: async (text) => `formatted:${text}`,
    })
    await save(
      new Request('http://localhost/capture/save', {
        method: 'POST',
        body: JSON.stringify({ file: 'rpc/get-block-height.json', capture: capture() }),
      }),
    )
    const text = written.get('rpc/get-block-height.json')!
    expect(text.startsWith('formatted:{\n  "capturedAt"')).toBe(true)
    expect(text.endsWith('}\n')).toBe(true)
  })
})
