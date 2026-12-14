import type { AccountState } from './adapters/rpc/rpc.ts'

/** An account as `getMultipleAccounts` or `simulateTransaction` sends it in a saved answer. */
export interface SavedAccount {
  lamports: number
  owner: string
  data: (string | unknown)[]
}

export function accountState(saved: SavedAccount | null): AccountState | null {
  if (!saved) return null
  const binary = atob(String(saved.data[0]))
  return {
    lamports: BigInt(saved.lamports),
    owner: saved.owner,
    data: Uint8Array.from(binary, (c) => c.charCodeAt(0)),
  }
}

export const accountStates = (saved: readonly (SavedAccount | null)[]) => saved.map(accountState)
