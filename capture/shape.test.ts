import { describe, expect, it } from 'vitest'
import { FIXTURE_RPC_URL, toCapture } from './shape.ts'

const AT = '2026-12-15T09:30:00.000Z'

describe('a response shaped into a Capture', () => {
  it('keeps the JSON body, the status and only the headers the fixtures carry', async () => {
    const response = new Response(
      JSON.stringify({ inAmount: '1000000000', outAmount: '57990412' }),
      {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'x-ratelimit-remaining': '29',
          'x-ratelimit-reset': '1797246010',
          'set-cookie': 'session=abc',
          'cf-ray': '8f1c2d3e4f5a6b7c-CPH',
        },
      },
    )
    const capture = await toCapture({
      request: { url: 'https://api.jup.ag/swap/v2/build?amount=1000000000' },
      response,
      note: 'The 1 SOL preset.',
      capturedAt: AT,
    })
    expect(capture).toEqual({
      capturedAt: AT,
      note: 'The 1 SOL preset.',
      request: { url: 'https://api.jup.ag/swap/v2/build?amount=1000000000' },
      response: {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'x-ratelimit-remaining': '29',
          'x-ratelimit-reset': '1797246010',
        },
        body: { inAmount: '1000000000', outAmount: '57990412' },
      },
    })
    // The same key order as the hand-made fixtures, so a Capture replaces one with a small diff.
    expect(Object.keys(capture)).toEqual(['capturedAt', 'note', 'request', 'response'])
  })

  it('keeps a body that is not JSON as text, as a 429 answers', async () => {
    const capture = await toCapture({
      request: { url: 'https://api.jup.ag/swap/v2/build?amount=1' },
      response: new Response('Too Many Requests', {
        status: 429,
        headers: { 'content-type': 'text/plain', 'x-ratelimit-remaining': '0' },
      }),
      note: '',
      capturedAt: AT,
    })
    expect(capture.response).toEqual({
      status: 429,
      headers: { 'content-type': 'text/plain', 'x-ratelimit-remaining': '0' },
      body: 'Too Many Requests',
    })
  })

  it('records a JSON-RPC call with its body, at the URL the app asks in production', async () => {
    const body = {
      jsonrpc: '2.0',
      id: 1,
      method: 'getBlockHeight',
      params: [{ commitment: 'confirmed' }],
    }
    const capture = await toCapture({
      request: { url: FIXTURE_RPC_URL, body },
      response: new Response('{"jsonrpc":"2.0","id":1,"result":367802115}', {
        headers: { 'content-type': 'application/json; charset=utf-8' },
      }),
      note: '',
      capturedAt: AT,
    })
    expect(FIXTURE_RPC_URL).toBe('https://routescope.marcinsieradzki.com/api/rpc')
    expect(capture.request).toEqual({ url: FIXTURE_RPC_URL, body })
    expect(capture.response.body).toEqual({ jsonrpc: '2.0', id: 1, result: 367802115 })
  })
})
