import { describe, expect, it } from 'vitest'
import type { ConnectAnswer, ConnectedAccount, WalletEntry } from '../model/wallet.ts'
import { settle } from '../test-clock.ts'
import { memoryStorage } from '../test-wiring.ts'
import { createWalletFlow, type BalanceSource, type WalletSource } from './wallet.ts'

const ICON = 'data:image/svg+xml;base64,PHN2Zy8+'
const ALICE = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'
const BOB = '7Fq3uM8Bq8xXo1yJ7nqQ5zU3v7vFdD9Yk5aS3tFzpVrB'
const KEY = 'routescope:wallet'

/** A fake Wallet port: the test registers wallets and scripts what connecting answers. */
function fakePort() {
  let wallets: WalletEntry[] = []
  let account: ConnectedAccount | null = null
  const listeners = new Set<() => void>()
  const connects: { name: string; silent: boolean }[] = []
  let answer: (name: string, silent: boolean) => ConnectAnswer = (name) => ({
    kind: 'connected',
    account: { wallet: name, address: ALICE },
  })
  const notify = () => listeners.forEach((l) => l())
  const port: WalletSource = {
    wallets: () => wallets,
    account: () => account,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async connect(name, options) {
      const silent = options?.silent ?? false
      connects.push({ name, silent })
      const result = answer(name, silent)
      if (result.kind === 'connected') {
        account = result.account
        notify()
      }
      return result
    },
    async disconnect() {
      account = null
      notify()
    },
  }
  return {
    port,
    connects,
    register(...names: string[]) {
      wallets = [...wallets, ...names.map((name) => ({ name, icon: ICON }))]
      notify()
    },
    answers(next: typeof answer) {
      answer = next
    },
    switchTo(address: string) {
      account = { wallet: account!.wallet, address }
      notify()
    },
  }
}

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo'

/** A fake RPC adapter holding ALICE's balances as the saved responses give them. */
function savedRpc(): BalanceSource {
  return {
    async balances(owner) {
      if (owner !== ALICE) return { kind: 'unavailable', reason: 'network' }
      return {
        kind: 'ok',
        value: {
          lamports: 6_218_403_112n,
          tokens: [
            { address: 'u', mint: USDC, amount: 412_385_220n, decimals: 6, program: 'token' },
            { address: 'j', mint: JUP, amount: 1_250_500_000n, decimals: 6, program: 'token' },
            { address: 'p', mint: PYUSD, amount: 25_000_000n, decimals: 6, program: 'token-2022' },
          ],
        },
      }
    },
  }
}

/** A balance source that never answers until told, logging each owner and signal. */
function heldRpc() {
  const asked: { owner: string; signal?: AbortSignal }[] = []
  const pending: (() => void)[] = []
  const rpc: BalanceSource = {
    balances(owner, call) {
      asked.push({ owner, signal: call?.signal })
      return new Promise((resolve) =>
        pending.push(() =>
          resolve({ kind: 'ok', value: { lamports: BigInt(owner.length), tokens: [] } }),
        ),
      )
    },
  }
  return { rpc, asked, answerAll: () => pending.splice(0).forEach((answer) => answer()) }
}

describe('Wallet flow', () => {
  it('lists the wallets the port finds, as they register', () => {
    const fake = fakePort()
    const wallet = createWalletFlow({ port: fake.port, rpc: savedRpc(), storage: memoryStorage() })
    wallet.start()
    expect(wallet.store.getState().wallets).toEqual([])
    fake.register('Phantom')
    expect(wallet.store.getState().wallets).toEqual([{ name: 'Phantom', icon: ICON }])
  })

  it('connects, remembers the wallet, and reads its SOL and token balances', async () => {
    const fake = fakePort()
    fake.register('Phantom')
    const storage = memoryStorage()
    const wallet = createWalletFlow({ port: fake.port, rpc: savedRpc(), storage })
    wallet.start()

    const connecting = wallet.store.getState().connect('Phantom')
    expect(wallet.store.getState().connecting).toBe('Phantom')
    await connecting
    await settle()
    const state = wallet.store.getState()
    expect(state.connecting).toBeNull()
    expect(state.account).toEqual({ wallet: 'Phantom', address: ALICE })
    expect(fake.connects).toEqual([{ name: 'Phantom', silent: false }])
    expect(storage.items.get(KEY)).toBe('Phantom')
    expect(state.balances.status).toBe('ready')
    expect(state.balances.holdings?.lamports).toBe(6_218_403_112n)
    expect(state.balances.holdings?.tokens.map((t) => [t.mint, t.amount, t.program])).toEqual([
      [USDC, 412_385_220n, 'token'],
      [JUP, 1_250_500_000n, 'token'],
      [PYUSD, 25_000_000n, 'token-2022'],
    ])
  })

  it('reconnects silently to the remembered wallet, also when it registers late', async () => {
    const fake = fakePort()
    const storage = memoryStorage({ [KEY]: 'Phantom' })
    const wallet = createWalletFlow({ port: fake.port, rpc: savedRpc(), storage })
    wallet.start()
    fake.register('Backpack')
    expect(fake.connects).toEqual([])
    fake.register('Phantom')
    await settle()
    expect(fake.connects).toEqual([{ name: 'Phantom', silent: true }])
    expect(wallet.store.getState().account).toEqual({ wallet: 'Phantom', address: ALICE })
    fake.register('Solflare')
    expect(fake.connects).toHaveLength(1)
  })

  it('tries no reconnect without a remembered wallet, and stays quiet when it is not allowed', async () => {
    const fake = fakePort()
    fake.register('Phantom')
    createWalletFlow({ port: fake.port, rpc: savedRpc(), storage: memoryStorage() }).start()
    expect(fake.connects).toEqual([])

    fake.answers(() => ({ kind: 'no-account' }))
    const wallet = createWalletFlow({
      port: fake.port,
      rpc: savedRpc(),
      storage: memoryStorage({ [KEY]: 'Phantom' }),
    })
    wallet.start()
    await settle()
    expect(fake.connects).toEqual([{ name: 'Phantom', silent: true }])
    expect(wallet.store.getState()).toMatchObject({ account: null, problem: null })
  })

  it('says the connection was rejected in the wallet, and remembers nothing', async () => {
    const fake = fakePort()
    fake.register('Phantom')
    fake.answers(() => ({ kind: 'rejected' }))
    const storage = memoryStorage()
    const wallet = createWalletFlow({ port: fake.port, rpc: savedRpc(), storage })
    wallet.start()
    await wallet.store.getState().connect('Phantom')
    expect(wallet.store.getState()).toMatchObject({
      account: null,
      connecting: null,
      problem: { kind: 'rejected', wallet: 'Phantom' },
    })
    expect(storage.items.has(KEY)).toBe(false)
  })

  it('reads the new account’s balances when the account changes, dropping the old read', async () => {
    const fake = fakePort()
    fake.register('Phantom')
    const held = heldRpc()
    const wallet = createWalletFlow({ port: fake.port, rpc: held.rpc, storage: memoryStorage() })
    wallet.start()
    await wallet.store.getState().connect('Phantom')
    expect(wallet.store.getState().balances.status).toBe('loading')

    fake.switchTo(BOB)
    expect(held.asked.map((a) => a.owner)).toEqual([ALICE, BOB])
    expect(held.asked[0]!.signal?.aborted).toBe(true)
    expect(wallet.store.getState().account?.address).toBe(BOB)
    expect(wallet.store.getState().balances).toEqual({ status: 'loading', holdings: null })
    held.answerAll()
    await settle()
    expect(wallet.store.getState().balances.holdings?.lamports).toBe(BigInt(BOB.length))
  })

  it('disconnects: no account, no balances, nothing remembered', async () => {
    const fake = fakePort()
    fake.register('Phantom')
    const storage = memoryStorage()
    const wallet = createWalletFlow({ port: fake.port, rpc: savedRpc(), storage })
    wallet.start()
    await wallet.store.getState().connect('Phantom')
    await settle()
    await wallet.store.getState().disconnect()
    expect(wallet.store.getState()).toMatchObject({
      account: null,
      balances: { status: 'none', holdings: null },
    })
    expect(storage.items.has(KEY)).toBe(false)
  })

  it('says RPC unavailable when the proxy fails, and reads again on refresh', async () => {
    const fake = fakePort()
    fake.register('Phantom')
    let up = false
    const saved = savedRpc()
    const rpc: BalanceSource = {
      balances: (owner, call) =>
        up
          ? saved.balances(owner, call)
          : Promise.resolve({ kind: 'unavailable', reason: 'network' }),
    }
    const wallet = createWalletFlow({ port: fake.port, rpc, storage: memoryStorage() })
    wallet.start()
    await wallet.store.getState().connect('Phantom')
    await settle()
    expect(wallet.store.getState().balances).toEqual({ status: 'unavailable', holdings: null })

    up = true
    wallet.store.getState().refreshBalances()
    await settle()
    expect(wallet.store.getState().balances.status).toBe('ready')
  })
})
