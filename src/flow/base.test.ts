import { describe, expect, it } from 'vitest'
import { createBaseFlow, type BaseSource } from './base.ts'

const ADDRESS = '0x4a1c8f3e2b7d6a5c9e0f1b2a3c4d5e6f7a8b9e2f'
const BALANCES = { eth: 420_000_000_000_000_000n, usdc: 310_000_000n }

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

function fakeSource({
  allowed = false,
  answer = 'approve',
  rpc = 'ok',
}: {
  allowed?: boolean
  answer?: 'approve' | 'reject' | 'none'
  rpc?: 'ok' | 'down'
} = {}) {
  const asked: string[] = []
  const source: BaseSource = {
    async address() {
      if (answer === 'none') return { kind: 'no-provider' }
      return allowed ? { kind: 'allowed', address: ADDRESS } : { kind: 'not-allowed' }
    },
    async ask() {
      asked.push('eth_requestAccounts')
      if (answer === 'reject') return { kind: 'refused' }
      allowed = true
      return { kind: 'allowed', address: ADDRESS }
    },
    async balances() {
      return rpc === 'ok' ? { kind: 'ok', value: BALANCES } : { kind: 'unavailable' }
    },
  }
  return {
    source,
    asked,
    heal: () => {
      rpc = 'ok'
    },
  }
}

describe('Base flow', () => {
  it('is hidden until Phantom or the Demo wallet is connected', async () => {
    const { source } = fakeSource({ allowed: true })
    const base = createBaseFlow({ source })
    expect(base.store.getState().status).toBe('hidden')
    base.follow(null)
    await settle()
    expect(base.store.getState().status).toBe('hidden')
  })

  it('shows the balances when the site is already allowed', async () => {
    const { source, asked } = fakeSource({ allowed: true })
    const base = createBaseFlow({ source })
    base.follow('alice')
    await settle()
    expect(base.store.getState()).toMatchObject({
      status: 'ready',
      address: ADDRESS,
      balances: BALANCES,
    })
    expect(asked).toEqual([])
  })

  it('never prompts without a press, then asks once pressed', async () => {
    const { source, asked } = fakeSource()
    const base = createBaseFlow({ source })
    base.follow('alice')
    await settle()
    expect(base.store.getState().status).toBe('ask')
    expect(asked).toEqual([])

    base.store.getState().show()
    expect(base.store.getState().status).toBe('asking')
    await settle()
    expect(asked).toEqual(['eth_requestAccounts'])
    expect(base.store.getState()).toMatchObject({ status: 'ready', balances: BALANCES })
  })

  it('keeps the button after a refusal', async () => {
    const { source, asked } = fakeSource({ answer: 'reject' })
    const base = createBaseFlow({ source })
    base.follow('alice')
    await settle()
    base.store.getState().show()
    await settle()
    expect(base.store.getState()).toMatchObject({ status: 'refused', balances: null })
    base.store.getState().show()
    await settle()
    expect(asked).toHaveLength(2)
  })

  it('stays hidden when Phantom has no EVM provider', async () => {
    const base = createBaseFlow({ source: fakeSource({ answer: 'none' }).source })
    base.follow('alice')
    await settle()
    expect(base.store.getState().status).toBe('hidden')
  })

  it('says unavailable when Base’s RPC fails, and retries', async () => {
    const fake = fakeSource({ allowed: true, rpc: 'down' })
    const base = createBaseFlow({ source: fake.source })
    base.follow('alice')
    await settle()
    expect(base.store.getState().status).toBe('unavailable')
    fake.heal()
    base.store.getState().retry()
    await settle()
    expect(base.store.getState()).toMatchObject({ status: 'ready', balances: BALANCES })
  })

  it('drops the panel when the wallet disconnects mid-read', async () => {
    const base = createBaseFlow({ source: fakeSource({ allowed: true }).source })
    base.follow('alice')
    base.follow(null)
    await settle()
    expect(base.store.getState()).toMatchObject({ status: 'hidden', balances: null })
  })
})
