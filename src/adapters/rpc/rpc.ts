// The Solana RPC adapter: JSON-RPC to the proxy at its absolute `/api/rpc` URL, never to Helius
// (ADR 0011). It asks only what the proxy allows, turns answers into plain values with bigint
// lamports and base units (ADR 0006), and reads every failure as "RPC unavailable" so wallet
// features can say so while Quotes keep working.

export interface AccountState {
  lamports: bigint
  /** The owning program. */
  owner: string
  /** The account's raw bytes, for the Swap model to decode by hand (ADR 0010). */
  data: Uint8Array
}

export interface TokenBalance {
  /** The token account's address. */
  address: string
  mint: string
  /** In the token's base units. */
  amount: bigint
  decimals: number
  program: 'token' | 'token-2022'
}

export interface WalletBalances {
  lamports: bigint
  tokens: TokenBalance[]
}

export interface Simulation {
  /** Solana's transaction error as it sends it (`{ InstructionError: [...] }`), or null. */
  err: unknown
  logs: string[]
  /** The asked accounts after the transaction, in the order asked; all null when it failed. */
  accounts: (AccountState | null)[]
  unitsConsumed: number | null
}

export interface SignatureStatus {
  slot: number
  /** The on-chain error when the transaction landed but failed, else null. */
  err: unknown
  confirmationStatus: 'processed' | 'confirmed' | 'finalized' | null
}

export interface PrioritizationFee {
  slot: number
  microLamportsPerCu: number
}

export type RpcUnavailable =
  | { kind: 'unavailable'; reason: 'network' }
  | { kind: 'unavailable'; reason: 'refused' | 'rate-limited' | 'server'; status: number }
  | { kind: 'unavailable'; reason: 'bad-response'; status: number }
  | { kind: 'unavailable'; reason: 'rpc-error'; code: number; message: string }

/** `slot` is the response context's slot, where the method has one. */
export type RpcAnswer<T> = { kind: 'ok'; value: T; slot?: number } | RpcUnavailable

export interface RpcCall {
  signal?: AbortSignal
}

/** Every method resolves to an answer; it rejects only with an AbortError. */
export interface Rpc {
  /** SOL and the token accounts of both token programs, in one batch. */
  balances(owner: string, call?: RpcCall): Promise<RpcAnswer<WalletBalances>>
  /** One `getMultipleAccounts`: the before-state of a Review (ADR 0010). At most 100. */
  accounts(addresses: string[], call?: RpcCall): Promise<RpcAnswer<(AccountState | null)[]>>
  /** `simulateTransaction` without signature checks, asking for `addresses` after (ADR 0010). */
  simulate(transaction: string, addresses: string[], call?: RpcCall): Promise<RpcAnswer<Simulation>>
  /** Statuses from history too, for Confirmation and Recent swaps (ADR 0003). At most 10. */
  signatureStatuses(
    signatures: string[],
    call?: RpcCall,
  ): Promise<RpcAnswer<(SignatureStatus | null)[]>>
  blockHeight(call?: RpcCall): Promise<RpcAnswer<number>>
  recentPrioritizationFees(
    accounts: string[],
    call?: RpcCall,
  ): Promise<RpcAnswer<PrioritizationFee[]>>
}

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS5EjFLC1Uk3u7jTkKHntZo8'
const COMMITMENT = 'confirmed'

interface Request {
  method: string
  params?: unknown[]
}

/** A parser that throws `BadShape` on anything it does not expect. */
type Parse<T> = (result: unknown) => { value: T; slot?: number }

class BadShape extends Error {}

export function createRpc({ fetch, url }: { fetch: typeof globalThis.fetch; url: string }): Rpc {
  // Throws on a relative URL: the adapter is always given the proxy's absolute URL.
  const endpoint = new URL(url).href
  let nextId = 1

  async function send(requests: Request[], signal?: AbortSignal) {
    const calls = requests.map(({ method, params }) => ({
      jsonrpc: '2.0',
      id: nextId++,
      method,
      ...(params ? { params } : {}),
    }))
    const batch = calls.length > 1
    let response: Response
    let body: unknown
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(batch ? calls : calls[0]),
        signal,
      })
    } catch (error) {
      if (isAbort(error)) throw error
      return { kind: 'unavailable', reason: 'network' } as const
    }
    try {
      body = await response.json()
    } catch (error) {
      if (isAbort(error)) throw error
      body = undefined
    }
    if (!response.ok) {
      const reason =
        response.status === 429 ? 'rate-limited' : response.status >= 500 ? 'server' : 'refused'
      return { kind: 'unavailable', reason, status: response.status } as const
    }
    const replies = batch ? body : [body]
    if (!Array.isArray(replies)) return badResponse(response.status)
    const results: unknown[] = []
    for (const call of calls) {
      const reply: unknown = replies.find((r) => record(r)?.id === call.id)
      const fields = record(reply)
      if (!fields) return badResponse(response.status)
      const error = record(fields.error)
      if (error)
        return {
          kind: 'unavailable',
          reason: 'rpc-error',
          code: typeof error.code === 'number' ? error.code : 0,
          message: typeof error.message === 'string' ? error.message : '',
        } as const
      if (!('result' in fields)) return badResponse(response.status)
      results.push(fields.result)
    }
    return { kind: 'results', results, status: response.status } as const
  }

  async function ask<T>(
    requests: Request[],
    parse: (results: unknown[]) => { value: T; slot?: number },
    call?: RpcCall,
  ): Promise<RpcAnswer<T>> {
    const sent = await send(requests, call?.signal)
    if (sent.kind !== 'results') return sent
    try {
      return { kind: 'ok', ...parse(sent.results) }
    } catch (error) {
      if (error instanceof BadShape) return badResponse(sent.status)
      throw error
    }
  }

  const one =
    <T>(parse: Parse<T>) =>
    (results: unknown[]) =>
      parse(results[0])

  return {
    balances(owner, call) {
      const tokens = (programId: string) => ({
        method: 'getTokenAccountsByOwner',
        params: [owner, { programId }, { encoding: 'jsonParsed', commitment: COMMITMENT }],
      })
      return ask(
        [
          { method: 'getBalance', params: [owner, { commitment: COMMITMENT }] },
          tokens(TOKEN_PROGRAM),
          tokens(TOKEN_2022_PROGRAM),
        ],
        ([sol, classic, extended]) => {
          const balance = withContext(sol)
          return {
            slot: balance.slot,
            value: {
              lamports: lamports(balance.value),
              tokens: [
                ...list(withContext(classic).value, tokenBalance('token')),
                ...list(withContext(extended).value, tokenBalance('token-2022')),
              ],
            },
          }
        },
        call,
      )
    },

    accounts(addresses, call) {
      return ask(
        [
          {
            method: 'getMultipleAccounts',
            params: [addresses, { encoding: 'base64', commitment: COMMITMENT }],
          },
        ],
        one((result) => {
          const { value, slot } = withContext(result)
          return { slot, value: list(value, accountState) }
        }),
        call,
      )
    },

    simulate(transaction, addresses, call) {
      return ask(
        [
          {
            method: 'simulateTransaction',
            params: [
              transaction,
              {
                encoding: 'base64',
                sigVerify: false,
                replaceRecentBlockhash: false,
                commitment: COMMITMENT,
                accounts: { encoding: 'base64', addresses },
              },
            ],
          },
        ],
        one((result) => {
          const { value, slot } = withContext(result)
          const fields = expectRecord(value)
          const after =
            fields.accounts === null || fields.accounts === undefined
              ? addresses.map(() => null)
              : list(fields.accounts, accountState)
          return {
            slot,
            value: {
              err: fields.err ?? null,
              logs: fields.logs == null ? [] : list(fields.logs, text),
              accounts: after,
              unitsConsumed: typeof fields.unitsConsumed === 'number' ? fields.unitsConsumed : null,
            },
          }
        }),
        call,
      )
    },

    signatureStatuses(signatures, call) {
      return ask(
        [
          {
            method: 'getSignatureStatuses',
            params: [signatures, { searchTransactionHistory: true }],
          },
        ],
        one((result) => {
          const { value, slot } = withContext(result)
          return { slot, value: list(value, signatureStatus) }
        }),
        call,
      )
    },

    blockHeight(call) {
      return ask(
        [{ method: 'getBlockHeight', params: [{ commitment: COMMITMENT }] }],
        one((result) => ({ value: count(result) })),
        call,
      )
    },

    recentPrioritizationFees(accounts, call) {
      return ask(
        [{ method: 'getRecentPrioritizationFees', params: [accounts] }],
        one((result) => ({
          value: list(result, (entry) => {
            const fields = expectRecord(entry)
            return {
              slot: count(fields.slot),
              microLamportsPerCu: count(fields.prioritizationFee),
            }
          }),
        })),
        call,
      )
    },
  }
}

const badResponse = (status: number) =>
  ({ kind: 'unavailable', reason: 'bad-response', status }) as const

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function expectRecord(value: unknown): Record<string, unknown> {
  const fields = record(value)
  if (!fields) throw new BadShape()
  return fields
}

function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new BadShape()
  return value
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw new BadShape()
  return value
}

function list<T>(value: unknown, item: (value: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new BadShape()
  return value.map(item)
}

/** Lamports arrive as JSON numbers; past 2^53 they are already rounded, so refuse them. */
function lamports(value: unknown): bigint {
  return BigInt(count(value))
}

/** `{ context: { slot }, value }`, as most methods answer. */
function withContext(result: unknown): { value: unknown; slot: number } {
  const fields = expectRecord(result)
  return { value: fields.value, slot: count(expectRecord(fields.context).slot) }
}

function accountState(value: unknown): AccountState | null {
  if (value === null) return null
  const fields = expectRecord(value)
  const data = fields.data
  if (!Array.isArray(data) || data[1] !== 'base64') throw new BadShape()
  return { lamports: lamports(fields.lamports), owner: text(fields.owner), data: base64(data[0]) }
}

function base64(value: unknown): Uint8Array {
  let binary: string
  try {
    binary = atob(text(value))
  } catch {
    throw new BadShape()
  }
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

const tokenBalance =
  (program: TokenBalance['program']) =>
  (value: unknown): TokenBalance => {
    const fields = expectRecord(value)
    const data = expectRecord(expectRecord(fields.account).data)
    const info = expectRecord(expectRecord(data.parsed).info)
    const amount = expectRecord(info.tokenAmount)
    const units = text(amount.amount)
    if (!/^\d+$/.test(units)) throw new BadShape()
    return {
      address: text(fields.pubkey),
      mint: text(info.mint),
      amount: BigInt(units),
      decimals: count(amount.decimals),
      program,
    }
  }

const CONFIRMATIONS = ['processed', 'confirmed', 'finalized'] as const

function signatureStatus(value: unknown): SignatureStatus | null {
  if (value === null) return null
  const fields = expectRecord(value)
  const status = fields.confirmationStatus
  return {
    slot: count(fields.slot),
    err: fields.err ?? null,
    confirmationStatus: CONFIRMATIONS.find((level) => level === status) ?? null,
  }
}
