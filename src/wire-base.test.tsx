import { getWallets } from '@wallet-standard/app'
import type { Wallet, WalletAccount } from '@wallet-standard/base'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import type { Eip1193Provider } from './adapters/base/base-reader.ts'
import { replay } from './adapters/jupiter/replay.ts'
import oneSol from '../fixtures/jupiter/build-1-sol-usdc.json'
import { fakeClock } from './test-clock.ts'
import { memoryStorage, noWallet, PROXY } from './test-wiring.ts'
import { BasePanel } from './view/BasePanel.tsx'
import { wire } from './wire.ts'

const ALICE = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'

const readOut = (html: string) =>
  html
    .replace(/<(span|svg|div)[^>]*aria-hidden="true"[^>]*>.*?<\/\1>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** A Solana wallet as Wallet Standard sees it, already trusting this site. */
function solanaWallet(name: string): Wallet {
  const account: WalletAccount = {
    address: ALICE,
    publicKey: new Uint8Array(32),
    chains: ['solana:mainnet'],
    features: ['solana:signAndSendTransaction'],
  }
  return {
    version: '1.0.0',
    name,
    icon: 'data:image/svg+xml;base64,PHN2Zy8+',
    chains: ['solana:mainnet'],
    accounts: [account],
    features: {
      'standard:connect': { version: '1.0.0', connect: async () => ({ accounts: [account] }) },
      'solana:signAndSendTransaction': {
        version: '1.0.0',
        supportedTransactionVersions: [0],
        signAndSendTransaction: async () => [],
      },
    },
  }
}

/** Phantom's EVM side, not yet allowed on this site; every method logged. */
function phantomEvm() {
  const methods: string[] = []
  const provider: Eip1193Provider = {
    async request({ method }) {
      methods.push(method)
      return []
    },
  }
  return { provider, methods }
}

/** Jupiter from saved answers; Base's RPC and the proxy must not be called. */
function network() {
  const urls: string[] = []
  const fetch = (async (url: string) => {
    urls.push(url)
    if (url.includes('base.org')) throw new Error('No test calls Base')
    if (url === PROXY) return Response.json([])
    return replay(oneSol)
  }) as typeof globalThis.fetch
  return { fetch, urls }
}

const unregister: (() => void)[] = []
afterEach(() => {
  while (unregister.length) unregister.pop()!()
})

describe('the Base panel, wired', () => {
  it('shows pretend Base balances in demo, with no network', async () => {
    const { fetch, urls } = network()
    const { wallet, base } = wire({ ...noWallet(), fetch, clock: fakeClock(), demo: true })
    wallet.start()
    await settle()

    expect(base.store.getState().status).toBe('ready')
    const panel = readOut(renderToStaticMarkup(<BasePanel base={base.store.getState()} />))
    expect(panel).toContain('Base ETH and USDC 0xdE…0d3e')
    expect(panel).toContain('ETH 1.2500')
    expect(panel).toContain('USDC 2,400.00')
    expect(urls).toEqual([])
  })

  it('offers "Show Base balances" for Phantom without prompting', async () => {
    const { fetch } = network()
    const evm = phantomEvm()
    unregister.push(getWallets().register(solanaWallet('Phantom')))
    const { wallet, base } = wire({
      fetch,
      clock: fakeClock(),
      rpcUrl: PROXY,
      wallets: getWallets(),
      storage: memoryStorage({ 'routescope:wallet': 'Phantom' }),
      ethereum: { phantom: () => evm.provider },
    })
    wallet.start()
    await settle()

    expect(base.store.getState().status).toBe('ask')
    expect(evm.methods).toEqual(['eth_accounts'])
    const panel = readOut(renderToStaticMarkup(<BasePanel base={base.store.getState()} />))
    expect(panel).toContain('Show Base balances')
  })

  it('stays hidden for a wallet other than Phantom', async () => {
    const { fetch } = network()
    const evm = phantomEvm()
    unregister.push(getWallets().register(solanaWallet('Backpack')))
    const { wallet, base } = wire({
      fetch,
      clock: fakeClock(),
      rpcUrl: PROXY,
      wallets: getWallets(),
      storage: memoryStorage({ 'routescope:wallet': 'Backpack' }),
      ethereum: { phantom: () => evm.provider },
    })
    wallet.start()
    await settle()

    expect(wallet.store.getState().account?.wallet).toBe('Backpack')
    expect(base.store.getState().status).toBe('hidden')
    expect(evm.methods).toEqual([])
    expect(renderToStaticMarkup(<BasePanel base={base.store.getState()} />)).toBe('')
  })
})
