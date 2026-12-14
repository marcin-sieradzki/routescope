import { createStore, type StoreApi } from 'zustand/vanilla'
import type { Clock } from '../clock.ts'
import type { Chain } from '../model/chain.ts'
import {
  keepRecent,
  readRecentSwaps,
  recentSwapsKey,
  settleRecent,
  writeRecentSwaps,
  type RecentSwap,
} from '../model/recent-swaps.ts'
import type { KeyValueStore } from './wallet.ts'

export type { RecentSwap, RecentSwapStatus } from '../model/recent-swaps.ts'

/**
 * What Confirmation needs from the chain (ADR 0003): the Solana chain through the proxy, or the
 * Demo chain (ADR 0009).
 */
export type ConfirmationSource = Pick<Chain, 'signatureStatuses' | 'blockHeight'>

export interface RecentSwapsState {
  /** The wallet whose Recent swaps are shown. */
  wallet: string | null
  swaps: RecentSwap[]
}

export interface RecentSwapsFlow {
  store: StoreApi<RecentSwapsState>
  /** Shows a wallet's Recent swaps and re-checks its pending ones in one batched call. */
  setWallet(address: string | null): void
  /** A Swap the wallet just sent: kept first and polled until it lands or is Expired. */
  sent(wallet: string, swap: RecentSwap): void
  /** Runs `listener` when a sent Swap is confirmed, fails on-chain or is Expired. */
  onSettled(listener: (wallet: string, swap: RecentSwap) => void): () => void
}

const POLL_MS = 2000
/** `getSignatureStatuses` takes at most 10 signatures through the proxy. */
const BATCH = 10

interface Pending {
  wallet: string
  lastValidBlockHeight: number
  /** A block height past `lastValidBlockHeight` was seen: unseen after that, it is Expired. */
  passed: boolean
}

export function createRecentSwaps({
  chain,
  storage,
  clock,
}: {
  chain: ConfirmationSource
  storage: KeyValueStore
  clock: Clock
}): RecentSwapsFlow {
  const pending = new Map<string, Pending>()
  const listeners = new Set<(wallet: string, swap: RecentSwap) => void>()
  let cancelNext: (() => void) | null = null
  let polling = false

  function load(wallet: string): RecentSwap[] {
    const key = recentSwapsKey(wallet)
    const swaps = readRecentSwaps(storage.getItem(key))
    if (swaps) return swaps
    storage.removeItem(key)
    return []
  }

  function save(wallet: string, swaps: RecentSwap[]) {
    storage.setItem(recentSwapsKey(wallet), writeRecentSwaps(swaps))
    if (store.getState().wallet === wallet) store.setState({ swaps })
  }

  function track(swap: RecentSwap, wallet: string) {
    if (swap.status !== 'sending' || pending.has(swap.signature)) return false
    pending.set(swap.signature, {
      wallet,
      lastValidBlockHeight: swap.lastValidBlockHeight,
      passed: false,
    })
    return true
  }

  function settle(signature: string, settled: Pick<RecentSwap, 'status' | 'slot'>) {
    const { wallet } = pending.get(signature)!
    pending.delete(signature)
    const swaps = settleRecent(load(wallet), signature, settled)
    save(wallet, swaps)
    const swap = swaps.find((s) => s.signature === signature)
    if (swap) for (const listener of listeners) listener(wallet, swap)
  }

  function schedule() {
    if (cancelNext || polling || pending.size === 0) return
    cancelNext = clock.after(POLL_MS, () => {
      cancelNext = null
      void poll()
    })
  }

  /** One round: statuses for every pending Swap, then the block height if any is still unseen. */
  async function poll() {
    if (polling) return
    polling = true
    try {
      const signatures = [...pending.keys()]
      const unseen: string[] = []
      for (let i = 0; i < signatures.length; i += BATCH) {
        const batch = signatures.slice(i, i + BATCH)
        const answer = await chain.signatureStatuses(batch)
        if (answer.kind !== 'ok') continue
        batch.forEach((signature, j) => {
          const status = answer.value[j] ?? null
          const entry = pending.get(signature)
          if (!entry) return
          if (status === null) {
            if (entry.passed) settle(signature, { status: 'expired', slot: null })
            else unseen.push(signature)
          } else if (
            status.confirmationStatus === 'confirmed' ||
            status.confirmationStatus === 'finalized'
          ) {
            settle(signature, {
              status: status.err === null ? 'confirmed' : 'failed',
              slot: status.slot,
            })
          }
        })
      }
      if (unseen.length > 0) {
        const height = await chain.blockHeight()
        if (height.kind === 'ok')
          for (const signature of unseen) {
            const entry = pending.get(signature)
            if (entry && height.value > entry.lastValidBlockHeight) entry.passed = true
          }
      }
    } finally {
      polling = false
      schedule()
    }
  }

  const store = createStore<RecentSwapsState>(() => ({ wallet: null, swaps: [] }))

  return {
    store,
    setWallet(address) {
      if (address === store.getState().wallet) return
      const swaps = address ? load(address) : []
      store.setState({ wallet: address, swaps })
      if (!address) return
      let added = false
      for (const swap of swaps) added = track(swap, address) || added
      if (!added) return
      cancelNext?.()
      cancelNext = null
      if (polling) schedule()
      else void poll()
    },
    sent(wallet, swap) {
      save(wallet, keepRecent(load(wallet), swap))
      track(swap, wallet)
      schedule()
    },
    onSettled(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
