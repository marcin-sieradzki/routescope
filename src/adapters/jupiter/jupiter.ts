import { RateLimited, type Budget, type BudgetCall } from './budget.ts'

export const JUPITER_BASE = 'https://api.jup.ag'

export interface QuoteRequest {
  inputMint: string
  outputMint: string
  /** The Pay amount in the Pay token's base units (ADR 0006). */
  amount: bigint
  slippageBps: number
  /** The Quote taker: the wallet, or the placeholder without one (ADR 0002). */
  taker: string
  /** One DEX label, for a Single-DEX alternative. */
  dexes?: string
}

/** One `routePlan` entry as Jupiter sends it; `bps` is a share of this Step's own input token. */
export interface RoutePlanStep {
  swapInfo: {
    ammKey: string
    label: string
    inputMint: string
    outputMint: string
    inAmount: bigint
    outAmount: bigint
  }
  bps: number
}

export interface Instruction {
  programId: string
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]
  /** Base64. */
  data: string
}

export interface BuildInstructions {
  computeBudgetInstructions: Instruction[]
  setupInstructions: Instruction[]
  swapInstruction: Instruction
  cleanupInstruction: Instruction | null
  otherInstructions: Instruction[]
  tipInstruction: Instruction | null
}

export interface Quote {
  inputMint: string
  outputMint: string
  inAmount: bigint
  outAmount: bigint
  /** The Minimum received, in the Receive token's base units. */
  otherAmountThreshold: bigint
  slippageBps: number
  /** As Jupiter sends it. */
  priceImpactPct: number
  taker: string
  routePlan: RoutePlanStep[]
  instructions: BuildInstructions
  addressesByLookupTableAddress: Record<string, string[]>
  /** The blockhash as Jupiter sends it: its 32 bytes, or base58 text. */
  blockhash: { value: number[] | string; lastValidBlockHeight: number }
  /** Set on a Recorded quote: replayed from a Capture in demo, with the Capture's date. */
  recorded?: { capturedAt: string }
}

export type QuoteAnswer =
  | { kind: 'quote'; quote: Quote }
  | { kind: 'no-route' }
  | { kind: 'rate-limited'; resetAt: number }
  | { kind: 'failed'; reason: 'network' }
  | { kind: 'failed'; reason: 'server' | 'bad-response'; status: number }

/** USD per whole token, by mint; a mint Jupiter has no price for is left out. */
export type PriceAnswer =
  | { kind: 'prices'; prices: Record<string, number> }
  | { kind: 'rate-limited'; resetAt: number }
  | { kind: 'failed'; reason: 'network' }
  | { kind: 'failed'; reason: 'server' | 'bad-response'; status: number }

export interface Jupiter {
  /** A Quote from `/build` (ADR 0002). Rejects only with an AbortError. */
  quote(request: QuoteRequest, call: BudgetCall): Promise<QuoteAnswer>
  /** USD prices from Price v3, through the same budget. Rejects only with an AbortError. */
  prices(mints: string[], call: BudgetCall): Promise<PriceAnswer>
}

export function createJupiter({
  budget,
  base = JUPITER_BASE,
}: {
  budget: Budget
  base?: string
}): Jupiter {
  return {
    async quote(request, call) {
      const params = new URLSearchParams({
        inputMint: request.inputMint,
        outputMint: request.outputMint,
        amount: request.amount.toString(),
        taker: request.taker,
        slippageBps: String(request.slippageBps),
      })
      if (request.dexes) params.set('dexes', request.dexes)
      let response: Response
      try {
        response = await budget.fetch(`${base}/swap/v2/build?${params}`, call)
      } catch (error) {
        if (error instanceof RateLimited) return { kind: 'rate-limited', resetAt: error.resetAt }
        if (isAbort(error)) throw error
        return { kind: 'failed', reason: 'network' }
      }
      let body: unknown
      try {
        body = await response.json()
      } catch (error) {
        if (isAbort(error)) throw error
        body = undefined
      }
      if (response.ok) {
        const quote = parseQuote(body, request.taker)
        return quote
          ? { kind: 'quote', quote }
          : { kind: 'failed', reason: 'bad-response', status: response.status }
      }
      if (isNoRoute(response.status, body)) return { kind: 'no-route' }
      if (response.status >= 500)
        return { kind: 'failed', reason: 'server', status: response.status }
      return { kind: 'failed', reason: 'bad-response', status: response.status }
    },
    async prices(mints, call) {
      let response: Response
      try {
        response = await budget.fetch(`${base}/price/v3?ids=${mints.join(',')}`, call)
      } catch (error) {
        if (error instanceof RateLimited) return { kind: 'rate-limited', resetAt: error.resetAt }
        if (isAbort(error)) throw error
        return { kind: 'failed', reason: 'network' }
      }
      if (response.status >= 500)
        return { kind: 'failed', reason: 'server', status: response.status }
      let body: unknown
      try {
        body = await response.json()
      } catch (error) {
        if (isAbort(error)) throw error
        body = undefined
      }
      if (!response.ok || !isRecord(body))
        return { kind: 'failed', reason: 'bad-response', status: response.status }
      const prices: Record<string, number> = {}
      for (const mint of mints) {
        const entry = body[mint]
        const usd = isRecord(entry) ? Number(entry.usdPrice) : NaN
        if (Number.isFinite(usd) && usd > 0) prices[mint] = usd
      }
      return { kind: 'prices', prices }
    },
  }
}

const isAbort = (error: unknown) => error instanceof Error && error.name === 'AbortError'

function isNoRoute(status: number, body: unknown): boolean {
  if (status < 400 || status >= 500 || !isRecord(body)) return false
  const text = `${String(body.errorCode ?? '')} ${String(body.error ?? '')}`
  return /COULD_NOT_FIND_ANY_ROUTE|NO_ROUTES_FOUND|no route/i.test(text)
}

class Unreadable extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Unreadable()
  return value
}

function units(value: unknown): bigint {
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value)
  // A number is only exact up to 2^53; past that it has already lost units (ADR 0006).
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value)
  throw new Unreadable()
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw new Unreadable()
  return value
}

function count(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Unreadable()
  return n
}

function list<T>(value: unknown, item: (value: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new Unreadable()
  return value.map(item)
}

function instruction(value: unknown): Instruction {
  const raw = record(value)
  return {
    programId: text(raw.programId),
    accounts: list(raw.accounts, (account) => {
      const a = record(account)
      return {
        pubkey: text(a.pubkey),
        isSigner: a.isSigner === true,
        isWritable: a.isWritable === true,
      }
    }),
    data: text(raw.data),
  }
}

const maybeInstruction = (value: unknown) => (value == null ? null : instruction(value))

function step(value: unknown): RoutePlanStep {
  const raw = record(value)
  const info = record(raw.swapInfo)
  return {
    swapInfo: {
      ammKey: text(info.ammKey),
      label: text(info.label),
      inputMint: text(info.inputMint),
      outputMint: text(info.outputMint),
      inAmount: units(info.inAmount),
      outAmount: units(info.outAmount),
    },
    bps: count(raw.bps),
  }
}

function parseQuote(body: unknown, taker: string): Quote | null {
  try {
    const raw = record(body)
    const tables = record(raw.addressesByLookupTableAddress ?? {})
    const blockhash = record(raw.blockhashWithMetadata)
    return {
      inputMint: text(raw.inputMint),
      outputMint: text(raw.outputMint),
      inAmount: units(raw.inAmount),
      outAmount: units(raw.outAmount),
      otherAmountThreshold: units(raw.otherAmountThreshold),
      slippageBps: count(raw.slippageBps),
      priceImpactPct: count(raw.priceImpactPct),
      taker,
      routePlan: list(raw.routePlan, step),
      instructions: {
        computeBudgetInstructions: list(raw.computeBudgetInstructions ?? [], instruction),
        setupInstructions: list(raw.setupInstructions ?? [], instruction),
        swapInstruction: instruction(raw.swapInstruction),
        cleanupInstruction: maybeInstruction(raw.cleanupInstruction),
        otherInstructions: list(raw.otherInstructions ?? [], instruction),
        tipInstruction: maybeInstruction(raw.tipInstruction),
      },
      addressesByLookupTableAddress: Object.fromEntries(
        Object.entries(tables).map(([table, addresses]) => [table, list(addresses, text)]),
      ),
      blockhash: {
        value:
          typeof blockhash.blockhash === 'string'
            ? blockhash.blockhash
            : list(blockhash.blockhash, count),
        lastValidBlockHeight: count(blockhash.lastValidBlockHeight),
      },
    }
  } catch (error) {
    if (error instanceof Unreadable) return null
    throw error
  }
}
