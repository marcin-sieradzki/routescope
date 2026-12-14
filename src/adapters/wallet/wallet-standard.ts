// The Wallet port on Wallet Standard (ADR 0008): wallets found through `@wallet-standard/app`,
// connected with `standard:connect`, followed through `standard:events`, and asked to sign and
// send with `solana:signAndSendTransaction`. The Demo wallet is a second implementation of
// `WalletPort` (ADR 0009).
import type { Wallets } from '@wallet-standard/app'
import type { Wallet, WalletAccount } from '@wallet-standard/base'

export interface WalletEntry {
  name: string
  /** A data: URL, as Wallet Standard requires. */
  icon: string
}

export interface ConnectedAccount {
  /** The wallet's name, as listed. */
  wallet: string
  /** Base58. */
  address: string
}

export type ConnectAnswer =
  | { kind: 'connected'; account: ConnectedAccount }
  /** A silent reconnect the wallet didn't allow, or a wallet with no Solana account. */
  | { kind: 'no-account' }
  | { kind: 'rejected' }
  | { kind: 'not-found' }
  | { kind: 'failed'; message: string }

export type SendAnswer =
  { kind: 'sent'; signature: string } | { kind: 'rejected' } | { kind: 'failed'; message: string }

export interface WalletPort {
  /** Wallets that can sign and send a Swap, Phantom first. */
  wallets(): WalletEntry[]
  account(): ConnectedAccount | null
  /** Runs `listener` when the wallets found or the connected account change. */
  subscribe(listener: () => void): () => void
  /** `silent` connects only if the wallet already allowed this site, without a prompt. */
  connect(name: string, options?: { silent?: boolean }): Promise<ConnectAnswer>
  disconnect(): Promise<void>
  /**
   * Signs and sends serialized transaction bytes from `from`, the account they were built for;
   * the signature comes back in base58. Refused if the wallet has switched to another account.
   */
  signAndSend(transaction: Uint8Array, from: string): Promise<SendAnswer>
}

const CONNECT = 'standard:connect'
const DISCONNECT = 'standard:disconnect'
const EVENTS = 'standard:events'
const SIGN_AND_SEND = 'solana:signAndSendTransaction'
const MAINNET = 'solana:mainnet'
const SWITCHED = 'The wallet switched to another account. Review the swap again.'

interface ConnectFeature {
  connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }>
}
interface DisconnectFeature {
  disconnect(): Promise<void>
}
interface EventsFeature {
  on(
    event: 'change',
    listener: (properties: { accounts?: readonly WalletAccount[] }) => void,
  ): () => void
}
interface SignAndSendFeature {
  signAndSendTransaction(input: {
    account: WalletAccount
    chain: string
    transaction: Uint8Array
  }): Promise<readonly { signature: Uint8Array }[]>
}

const feature = <T>(wallet: Wallet, name: string) =>
  wallet.features[name as `${string}:${string}`] as T | undefined

const usable = (wallet: Wallet) =>
  feature(wallet, CONNECT) !== undefined && feature(wallet, SIGN_AND_SEND) !== undefined

const solanaAccount = (accounts: readonly WalletAccount[]) =>
  accounts.find((a) => a.chains.some((chain) => chain.startsWith('solana:'))) ?? null

/** A rejection in the wallet: EIP-1193's 4001, which Phantom uses, or its wording. */
function rejected(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { code, message } = error as { code?: unknown; message?: unknown }
  return code === 4001 || (typeof message === 'string' && /reject|cancel|denied/i.test(message))
}

const messageOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'The wallet did not answer'

/** Wallet Standard's registry, as `getWallets()` gives it. */
export type WalletRegistry = Pick<Wallets, 'get' | 'on'>

export function createWalletStandard({
  wallets: registry,
}: {
  wallets: WalletRegistry
}): WalletPort {
  const listeners = new Set<() => void>()
  let connected: { wallet: Wallet; account: WalletAccount; stop: () => void } | null = null
  let listed: { wallets: Wallet[]; entries: WalletEntry[] } | null = null

  const notify = () => {
    for (const listener of listeners) listener()
  }

  function found(): Wallet[] {
    const all = registry.get().filter(usable)
    const phantom = all.filter((w) => w.name === 'Phantom')
    return [...phantom, ...all.filter((w) => w.name !== 'Phantom')]
  }

  function drop() {
    connected?.stop()
    connected = null
  }

  function follow(wallet: Wallet, account: WalletAccount) {
    drop()
    const stop =
      feature<EventsFeature>(wallet, EVENTS)?.on('change', ({ accounts }) => {
        if (!accounts || connected?.wallet !== wallet) return
        const still = accounts.find((a) => a.address === connected?.account.address)
        const next = still ?? solanaAccount(accounts)
        if (next === null) drop()
        else if (next === connected.account) return
        else connected.account = next
        notify()
      }) ?? (() => {})
    connected = { wallet, account, stop }
  }

  const onRegistryChange = () => {
    listed = null
    if (connected && !registry.get().includes(connected.wallet)) drop()
    notify()
  }
  registry.on('register', onRegistryChange)
  registry.on('unregister', onRegistryChange)

  return {
    wallets() {
      if (!listed) {
        const wallets = found()
        listed = { wallets, entries: wallets.map(({ name, icon }) => ({ name, icon })) }
      }
      return listed.entries
    },

    account: () =>
      connected && { wallet: connected.wallet.name, address: connected.account.address },

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    async connect(name, { silent = false } = {}) {
      const wallet = found().find((w) => w.name === name)
      if (!wallet) return { kind: 'not-found' }
      let accounts: readonly WalletAccount[]
      try {
        const answer = await feature<ConnectFeature>(wallet, CONNECT)!.connect(
          silent ? { silent: true } : undefined,
        )
        accounts = answer.accounts.length > 0 ? answer.accounts : wallet.accounts
      } catch (error) {
        if (rejected(error)) return { kind: 'rejected' }
        return { kind: 'failed', message: messageOf(error) }
      }
      const account = solanaAccount(accounts)
      if (!account) return { kind: 'no-account' }
      follow(wallet, account)
      notify()
      return { kind: 'connected', account: { wallet: wallet.name, address: account.address } }
    },

    async disconnect() {
      if (!connected) return
      const { wallet } = connected
      drop()
      notify()
      try {
        await feature<DisconnectFeature>(wallet, DISCONNECT)?.disconnect()
      } catch {
        // The app has already forgotten the account; a wallet that can't disconnect changes nothing.
      }
    },

    async signAndSend(transaction, from) {
      if (!connected) return { kind: 'failed', message: 'No wallet connected' }
      const { wallet, account } = connected
      if (account.address !== from) return { kind: 'failed', message: SWITCHED }
      try {
        const [output] = await feature<SignAndSendFeature>(
          wallet,
          SIGN_AND_SEND,
        )!.signAndSendTransaction({ account, chain: MAINNET, transaction })
        if (!output) return { kind: 'failed', message: 'The wallet returned no signature' }
        return { kind: 'sent', signature: base58(output.signature) }
      } catch (error) {
        if (rejected(error)) return { kind: 'rejected' }
        return { kind: 'failed', message: messageOf(error) }
      }
    },
  }
}

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

/** Bitcoin's base58, as Solana writes signatures: each leading zero byte is a '1'. */
export function base58(bytes: Uint8Array): string {
  let zeros = 0
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++
  let n = 0n
  for (const byte of bytes) n = (n << 8n) | BigInt(byte)
  let out = ''
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)]! + out
    n /= 58n
  }
  return '1'.repeat(zeros) + out
}
