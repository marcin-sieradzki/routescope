// The Base panel's flow (ADR 0016): follows the connected wallet, reads the Base address without
// a prompt, and asks for it only when the person presses "Show Base balances".
import { createStore, type StoreApi } from 'zustand/vanilla'
import { USDC, type Token } from '../model/tokens.ts'

/** The two assets the Base panel shows, as the View draws them (USDC keeps its logo). */
export const BASE_ETH: Token = { symbol: 'ETH', name: 'Ether', mint: 'base:eth', decimals: 18 }
export const BASE_USDC: Token = USDC

export interface BaseBalances {
  /** Wei. */
  eth: bigint
  /** USDC base units, 6 decimals. */
  usdc: bigint
}

/** What the flow needs from the Base reader (or the Demo wallet's Base side). */
export interface BaseSource {
  address(): Promise<
    { kind: 'allowed'; address: string } | { kind: 'not-allowed' } | { kind: 'no-provider' }
  >
  ask(): Promise<
    | { kind: 'allowed'; address: string }
    | { kind: 'refused' }
    | { kind: 'no-provider' }
    | { kind: 'failed' }
  >
  balances(address: string): Promise<{ kind: 'ok'; value: BaseBalances } | { kind: 'unavailable' }>
}

/**
 * `hidden`: no Phantom or Demo wallet connected, or Phantom has no EVM provider. `finding`: asking
 * `eth_accounts`. `ask`: not allowed yet, the button shows. `asking`: the wallet's prompt is open.
 * `refused`: the person said no; the button stays. `unavailable`: Base's RPC failed.
 */
export type BaseStatus =
  'hidden' | 'finding' | 'ask' | 'asking' | 'refused' | 'loading' | 'ready' | 'unavailable'

export interface BaseState {
  status: BaseStatus
  address: string | null
  balances: BaseBalances | null
  /** "Show Base balances": the only path to `eth_requestAccounts`. */
  show(): void
  /** Reads the balances again after "unavailable". */
  retry(): void
}

export interface BaseFlow {
  store: StoreApi<BaseState>
  /**
   * The connected account the panel belongs to: a key (the Solana address) while Phantom or the
   * Demo wallet is connected, else null. A new key starts over.
   */
  follow(account: string | null): void
}

const EMPTY = { status: 'hidden', address: null, balances: null } as const

export function createBaseFlow({ source }: { source: BaseSource }): BaseFlow {
  let following: string | null = null
  // Bumped on every change of account, so a late answer for an old one is dropped.
  let generation = 0

  async function read(address: string, at: number) {
    store.setState({ status: 'loading', address })
    const answer = await source.balances(address)
    if (at !== generation) return
    store.setState(
      answer.kind === 'ok'
        ? { status: 'ready', balances: answer.value }
        : { status: 'unavailable' },
    )
  }

  async function find(at: number) {
    store.setState({ ...EMPTY, status: 'finding' })
    const answer = await source.address()
    if (at !== generation) return
    if (answer.kind === 'allowed') void read(answer.address, at)
    else store.setState({ status: answer.kind === 'not-allowed' ? 'ask' : 'hidden' })
  }

  const store = createStore<BaseState>((set, get) => ({
    ...EMPTY,
    show() {
      const { status } = get()
      if (status !== 'ask' && status !== 'refused') return
      const at = generation
      set({ status: 'asking' })
      void source.ask().then((answer) => {
        if (at !== generation) return
        if (answer.kind === 'allowed') void read(answer.address, at)
        else if (answer.kind === 'no-provider') set({ ...EMPTY })
        else set({ status: 'refused' })
      })
    },
    retry() {
      const { status, address } = get()
      if (status === 'unavailable' && address) void read(address, generation)
    },
  }))

  return {
    store,
    follow(account) {
      if (account === following) return
      following = account
      generation += 1
      if (account) void find(generation)
      else store.setState({ ...EMPTY })
    },
  }
}
