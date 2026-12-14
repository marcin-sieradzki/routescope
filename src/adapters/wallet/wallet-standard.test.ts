import { getWallets } from '@wallet-standard/app'
import type { Wallet, WalletAccount } from '@wallet-standard/base'
import { afterEach, describe, expect, it } from 'vitest'
import { createWalletStandard, type WalletPort } from './wallet-standard.ts'

const ICON = 'data:image/svg+xml;base64,PHN2Zy8+' as const
const ALICE = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'
const BOB = '7Fq3uM8Bq8xXo1yJ7nqQ5zU3v7vFdD9Yk5aS3tFzpVrB'

type ChangeListener = (properties: { accounts?: readonly WalletAccount[] }) => void

const account = (address: string): WalletAccount => ({
  address,
  publicKey: new Uint8Array(32),
  chains: ['solana:mainnet'],
  features: ['solana:signAndSendTransaction'],
})

/** A fake Wallet Standard wallet, driven by the test as a person would drive the extension. */
function fakeWallet(
  name: string,
  {
    canSend = true,
    approve = true,
    authorized = false,
  }: { canSend?: boolean; approve?: boolean; authorized?: boolean } = {},
) {
  let accounts: WalletAccount[] = []
  let approved = authorized
  const listeners = new Set<ChangeListener>()
  const connects: { silent?: boolean }[] = []
  const sent: { transaction: Uint8Array; chain: string; account: string }[] = []
  let signature: Uint8Array = new Uint8Array(64).fill(1)
  let rejectSend = false
  const rejection = () => Object.assign(new Error('User rejected the request.'), { code: 4001 })
  const wallet: Wallet = {
    version: '1.0.0',
    name,
    icon: ICON,
    chains: ['solana:mainnet', 'solana:devnet'],
    get accounts() {
      return accounts
    },
    features: {
      'standard:connect': {
        version: '1.0.0',
        async connect(input?: { silent?: boolean }) {
          connects.push(input ?? {})
          if (input?.silent && !approved) return { accounts: [] }
          if (!input?.silent && !approve) throw rejection()
          approved = true
          accounts = [account(ALICE)]
          return { accounts }
        },
      },
      'standard:disconnect': {
        version: '1.0.0',
        async disconnect() {
          accounts = []
        },
      },
      'standard:events': {
        version: '1.0.0',
        on(_event: 'change', listener: ChangeListener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      },
      ...(canSend && {
        'solana:signAndSendTransaction': {
          version: '1.0.0',
          supportedTransactionVersions: ['legacy', 0],
          async signAndSendTransaction(input: {
            transaction: Uint8Array
            chain: string
            account: WalletAccount
          }) {
            if (rejectSend) throw rejection()
            sent.push({
              transaction: input.transaction,
              chain: input.chain,
              account: input.account.address,
            })
            return [{ signature }]
          },
        },
      }),
    },
  }
  return {
    wallet,
    connects,
    sent,
    switchTo(address: string) {
      accounts = [account(address)]
      for (const listener of listeners) listener({ accounts })
    },
    lock() {
      accounts = []
      for (const listener of listeners) listener({ accounts })
    },
    signsWith(bytes: Uint8Array) {
      signature = bytes
    },
    rejectNextSend() {
      rejectSend = true
    },
    listening: () => listeners.size,
  }
}

const unregister: (() => void)[] = []
const register = (...wallets: Wallet[]) => unregister.push(getWallets().register(...wallets))

afterEach(() => {
  while (unregister.length) unregister.pop()!()
})

/** Counts the port's change notices. */
function watch(port: WalletPort) {
  const seen = { changes: 0 }
  port.subscribe(() => (seen.changes += 1))
  return seen
}

describe('Wallet port on Wallet Standard', () => {
  it('lists wallets that can sign and send, Phantom first, as they register', () => {
    const port = createWalletStandard({ wallets: getWallets() })
    const seen = watch(port)
    register(fakeWallet('Backpack').wallet, fakeWallet('Viewer only', { canSend: false }).wallet)
    expect(port.wallets().map((w) => w.name)).toEqual(['Backpack'])
    register(fakeWallet('Phantom').wallet)
    expect(port.wallets()).toEqual([
      { name: 'Phantom', icon: ICON },
      { name: 'Backpack', icon: ICON },
    ])
    expect(seen.changes).toBe(2)
  })

  it('connects to a wallet by name and holds its account', async () => {
    const phantom = fakeWallet('Phantom')
    register(phantom.wallet)
    const port = createWalletStandard({ wallets: getWallets() })
    const seen = watch(port)
    expect(port.account()).toBeNull()

    const answer = await port.connect('Phantom')
    expect(answer).toEqual({ kind: 'connected', account: { wallet: 'Phantom', address: ALICE } })
    expect(phantom.connects).toEqual([{}])
    expect(port.account()).toEqual({ wallet: 'Phantom', address: ALICE })
    expect(seen.changes).toBe(1)
  })

  it('reconnects silently to a wallet that already allowed this site', async () => {
    const phantom = fakeWallet('Phantom', { authorized: true })
    register(phantom.wallet)
    const port = createWalletStandard({ wallets: getWallets() })
    expect(await port.connect('Phantom', { silent: true })).toEqual({
      kind: 'connected',
      account: { wallet: 'Phantom', address: ALICE },
    })
    expect(phantom.connects).toEqual([{ silent: true }])
  })

  it('stays disconnected when a silent reconnect finds no allowed account', async () => {
    register(fakeWallet('Phantom').wallet)
    const port = createWalletStandard({ wallets: getWallets() })
    expect(await port.connect('Phantom', { silent: true })).toEqual({ kind: 'no-account' })
    expect(port.account()).toBeNull()
  })

  it('says the person rejected the connection in the wallet', async () => {
    register(fakeWallet('Phantom', { approve: false }).wallet)
    const port = createWalletStandard({ wallets: getWallets() })
    expect(await port.connect('Phantom')).toEqual({ kind: 'rejected' })
    expect(port.account()).toBeNull()
  })

  it('says when the named wallet is not installed', async () => {
    const port = createWalletStandard({ wallets: getWallets() })
    expect(await port.connect('Phantom')).toEqual({ kind: 'not-found' })
  })

  it('follows an account change in the wallet, and a lock to no account', async () => {
    const phantom = fakeWallet('Phantom')
    register(phantom.wallet)
    const port = createWalletStandard({ wallets: getWallets() })
    await port.connect('Phantom')
    const seen = watch(port)

    phantom.switchTo(BOB)
    expect(port.account()).toEqual({ wallet: 'Phantom', address: BOB })
    phantom.lock()
    expect(port.account()).toBeNull()
    expect(seen.changes).toBe(2)
  })

  it('disconnects: forgets the account, tells the wallet and stops listening to it', async () => {
    const phantom = fakeWallet('Phantom')
    register(phantom.wallet)
    const port = createWalletStandard({ wallets: getWallets() })
    await port.connect('Phantom')
    expect(phantom.listening()).toBe(1)

    await port.disconnect()
    expect(port.account()).toBeNull()
    expect(phantom.wallet.accounts).toEqual([])
    expect(phantom.listening()).toBe(0)
  })

  it('loses the account when its wallet unregisters', async () => {
    const phantom = fakeWallet('Phantom')
    const off = getWallets().register(phantom.wallet)
    const port = createWalletStandard({ wallets: getWallets() })
    await port.connect('Phantom')
    off()
    expect(port.wallets()).toEqual([])
    expect(port.account()).toBeNull()
  })

  it('signs and sends a transaction on mainnet and gives back the base58 signature', async () => {
    const phantom = fakeWallet('Phantom')
    register(phantom.wallet)
    const port = createWalletStandard({ wallets: getWallets() })
    await port.connect('Phantom')
    phantom.signsWith(new Uint8Array([0, 0, 1, 2, 255]))

    const transaction = new Uint8Array([9, 8, 7])
    expect(await port.signAndSend(transaction, ALICE)).toEqual({ kind: 'sent', signature: '11LiA' })
    expect(phantom.sent).toEqual([{ transaction, chain: 'solana:mainnet', account: ALICE }])
  })

  it('says the person rejected signing, and refuses to sign with no account', async () => {
    const phantom = fakeWallet('Phantom')
    register(phantom.wallet)
    const port = createWalletStandard({ wallets: getWallets() })
    expect(await port.signAndSend(new Uint8Array([1]), ALICE)).toEqual({
      kind: 'failed',
      message: 'No wallet connected',
    })
    await port.connect('Phantom')
    phantom.rejectNextSend()
    expect(await port.signAndSend(new Uint8Array([1]), ALICE)).toEqual({ kind: 'rejected' })
  })
  it('refuses to sign once the wallet switched away from the account the Swap was built for', async () => {
    const phantom = fakeWallet('Phantom')
    register(phantom.wallet)
    const port = createWalletStandard({ wallets: getWallets() })
    await port.connect('Phantom')
    phantom.switchTo(BOB)
    expect(await port.signAndSend(new Uint8Array([1]), ALICE)).toEqual({
      kind: 'failed',
      message: 'The wallet switched to another account. Review the swap again.',
    })
    expect(phantom.sent).toEqual([])
  })
})
