import { getWallets } from '@wallet-standard/app'
import type { Wallet, WalletAccount } from '@wallet-standard/base'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import prices from '../fixtures/jupiter/price-sol-jup.json'
import forWallet from '../fixtures/review/build-1-sol-usdc-for-wallet.json'
import before from '../fixtures/review/get-multiple-accounts-1-sol-usdc.json'
import simulation from '../fixtures/review/simulate-1-sol-usdc.json'
import balance from '../fixtures/rpc/get-balance.json'
import tokenAccounts from '../fixtures/rpc/get-token-accounts-by-owner-token.json'
import token2022Accounts from '../fixtures/rpc/get-token-accounts-by-owner-token-2022.json'
import { replay } from './adapters/jupiter/replay.ts'
import { fakeClock } from './test-clock.ts'
import { memoryStorage, PROXY } from './test-wiring.ts'
import { SwapCard } from './view/SwapCard.tsx'
import { wire } from './wire.ts'

const ALICE = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'
const LAST_VALID = forWallet.response.body.blockhashWithMetadata.lastValidBlockHeight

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

interface Call {
  id: number
  method: string
  params: unknown
}

/** Jupiter and the RPC proxy, answered from saved responses; every RPC method logged. */
function savedNetwork() {
  const methods: string[] = []
  const saved = [balance, tokenAccounts, token2022Accounts]
  const answer = (call: Call) => {
    methods.push(call.method)
    const body =
      call.method === 'getMultipleAccounts'
        ? before.response.body
        : call.method === 'simulateTransaction'
          ? simulation.response.body
          : call.method === 'getBlockHeight'
            ? { jsonrpc: '2.0', result: LAST_VALID - 140 }
            : saved.find(
                (s) =>
                  s.request.body.method === call.method &&
                  JSON.stringify(s.request.body.params) === JSON.stringify(call.params),
              )!.response.body
    return { ...body, id: call.id }
  }
  const fetch = (async (url: string, init?: RequestInit) => {
    if (url === PROXY) {
      const body = JSON.parse(String(init?.body)) as Call | Call[]
      return Response.json(Array.isArray(body) ? body.map(answer) : answer(body))
    }
    return replay(url.includes('/price/v3') ? prices : forWallet)
  }) as typeof globalThis.fetch
  return { fetch, methods }
}

const unregister: (() => void)[] = []
afterEach(() => {
  while (unregister.length) unregister.pop()!()
})

describe('"Review swap", wired end to end', () => {
  it('opens the Review on the Quote built for the wallet, Simulates it and is ready to sign', async () => {
    const clock = fakeClock()
    const { fetch, methods } = savedNetwork()
    unregister.push(getWallets().register(phantom()))
    const app = wire({
      fetch,
      clock,
      rpcUrl: PROXY,
      wallets: getWallets(),
      storage: memoryStorage(),
    })
    app.wallet.start()
    await app.wallet.store.getState().connect('Phantom')
    app.quotes.start()
    await clock.advance(2200)
    expect(app.quotes.store.getState().quote?.taker).toBe(ALICE)

    const card = renderToStaticMarkup(
      <SwapCard
        state={app.quotes.store.getState()}
        wallet={app.wallet.store.getState()}
        openReview={app.openReview}
      />,
    )
    expect(card).toMatch(/<button[^>]*>Review swap<\/button>/)
    expect(card).not.toMatch(/<button[^>]*disabled[^>]*>Review swap/)

    app.openReview()
    // web3.js loads on demand (ADR 0014), outside the fake clock.
    await vi.waitFor(() => expect(app.review.store.getState().status).toBe('ready'))
    app.quotes.stop()
    app.review.store.getState().close()

    expect(methods.filter((m) => m === 'simulateTransaction')).toHaveLength(1)
    expect(app.review.store.getState().status).toBe('closed')
  })
})
