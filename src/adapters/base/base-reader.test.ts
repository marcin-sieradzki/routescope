import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import ethCall from '../../../fixtures/base/eth-call-usdc-balance-of.json'
import getBalance from '../../../fixtures/base/eth-get-balance.json'
import { createBaseReader, type Eip1193Provider } from './base-reader.ts'

const ADDRESS = getBalance.request.body.params[0] as string

/** Phantom's EVM provider: `allowed` answers `eth_accounts`; `answer` is the prompt's outcome. */
function fakeProvider({
  allowed = false,
  answer = 'approve',
}: { allowed?: boolean; answer?: 'approve' | 'reject' } = {}) {
  const methods: string[] = []
  const provider: Eip1193Provider = {
    async request({ method }) {
      methods.push(method)
      if (method === 'eth_accounts') return allowed ? [ADDRESS] : []
      if (method === 'eth_requestAccounts') {
        if (answer === 'reject')
          throw Object.assign(new Error('User rejected the request.'), { code: 4001 })
        allowed = true
        return [ADDRESS]
      }
      throw new Error(`unexpected ${method}`)
    },
  }
  return { provider, methods }
}

/** A window where Phantom announces itself through EIP-6963. */
function announcing(provider: Eip1193Provider, rdns = 'app.phantom') {
  const events = new EventTarget()
  events.addEventListener('eip6963:requestProvider', () =>
    events.dispatchEvent(
      new CustomEvent('eip6963:announceProvider', {
        detail: { info: { rdns, name: 'Phantom', uuid: '1', icon: '' }, provider },
      }),
    ),
  )
  return events
}

interface RpcCall {
  id: number
  method: string
  params: unknown[]
}

/** Base's RPC, answered from the saved responses; every call logged. */
function fakeBaseRpc({ status = 200 }: { status?: number } = {}) {
  const urls: string[] = []
  const calls: RpcCall[] = []
  const fetch = (async (url: string, init?: RequestInit) => {
    urls.push(url)
    if (status !== 200) return new Response('bad gateway', { status })
    const body = JSON.parse(await new Response(init?.body).text()) as RpcCall | RpcCall[]
    const reply = (call: RpcCall) => {
      calls.push(call)
      const answer = call.method === 'eth_getBalance' ? getBalance : ethCall
      if (call.method === 'eth_call') {
        const [tx] = call.params as [{ to: string; data: string }]
        const saved = ethCall.request.body.params[0] as { to: string; data: string }
        expect(tx.to.toLowerCase()).toBe(saved.to)
        expect(tx.data.toLowerCase()).toBe(saved.data)
      } else expect(call.method).toBe('eth_getBalance')
      return { ...answer.response.body, id: call.id }
    }
    return Response.json(Array.isArray(body) ? body.map(reply) : reply(body))
  }) as typeof globalThis.fetch
  return { fetch, urls, calls }
}

describe('Base reader', () => {
  it('reads the address and ETH and USDC when Phantom already allowed this site', async () => {
    const { provider, methods } = fakeProvider({ allowed: true })
    const rpc = fakeBaseRpc()
    const reader = createBaseReader({ events: announcing(provider), fetch: rpc.fetch })

    expect(await reader.address()).toEqual({ kind: 'allowed', address: ADDRESS })
    expect(await reader.balances(ADDRESS)).toEqual({
      kind: 'ok',
      value: { eth: 420_000_000_000_000_000n, usdc: 310_000_000n },
    })
    expect(methods).toEqual(['eth_accounts'])
    expect(new Set(rpc.urls)).toEqual(new Set(['https://mainnet.base.org']))
    // The network is static: no eth_chainId.
    expect(rpc.calls.map((c) => c.method).sort()).toEqual(['eth_call', 'eth_getBalance'])
  })

  it('says not yet allowed without prompting, and asks only when told to', async () => {
    const { provider, methods } = fakeProvider()
    const reader = createBaseReader({ events: announcing(provider), fetch: fakeBaseRpc().fetch })

    expect(await reader.address()).toEqual({ kind: 'not-allowed' })
    expect(methods).toEqual(['eth_accounts'])
    expect(await reader.ask()).toEqual({ kind: 'allowed', address: ADDRESS })
    expect(methods).toEqual(['eth_accounts', 'eth_requestAccounts'])
  })

  it('says refused when the person rejects the prompt', async () => {
    const { provider } = fakeProvider({ answer: 'reject' })
    const reader = createBaseReader({ events: announcing(provider), fetch: fakeBaseRpc().fetch })

    expect(await reader.ask()).toEqual({ kind: 'refused' })
    expect(await reader.address()).toEqual({ kind: 'not-allowed' })
  })

  it('falls back to window.phantom.ethereum when nothing announces Phantom', async () => {
    const other = fakeProvider({ allowed: true })
    const { provider } = fakeProvider({ allowed: true })
    const reader = createBaseReader({
      events: announcing(other.provider, 'io.metamask'),
      phantom: () => provider,
      fetch: fakeBaseRpc().fetch,
    })

    expect(await reader.address()).toEqual({ kind: 'allowed', address: ADDRESS })
    expect(other.methods).toEqual([])
  })

  it('finds no provider when Phantom has no EVM side', async () => {
    const reader = createBaseReader({ events: new EventTarget(), fetch: fakeBaseRpc().fetch })

    expect(await reader.address()).toEqual({ kind: 'no-provider' })
    expect(await reader.ask()).toEqual({ kind: 'no-provider' })
  })

  it('says unavailable when Base’s RPC fails', async () => {
    const { provider } = fakeProvider({ allowed: true })
    const reader = createBaseReader({
      events: announcing(provider),
      fetch: fakeBaseRpc({ status: 502 }).fetch,
    })

    expect(await reader.balances(ADDRESS)).toEqual({ kind: 'unavailable' })
  })
})

describe('ethers', () => {
  it('stays out of the first load: only the lazy ethers-balances chunk imports it', () => {
    const src = fileURLToPath(new URL('../../', import.meta.url))
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
      (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file),
    )
    const importers = files.filter((file) =>
      /from 'ethers'/.test(readFileSync(join(src, file), 'utf8')),
    )
    expect(importers).toEqual([join('adapters', 'base', 'ethers-balances.ts')])
    const staticImporters = files.filter((file) =>
      /from '[^']*ethers-balances(\.ts)?'/.test(readFileSync(join(src, file), 'utf8')),
    )
    expect(staticImporters).toEqual([])
  })
})
