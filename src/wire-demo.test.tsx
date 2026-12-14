import { getWallets } from '@wallet-standard/app'
import type { Wallet, WalletAccount } from '@wallet-standard/base'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import fiveThousandSol from '../fixtures/jupiter/build-5000-sol-usdc.json'
import oneSol from '../fixtures/jupiter/build-1-sol-usdc.json'
import { replay, type SavedAnswer } from './adapters/jupiter/replay.ts'
import type { WalletRegistry } from './adapters/wallet/wallet-standard.ts'
import { routeOf } from './flow/route.ts'
import { fakeClock } from './test-clock.ts'
import { memoryStorage, PROXY } from './test-wiring.ts'
import { RoutePanel } from './view/RoutePanel.tsx'
import { SwapCard } from './view/SwapCard.tsx'
import { WalletPanel } from './view/WalletPanel.tsx'
import { bootMode, demoHref, leaveDemo } from './demo-url.ts'
import { wire } from './wire.ts'

const PLACEHOLDER = '2UviS61zvbaMAAGRbU23HrDiGwS64Hj59D95KaPn7GR1'

const readOut = (html: string) =>
  html
    .replace(/<(span|svg|div)[^>]*aria-hidden="true"[^>]*>.*?<\/\1>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')

/** Wallet Standard's registry; any use is logged. */
function watchedRegistry() {
  const used: string[] = []
  const wallets: WalletRegistry = {
    get: () => {
      used.push('get')
      return [] as Wallet[]
    },
    on: () => {
      used.push('on')
      return () => {}
    },
  }
  return { wallets, used }
}

/** Jupiter answered from saved `/build` answers by Pay amount, or failing; every URL logged. */
function network({ jupiter }: { jupiter: 'answers' | 'fails' }) {
  const urls: string[] = []
  const byAmount: Record<string, SavedAnswer> = {
    '1000000000': oneSol,
    '5000000000000': fiveThousandSol,
  }
  const fetch = (async (url: string) => {
    urls.push(url)
    if (url === PROXY) throw new Error('The demo must never call the RPC proxy')
    if (jupiter === 'fails') throw new TypeError('Failed to fetch')
    const { searchParams } = new URL(url)
    if (searchParams.has('dexes')) return new Response('{}', { status: 503 })
    if (url.includes('/price/v3')) return Response.json({})
    return replay(byAmount[searchParams.get('amount')!]!)
  }) as typeof globalThis.fetch
  return { fetch, urls }
}

async function boot(jupiter: 'answers' | 'fails', demo: boolean) {
  const clock = fakeClock()
  const net = network({ jupiter })
  const registry = watchedRegistry()
  const storage = memoryStorage({ 'routescope:wallet': 'Phantom' })
  const app = wire({
    fetch: net.fetch,
    clock,
    rpcUrl: PROXY,
    wallets: registry.wallets,
    storage,
    demo,
  })
  app.wallet.start()
  app.quotes.start()
  for (let i = 0; i < 4; i++) await clock.advance(2200)
  app.quotes.stop()
  return { ...app, ...net, registry, storage }
}

describe('?demo, wired end to end', () => {
  it('opens straight into the Demo wallet on 5,000 SOL to USDC with the Split drawn', async () => {
    const { quotes, wallet, mode } = await boot('answers', true)
    expect(mode).toBe('demo')
    expect(wallet.store.getState().account).toEqual({ wallet: 'Demo wallet', address: PLACEHOLDER })
    const state = quotes.store.getState()
    expect(state.payAmount).toBe(5_000_000_000_000n)
    expect(state.pay.symbol).toBe('SOL')
    expect(state.receive.symbol).toBe('USDC')
    expect(routeOf(state)?.steps).toHaveLength(4)
    const route = readOut(renderToStaticMarkup(<RoutePanel state={state} />))
    expect(route).toContain('Route 4 pools')
    expect(route).toContain('SOL → BisonFi → USDC 52.2%')
  })

  it('shows pretend balances and makes no RPC proxy call, nor touches an installed wallet', async () => {
    const { quotes, wallet, urls, registry, storage } = await boot('answers', true)
    wallet.store.getState().refreshBalances()
    await wallet.store.getState().disconnect()
    await wallet.store.getState().connect('Demo wallet')
    expect(urls.filter((url) => url === PROXY)).toEqual([])
    expect(urls.every((url) => url.startsWith('https://api.jup.ag/'))).toBe(true)
    expect(registry.used).toEqual([])
    // The remembered real wallet is left as it was.
    expect(storage.items.get('routescope:wallet')).toBe('Phantom')
    const panel = readOut(
      renderToStaticMarkup(
        <WalletPanel wallet={wallet.store.getState()} quotes={quotes.store.getState()} />,
      ),
    )
    expect(panel).toContain('SOL 6,000')
    expect(panel).toContain('USDC 50,000')
    expect(panel).toContain('Demo wallet')
  })

  it('with Jupiter failing, shows the Recorded quote labelled with its date', async () => {
    const { quotes } = await boot('fails', true)
    const state = quotes.store.getState()
    expect(state.status).toBe('live')
    expect(routeOf(state)?.steps).toHaveLength(4)
    const card = readOut(renderToStaticMarkup(<SwapCard state={state} />))
    expect(card).toContain('Recorded quote, hand-made sample')
    expect(card).toContain('You receive 289,928.03')
  })

  it('outside demo, with Jupiter failing, shows no Recorded quote', async () => {
    const { quotes, wallet, mode } = await boot('fails', false)
    expect(mode).toBe('live')
    expect(wallet.store.getState().account).toBeNull()
    const state = quotes.store.getState()
    expect(state.status).toBe('stale')
    expect(state.quote).toBeNull()
    expect(readOut(renderToStaticMarkup(<SwapCard state={state} />))).not.toContain('Recorded')
  })
})

/** Phantom as Wallet Standard sees it, already trusting this site. */
function phantom(): Wallet {
  const account: WalletAccount = {
    address: '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi',
    publicKey: new Uint8Array(32),
    chains: ['solana:mainnet'],
    features: ['solana:signAndSendTransaction'],
  }
  return {
    version: '1.0.0',
    name: 'Phantom',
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

const unregister: (() => void)[] = []
afterEach(() => {
  while (unregister.length) unregister.pop()!()
})

describe('entering and leaving demo', () => {
  const SITE = 'https://routescope.marcinsieradzki.com/'

  it('enters by adding ?demo to the URL, which boots into demo', () => {
    const session = memoryStorage()
    const href = demoHref(SITE, true)
    expect(href).toBe(`${SITE}?demo`)
    expect(bootMode(href, session)).toEqual({ demo: true, reconnect: true })
    expect(bootMode(`${SITE}?theme=light&demo`, session).demo).toBe(true)
    expect(bootMode(SITE, session)).toEqual({ demo: false, reconnect: true })
  })

  it('leaving returns to the live app with no wallet connected, even a remembered Phantom', async () => {
    const session = memoryStorage()
    const href = leaveDemo(`${SITE}?demo`, session)
    expect(href).toBe(SITE)
    const mode = bootMode(href, session)
    expect(mode).toEqual({ demo: false, reconnect: false })

    unregister.push(getWallets().register(phantom()))
    const clock = fakeClock()
    const { fetch, urls } = network({ jupiter: 'answers' })
    const storage = memoryStorage({ 'routescope:wallet': 'Phantom' })
    const app = wire({
      fetch,
      clock,
      rpcUrl: PROXY,
      wallets: getWallets(),
      storage,
      demo: mode.demo,
    })
    app.wallet.start({ reconnect: mode.reconnect })
    app.quotes.start()
    await clock.advance(0)
    app.quotes.stop()
    expect(app.mode).toBe('live')
    expect(app.wallet.store.getState().account).toBeNull()
    expect(app.wallet.store.getState().wallets.map((w) => w.name)).toEqual(['Phantom'])
    expect(app.quotes.store.getState().payAmount).toBe(1_000_000_000n)
    expect(urls.filter((url) => url === PROXY)).toEqual([])
    // Phantom is still remembered, so the next visit reconnects silently.
    expect(storage.items.get('routescope:wallet')).toBe('Phantom')
    expect(bootMode(SITE, session)).toEqual({ demo: false, reconnect: true })
  })
})
