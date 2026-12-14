import { getWallets } from '@wallet-standard/app'
import type { Wallet, WalletAccount } from '@wallet-standard/base'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import oneSol from '../fixtures/jupiter/build-1-sol-usdc.json'
import prices from '../fixtures/jupiter/price-sol-jup.json'
import balance from '../fixtures/rpc/get-balance.json'
import tokenAccounts from '../fixtures/rpc/get-token-accounts-by-owner-token.json'
import token2022Accounts from '../fixtures/rpc/get-token-accounts-by-owner-token-2022.json'
import { replay } from './adapters/jupiter/replay.ts'
import { fakeClock } from './test-clock.ts'
import { memoryStorage, PROXY } from './test-wiring.ts'
import { SwapCard } from './view/SwapCard.tsx'
import { WalletPanel } from './view/WalletPanel.tsx'
import { wire } from './wire.ts'

const ALICE = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'

const readOut = (html: string) =>
  html
    .replace(/<(span|svg|div)[^>]*aria-hidden="true"[^>]*>.*?<\/\1>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')

/** Phantom as Wallet Standard sees it, already trusting this site. */
function phantom(): Wallet {
  const account: WalletAccount = {
    address: ALICE,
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

interface SavedRpc {
  request: { body: { method: string; params?: unknown } }
  response: { body: object }
}

/** Jupiter and the RPC proxy, answered from saved responses; every URL logged. */
function savedNetwork() {
  const urls: string[] = []
  const rpc = [balance, tokenAccounts, token2022Accounts] as SavedRpc[]
  const fetch = (async (url: string, init?: RequestInit) => {
    urls.push(url)
    if (url === PROXY) {
      const calls = JSON.parse(String(init?.body)) as {
        id: number
        method: string
        params: unknown
      }[]
      return Response.json(
        calls.map((call) => {
          const saved = rpc.find(
            (s) =>
              s.request.body.method === call.method &&
              JSON.stringify(s.request.body.params) === JSON.stringify(call.params),
          )!
          return { ...saved.response.body, id: call.id }
        }),
      )
    }
    return replay(url.includes('/price/v3') ? prices : oneSol)
  }) as typeof globalThis.fetch
  return { fetch, urls }
}

const unregister: (() => void)[] = []
afterEach(() => {
  while (unregister.length) unregister.pop()!()
})

describe('a returning Phantom user, wired end to end', () => {
  it('reconnects silently, quotes for the wallet, and shows its balances, Half, Max and its total', async () => {
    const clock = fakeClock()
    const { fetch, urls } = savedNetwork()
    unregister.push(getWallets().register(phantom()))
    const { quotes, wallet } = wire({
      fetch,
      clock,
      rpcUrl: PROXY,
      wallets: getWallets(),
      storage: memoryStorage({ 'routescope:wallet': 'Phantom' }),
    })
    wallet.start()
    quotes.start()
    // The best Quote, then the Single-DEX alternatives, then prices: one call per 2.2 s.
    for (let i = 0; i < 6; i++) await clock.advance(2200)
    quotes.stop()

    expect(wallet.store.getState().account).toEqual({ wallet: 'Phantom', address: ALICE })
    const builds = urls.filter((url) => url.includes('/swap/v2/build'))
    expect(new URL(builds.at(-1)!).searchParams.get('taker')).toBe(ALICE)
    expect(urls.filter((url) => url === PROXY)).toHaveLength(1)
    const priced = urls.find((url) => url.includes('/price/v3'))!
    expect(new URL(priced).searchParams.get('ids')?.split(',')).toEqual([
      'So11111111111111111111111111111111111111112',
      'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    ])

    const card = readOut(
      renderToStaticMarkup(
        <SwapCard
          state={quotes.store.getState()}
          wallet={wallet.store.getState()}
          setPayAmount={() => {}}
        />,
      ),
    )
    expect(card).toContain('You pay Balance 6.2184 Half Max')
    expect(card).toContain('You receive Balance 412.3852')
    expect(card).toContain('Review swap')
    expect(card).not.toContain('More than your balance')

    // 6.218403112 SOL at $57.98412, 412.38522 USDC, 1,250.5 JUP at $0.41207; PYUSD has no price.
    const panel = readOut(
      renderToStaticMarkup(
        <WalletPanel wallet={wallet.store.getState()} quotes={quotes.store.getState()} />,
      ),
    )
    expect(panel).toContain('Wallet $1,288.25')
    expect(panel).toContain('6anb…8Zhi Phantom')
    expect(panel).toContain('JUP 1,250.50 $515.29')
    expect(panel).toContain('leaves out 1 token without a price')
  })

  it('says "More than your balance" and "Not enough SOL" when the Pay amount is too big', async () => {
    const clock = fakeClock()
    const { fetch } = savedNetwork()
    unregister.push(getWallets().register(phantom()))
    const { quotes, wallet } = wire({
      fetch,
      clock,
      rpcUrl: PROXY,
      wallets: getWallets(),
      storage: memoryStorage(),
    })
    wallet.start()
    await wallet.store.getState().connect('Phantom')
    await clock.advance(0)
    quotes.store.getState().typePayAmount('7')

    const card = readOut(
      renderToStaticMarkup(
        <SwapCard
          state={quotes.store.getState()}
          wallet={wallet.store.getState()}
          setPayAmount={() => {}}
        />,
      ),
    )
    expect(card).toContain('More than your balance')
    expect(card).toContain('Not enough SOL')
  })
})
