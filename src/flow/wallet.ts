import { createStore, type StoreApi } from 'zustand/vanilla'
import type {
  ConnectAnswer,
  ConnectedAccount,
  Holdings,
  RpcAnswer,
  WalletEntry,
} from '../model/wallet.ts'

export type { ConnectedAccount, Holdings, WalletEntry } from '../model/wallet.ts'

/** What the wallet flow needs from the Wallet port: Wallet Standard or the Demo wallet (ADR 0008). */
export interface WalletSource {
  wallets(): WalletEntry[]
  account(): ConnectedAccount | null
  subscribe(listener: () => void): () => void
  connect(name: string, options?: { silent?: boolean }): Promise<ConnectAnswer>
  disconnect(): Promise<void>
}

/** What the wallet flow needs from the RPC adapter. */
export interface BalanceSource {
  balances(owner: string, call?: { signal?: AbortSignal }): Promise<RpcAnswer<Holdings>>
}

/** Where the last wallet's name is kept for a silent reconnect: localStorage in the browser. */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/**
 * `none`: no account. `loading`: reading the account's balances. `unavailable`: the RPC proxy
 * failed ("RPC unavailable"); `holdings` keeps the last good read for this account, if any.
 */
export interface BalancesState {
  status: 'none' | 'loading' | 'ready' | 'unavailable'
  holdings: Holdings | null
}

export interface ConnectProblem {
  kind: 'rejected' | 'not-found' | 'no-account' | 'failed'
  wallet: string
}

export interface WalletState {
  wallets: WalletEntry[]
  account: ConnectedAccount | null
  /** The wallet a connection is waiting on, while the person answers its prompt. */
  connecting: string | null
  problem: ConnectProblem | null
  balances: BalancesState
  connect(name: string): Promise<void>
  disconnect(): Promise<void>
  /** Reads the balances again: after a Swap, or when the person retries "RPC unavailable". */
  refreshBalances(): void
}

export interface WalletFlow {
  store: StoreApi<WalletState>
  /**
   * Follows the port and reconnects silently to the remembered wallet once it is found, unless
   * `reconnect` is false (just after leaving demo).
   */
  start(options?: { reconnect?: boolean }): void
}

const KEY = 'routescope:wallet'
const NO_BALANCES: BalancesState = { status: 'none', holdings: null }

export function createWalletFlow({
  port,
  rpc,
  storage,
}: {
  port: WalletSource
  rpc: BalanceSource
  storage: KeyValueStore
}): WalletFlow {
  let reading: AbortController | null = null
  let reconnect: string | null = null

  async function readBalances(address: string) {
    reading?.abort()
    const controller = new AbortController()
    reading = controller
    const { balances } = store.getState()
    store.setState({ balances: { status: 'loading', holdings: balances.holdings } })
    let answer: RpcAnswer<Holdings>
    try {
      answer = await rpc.balances(address, { signal: controller.signal })
    } catch (error) {
      if (controller.signal.aborted) return
      throw error
    }
    if (controller.signal.aborted) return
    reading = null
    store.setState((s) => ({
      balances:
        answer.kind === 'ok'
          ? { status: 'ready', holdings: answer.value }
          : { status: 'unavailable', holdings: s.balances.holdings },
    }))
  }

  function sync() {
    const before = store.getState().account
    const account = port.account()
    const wallets = port.wallets()
    store.setState({ wallets, account })
    if (account?.address !== before?.address) {
      reading?.abort()
      reading = null
      store.setState({ balances: NO_BALANCES })
      if (account) void readBalances(account.address)
    }
    if (reconnect && !account && wallets.some((w) => w.name === reconnect)) {
      const name = reconnect
      reconnect = null
      void port.connect(name, { silent: true })
    }
  }

  const store = createStore<WalletState>((set, get) => ({
    wallets: [],
    account: null,
    connecting: null,
    problem: null,
    balances: NO_BALANCES,

    async connect(name) {
      reconnect = null
      set({ connecting: name, problem: null })
      const answer = await port.connect(name)
      set({ connecting: null })
      if (answer.kind === 'connected') storage.setItem(KEY, name)
      else set({ problem: { kind: answer.kind, wallet: name } })
    },
    async disconnect() {
      storage.removeItem(KEY)
      await port.disconnect()
    },
    refreshBalances() {
      const account = get().account
      if (account) void readBalances(account.address)
    },
  }))

  return {
    store,
    start({ reconnect: silently = true } = {}) {
      reconnect = silently ? storage.getItem(KEY) : null
      port.subscribe(sync)
      sync()
    },
  }
}
