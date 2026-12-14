// The Demo wallet (ADR 0009): a second implementation of the Wallet port, at a fixed placeholder
// address, holding pretend balances in memory. It never touches an installed wallet or the RPC
// proxy; it answers the wallet flow's balance reads itself, and the Demo chain writes its balances
// after a demo Swap.
import type { WalletBalances } from '../rpc/rpc.ts'
import { base58 } from '../solana/base58.ts'
import type { ConnectedAccount, WalletPort } from '../wallet/wallet-standard.ts'
import type { DemoOutcome } from './outcomes.ts'

export const DEMO_WALLET = 'Demo wallet'

const ICON =
  'data:image/svg+xml;base64,' +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="#5b7cff"/><path d="M8 11h16v12H8zM8 11l2-3h12l2 3M20 17h.01" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  )

const TOKEN_PROGRAM = 'token' as const

/** About 6,000 SOL and 50,000 USDC, so the 250 and 5,000 SOL sizes can be reviewed, plus some JUP and BONK. */
const START: WalletBalances = {
  lamports: 6_000_000_000_000n,
  tokens: [
    {
      address: '9psShAyvo6G2vMCRccgwJng4GzcVf1ZRmMjHJ141z8Dd',
      mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      amount: 50_000_000_000n,
      decimals: 6,
      program: TOKEN_PROGRAM,
    },
    {
      address: '52g6Dd7aPhcf8vqDfWML9zyHk1rqrALva8vzxL8M1BG9',
      mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
      amount: 2_500_000_000n,
      decimals: 6,
      program: TOKEN_PROGRAM,
    },
    {
      address: 'AutvkrydcEmrk797RWbeq5z1ExraYec4kJyvNo4EmyTx',
      mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
      amount: 1_200_000_000_000n,
      decimals: 5,
      program: TOKEN_PROGRAM,
    },
  ],
}

export interface DemoWallet extends WalletPort {
  /** The wallet flow's balance read, answered from memory: never the RPC proxy. */
  balances(
    owner: string,
    call?: { signal?: AbortSignal },
  ): Promise<{ kind: 'ok'; value: WalletBalances }>
  holdings(): WalletBalances
  /** The Demo chain's write after a demo Swap; the wallet flow reads it on its next refresh. */
  setHoldings(holdings: WalletBalances): void
}

/** How long the pretend approval takes: "Waiting for your wallet" stays on screen that long. */
export const DEMO_APPROVAL_MS = 1200

export function createDemoWallet({
  address,
  random = (bytes) => {
    crypto.getRandomValues(bytes)
    return bytes
  },
  outcome = () => 'success',
  clock,
  onSent = () => {},
}: {
  /** The placeholder address the Demo wallet shows and Quotes are built for. */
  address: string
  /** Fills a pretend signature; `crypto.getRandomValues` in the browser. */
  random?: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array
  /** The Demo outcome the person picked: "rejected in the wallet" is answered here. */
  outcome?: () => DemoOutcome
  /** Times the pretend approval; without one the Demo wallet answers at once. */
  clock?: { after(ms: number, run: () => void): () => void }
  /** Tells the Demo chain what was sent, under which signature. */
  onSent?: (transaction: Uint8Array, signature: string) => void
}): DemoWallet {
  const listeners = new Set<() => void>()
  const account: ConnectedAccount = { wallet: DEMO_WALLET, address }
  const entries = [{ name: DEMO_WALLET, icon: ICON }]
  let connected = true
  let holdings = START

  const notify = () => {
    for (const listener of listeners) listener()
  }

  return {
    wallets: () => entries,
    account: () => (connected ? account : null),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async connect(name) {
      if (name !== DEMO_WALLET) return { kind: 'not-found' }
      if (!connected) {
        connected = true
        notify()
      }
      return { kind: 'connected', account }
    },
    async disconnect() {
      if (!connected) return
      connected = false
      notify()
    },
    async signAndSend(transaction, from) {
      if (!connected) return { kind: 'failed', message: 'No wallet connected' }
      if (from !== address) return { kind: 'failed', message: 'Not the Demo wallet’s account' }
      if (clock) await new Promise<void>((resolve) => clock.after(DEMO_APPROVAL_MS, resolve))
      if (outcome() === 'rejected') return { kind: 'rejected' }
      const signature = base58(random(new Uint8Array(64)))
      onSent(transaction, signature)
      return { kind: 'sent', signature }
    },
    async balances() {
      return { kind: 'ok', value: holdings }
    },
    holdings: () => holdings,
    setHoldings(next) {
      holdings = next
    },
  }
}
