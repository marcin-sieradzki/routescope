// The Base reader (ADR 0016): the connected Phantom account's ETH and USDC on Base, read-only.
// Phantom's EVM provider is found through EIP-6963 (rdns `app.phantom`), else
// `window.phantom.ethereum`. The address comes from `eth_accounts`, which never prompts, or from
// `eth_requestAccounts` when the person presses "Show Base balances". Balances are read with
// ethers v6, loaded on first read (ADR 0014), from Base's public RPC. Nothing is signed or sent.

/** An EIP-1193 provider, as far as the reader uses one. */
export interface Eip1193Provider {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
}

/** An EIP-6963 announcement's `detail`. */
export interface ProviderDetail {
  info: { rdns: string; name?: string; uuid?: string; icon?: string }
  provider: Eip1193Provider
}

export const PHANTOM_RDNS = 'app.phantom'

export interface BaseBalances {
  /** Wei. */
  eth: bigint
  /** USDC base units, 6 decimals. */
  usdc: bigint
}

/** `eth_accounts`: the address if this site is already allowed. */
export type BaseAddressAnswer =
  { kind: 'allowed'; address: string } | { kind: 'not-allowed' } | { kind: 'no-provider' }

/** `eth_requestAccounts`, only after a press. */
export type BaseAskAnswer =
  | { kind: 'allowed'; address: string }
  | { kind: 'refused' }
  | { kind: 'no-provider' }
  | { kind: 'failed' }

export type BaseBalancesAnswer = { kind: 'ok'; value: BaseBalances } | { kind: 'unavailable' }

export interface BaseReader {
  address(): Promise<BaseAddressAnswer>
  ask(): Promise<BaseAskAnswer>
  balances(address: string): Promise<BaseBalancesAnswer>
}

type ReadBalances = (address: string, fetch: typeof globalThis.fetch) => Promise<BaseBalances>

const USER_REJECTED = 4001

const firstAddress = (accounts: unknown): string | null =>
  Array.isArray(accounts) && typeof accounts[0] === 'string' ? accounts[0] : null

export function createBaseReader({
  events,
  phantom,
  fetch,
  load = async () => (await import('./ethers-balances.ts')).readBaseBalances,
}: {
  /** Where EIP-6963 announcements arrive: `window` in the browser. */
  events?: EventTarget
  /** The legacy injection: `window.phantom?.ethereum`. */
  phantom?: () => Eip1193Provider | undefined
  /** Base's public RPC is called through this. */
  fetch: typeof globalThis.fetch
  /** The ethers chunk; loaded on the first balance read. */
  load?: () => Promise<ReadBalances>
}): BaseReader {
  let announced: Eip1193Provider | null = null
  events?.addEventListener('eip6963:announceProvider', (event) => {
    const detail = (event as CustomEvent<ProviderDetail>).detail
    if (detail?.info?.rdns === PHANTOM_RDNS) announced = detail.provider
  })

  function find(): Eip1193Provider | null {
    // Wallets answer a request at once; asking again catches one injected after we started.
    if (!announced) events?.dispatchEvent(new Event('eip6963:requestProvider'))
    return announced ?? phantom?.() ?? null
  }
  find()

  return {
    async address() {
      const provider = find()
      if (!provider) return { kind: 'no-provider' }
      try {
        const address = firstAddress(await provider.request({ method: 'eth_accounts' }))
        return address ? { kind: 'allowed', address } : { kind: 'not-allowed' }
      } catch {
        return { kind: 'not-allowed' }
      }
    },
    async ask() {
      const provider = find()
      if (!provider) return { kind: 'no-provider' }
      try {
        const address = firstAddress(await provider.request({ method: 'eth_requestAccounts' }))
        return address ? { kind: 'allowed', address } : { kind: 'refused' }
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code
        return code === USER_REJECTED ? { kind: 'refused' } : { kind: 'failed' }
      }
    },
    async balances(address) {
      try {
        const read = await load()
        return { kind: 'ok', value: await read(address, fetch) }
      } catch {
        return { kind: 'unavailable' }
      }
    },
  }
}
