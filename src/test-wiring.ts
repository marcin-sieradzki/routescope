import type { WalletRegistry } from './adapters/wallet/wallet-standard.ts'
import type { Wiring } from './wire.ts'

export const PROXY = 'https://routescope.marcinsieradzki.com/api/rpc'

/** A browser with no wallet installed and nothing remembered. */
export function noWallet(): Pick<Wiring, 'rpcUrl' | 'wallets' | 'storage'> {
  const wallets: WalletRegistry = { get: () => [], on: () => () => {} }
  return { rpcUrl: PROXY, wallets, storage: memoryStorage() }
}

export function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial))
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
}
