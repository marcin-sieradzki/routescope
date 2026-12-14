// The Demo chain (ADR 0009): the second implementation of the chain port beside the Solana chain.
// It never calls the network: the Built transaction, the before-state, the Simulation, the
// signature's Confirmation and the block height are all derived from the Quote and the Demo
// wallet's pretend balances, with realistic delays, and they follow the Demo outcome the person
// picked. A confirmed demo Swap writes the Demo wallet's balances, so they match its Balance changes.
import type { Chain } from '../solana/chain.ts'
import type { BuiltTransaction } from '../solana/build.ts'
import type { Quote } from '../jupiter/jupiter.ts'
import type {
  AccountState,
  PrioritizationFee,
  RpcCall,
  SignatureStatus,
  TokenBalance,
  WalletBalances,
} from '../rpc/rpc.ts'
import { base58 } from '../wallet/wallet-standard.ts'

/** The result the person picks for the next demo Swap (the Demo outcome control). */
export type DemoOutcome = 'success' | 'minimum-not-met' | 'rejected' | 'expired'

export const DEMO_OUTCOMES: readonly DemoOutcome[] = [
  'success',
  'minimum-not-met',
  'rejected',
  'expired',
]

/** What the Demo chain reads and writes of the Demo wallet. */
export interface DemoHoldings {
  holdings(): WalletBalances
  setHoldings(holdings: WalletBalances): void
}

/** A token the demo may open an account for: its decimals and program. */
export interface DemoTokenInfo {
  decimals: number
  program: TokenBalance['program']
}

export interface DemoChain extends Chain {
  /** The Demo wallet sent `transaction` under `signature`: Confirmation follows the Demo outcome. */
  sent(transaction: Uint8Array, signature: string): void
}

/** Delays, in ms, close to what the RPC proxy and mainnet take. */
export const DEMO_DELAYS = {
  build: 150,
  read: 200,
  simulate: 600,
  status: 150,
  /** Sent to confirmed: Solana confirms in a couple of slots. */
  confirm: 1600,
  /** Sent to its blockhash's expiry, for the Expired outcome: shortened from about a minute. */
  expire: 10_000,
} as const

const SYSTEM_PROGRAM = '11111111111111111111111111111111'
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'
const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111'
const WRAPPED_SOL = 'So11111111111111111111111111111111111111112'
/** Lamports a 165-byte token account holds to be rent-exempt. */
const TOKEN_ACCOUNT_RENT = 2_039_280n
/** A blockhash stays valid for 150 blocks. */
const BLOCKHASH_LIFETIME = 150
const MS_PER_SLOT = 400
/** Mainnet's slot runs this far ahead of its block height (skipped slots). */
const SLOT_AHEAD_OF_HEIGHT = 27_030_000
const RECENT_SLOTS = 150
/** Mainnet's block height in December 2026, until the first Quote's blockhash says better. */
const START_HEIGHT = 362_184_369
/** Recent prioritization fees in micro-lamports per compute unit, as mainnet's spread looks. */
const FEE_SPREAD = [0, 0, 1000, 5000, 5000, 25_000, 50_000, 100_000, 150_000, 150_000]

const abortError = () => new DOMException('The operation was aborted.', 'AbortError')

/** Lamports of fees the Built transaction pays: the same reading the Review makes. */
export type FeesOf = (quote: Quote) => { networkFee: bigint; priorityFee: bigint }

interface Sent {
  quote: Quote
  outcome: DemoOutcome
  sentAt: number
  /** Set once the Swap's Confirmation was first seen, when its balances are written. */
  landed: { slot: number; err: unknown } | null
}

type Effect =
  | { kind: 'ok'; after: WalletBalances; opened: string | null }
  | { kind: 'failed'; err: unknown; logs: string[] }

export function createDemoChain({
  address,
  wallet,
  outcome,
  clock,
  feesOf,
  tokenOf,
}: {
  /** The Demo wallet's address. */
  address: string
  wallet: DemoHoldings
  /** The Demo outcome the person picked, read when a Swap is simulated and when it is sent. */
  outcome: () => DemoOutcome
  clock: { now(): number; after(ms: number, run: () => void): () => void }
  feesOf: FeesOf
  /** The Receive token's decimals and program, for a token account the Swap opens. */
  tokenOf: (mint: string) => DemoTokenInfo | null
}): DemoChain {
  const builds = new Map<string, Quote>()
  const sent = new Map<string, Sent>()
  let nextBuild = 1
  /** The block height at `at`, from the last Quote built: its blockhash is new then. */
  let anchor = { height: START_HEIGHT, at: clock.now() }

  function wait<T>(ms: number, signal: AbortSignal | undefined, value: () => T): Promise<T> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(abortError())
      const onAbort = () => {
        cancel()
        reject(abortError())
      }
      const cancel = clock.after(ms, () => {
        signal?.removeEventListener('abort', onAbort)
        try {
          resolve(value())
        } catch (error) {
          reject(error)
        }
      })
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }

  const heightAt = (at: number) =>
    anchor.height + Math.max(0, Math.floor((at - anchor.at) / MS_PER_SLOT))

  /** The block height, past the blockhash of an Expired demo Swap once its time is up. */
  function height(): number {
    let value = heightAt(clock.now())
    for (const swap of sent.values())
      if (swap.outcome === 'expired' && clock.now() >= swap.sentAt + DEMO_DELAYS.expire)
        value = Math.max(value, swap.quote.blockhash.lastValidBlockHeight + 1)
    return value
  }

  const slotOf = (blockHeight: number) => blockHeight + SLOT_AHEAD_OF_HEIGHT

  /** The token account the Swap opens for the Receive token: a stable address per mint. */
  const openedAddress = (mint: string) => derive(address, mint)

  /** What the Swap does to `holdings`, or why it fails, from the Quote and its fees. */
  function effect(holdings: WalletBalances, quote: Quote, chosen: DemoOutcome): Effect {
    const { networkFee, priorityFee } = feesOf(quote)
    if (chosen === 'minimum-not-met') return slippageExceeded(quote)
    let lamports = holdings.lamports - networkFee - priorityFee
    const tokens = holdings.tokens.map((t) => ({ ...t }))
    if (quote.inputMint === WRAPPED_SOL) {
      lamports -= quote.inAmount
    } else {
      const account = tokens.find((t) => t.mint === quote.inputMint)
      if (!account || account.amount < quote.inAmount)
        return notEnoughToken(account?.amount ?? 0n, quote.inAmount)
      account.amount -= quote.inAmount
    }
    let opened: string | null = null
    if (quote.outputMint === WRAPPED_SOL) {
      lamports += quote.outAmount
    } else {
      const account = tokens.find((t) => t.mint === quote.outputMint)
      if (account) account.amount += quote.outAmount
      else {
        const info = tokenOf(quote.outputMint) ?? { decimals: 0, program: 'token' }
        opened = openedAddress(quote.outputMint)
        lamports -= TOKEN_ACCOUNT_RENT
        tokens.push({
          address: opened,
          mint: quote.outputMint,
          amount: quote.outAmount,
          decimals: info.decimals,
          program: info.program,
        })
      }
    }
    if (lamports < 0n) return notEnoughSol(holdings.lamports, holdings.lamports - lamports)
    return { kind: 'ok', after: { lamports, tokens }, opened }
  }

  /** Only the fees: a Swap that landed and failed. */
  function feesOnly(holdings: WalletBalances, quote: Quote): WalletBalances {
    const { networkFee, priorityFee } = feesOf(quote)
    return { ...holdings, lamports: holdings.lamports - networkFee - priorityFee }
  }

  function stateOf(holdings: WalletBalances, account: string): AccountState | null {
    if (account === address)
      return { lamports: holdings.lamports, owner: SYSTEM_PROGRAM, data: new Uint8Array(0) }
    const token = holdings.tokens.find((t) => t.address === account)
    if (!token) return null
    return {
      lamports: TOKEN_ACCOUNT_RENT,
      owner: token.program === 'token' ? TOKEN_PROGRAM : TOKEN_2022_PROGRAM,
      data: tokenAccountData(token.mint, address, token.amount),
    }
  }

  /** The Swap lands: success writes the Demo wallet's balances, once. */
  function land(swap: Sent, at: number) {
    const slot = slotOf(heightAt(at))
    const holdings = wallet.holdings()
    const done = effect(holdings, swap.quote, swap.outcome)
    if (done.kind === 'ok') {
      wallet.setHoldings(done.after)
      swap.landed = { slot, err: null }
    } else {
      wallet.setHoldings(feesOnly(holdings, swap.quote))
      swap.landed = { slot, err: done.err }
    }
  }

  function statusOf(signature: string): SignatureStatus | null {
    const swap = sent.get(signature)
    if (!swap || swap.outcome === 'expired' || swap.outcome === 'rejected') return null
    const confirmAt = swap.sentAt + DEMO_DELAYS.confirm
    const now = clock.now()
    if (!swap.landed && now >= confirmAt) land(swap, confirmAt)
    if (swap.landed)
      return { slot: swap.landed.slot, err: swap.landed.err, confirmationStatus: 'confirmed' }
    if (now >= swap.sentAt + MS_PER_SLOT)
      return { slot: slotOf(heightAt(now)), err: null, confirmationStatus: 'processed' }
    return null
  }

  return {
    build(quote) {
      return wait(DEMO_DELAYS.build, undefined, () => {
        // The Quote's blockhash is fresh: the chain stands 150 blocks before it stops being valid.
        anchor = {
          height: quote.blockhash.lastValidBlockHeight - BLOCKHASH_LIFETIME,
          at: clock.now(),
        }
        const holdings = wallet.holdings()
        const writable = [address]
        const payAccount = holdings.tokens.find((t) => t.mint === quote.inputMint)
        if (quote.inputMint !== WRAPPED_SOL && payAccount) writable.push(payAccount.address)
        if (quote.outputMint !== WRAPPED_SOL)
          writable.push(
            holdings.tokens.find((t) => t.mint === quote.outputMint)?.address ??
              openedAddress(quote.outputMint),
          )
        const bytes = new TextEncoder().encode(`Routescope demo transaction ${nextBuild++}`)
        const base64 = btoa(String.fromCharCode(...bytes))
        builds.set(base64, quote)
        return { quote, bytes, base64, writable } satisfies BuiltTransaction
      })
    },
    accounts(addresses, call?: RpcCall) {
      return wait(DEMO_DELAYS.read, call?.signal, () => {
        const holdings = wallet.holdings()
        return {
          kind: 'ok' as const,
          value: addresses.map((a) => stateOf(holdings, a)),
          slot: slotOf(height()),
        }
      })
    },
    simulate(built, addresses, call) {
      return wait(DEMO_DELAYS.simulate, call?.signal, () => {
        const { quote } = built
        const result = effect(wallet.holdings(), quote, outcome())
        const slot = slotOf(height())
        const units = unitsFor(quote)
        if (result.kind === 'failed')
          return {
            kind: 'ok' as const,
            slot,
            value: {
              err: result.err,
              logs: result.logs,
              accounts: addresses.map(() => null),
              unitsConsumed: units,
            },
          }
        return {
          kind: 'ok' as const,
          slot,
          value: {
            err: null,
            logs: routeLogs(quote, units),
            accounts: addresses.map((a) => stateOf(result.after, a)),
            unitsConsumed: units,
          },
        }
      })
    },
    blockHeight(call) {
      return wait(DEMO_DELAYS.status, call?.signal, () => ({
        kind: 'ok' as const,
        value: height(),
      }))
    },
    signatureStatuses(signatures, call) {
      return wait(DEMO_DELAYS.status, call?.signal, () => ({
        kind: 'ok' as const,
        value: signatures.map(statusOf),
        slot: slotOf(height()),
      }))
    },
    priorityFees(_accounts, call) {
      return wait(DEMO_DELAYS.read, call?.signal, () => {
        const last = slotOf(height())
        const value: PrioritizationFee[] = []
        for (let i = 0; i < RECENT_SLOTS; i++)
          value.push({
            slot: last - RECENT_SLOTS + 1 + i,
            microLamportsPerCu: FEE_SPREAD[(i * 7) % FEE_SPREAD.length]!,
          })
        return { kind: 'ok' as const, value }
      })
    },
    sent(transaction, signature) {
      const quote = builds.get(btoa(String.fromCharCode(...transaction)))
      if (!quote) return
      sent.set(signature, { quote, outcome: outcome(), sentAt: clock.now(), landed: null })
    },
  }
}

/** Compute units, as a Route of this many Steps uses about. */
const unitsFor = (quote: Quote) => 62_000 + 41_000 * quote.routePlan.length

function routeLogs(quote: Quote, units: number): string[] {
  return [
    'Demo: derived from the Quote, not run on mainnet',
    `Program ${COMPUTE_BUDGET_PROGRAM} invoke [1]`,
    `Program ${COMPUTE_BUDGET_PROGRAM} success`,
    `Program ${JUPITER_PROGRAM} invoke [1]`,
    'Program log: Instruction: Route',
    ...quote.routePlan.map(
      (step) =>
        `Program log: ${step.swapInfo.label}: ${step.swapInfo.inAmount} in, ${step.swapInfo.outAmount} out`,
    ),
    `Program ${JUPITER_PROGRAM} consumed ${units} of 1400000 compute units`,
    `Program ${JUPITER_PROGRAM} success`,
  ]
}

/** Jupiter's SlippageToleranceExceeded, as mainnet's Simulation reports it. */
function slippageExceeded(quote: Quote): Effect {
  const first = quote.routePlan[0]?.swapInfo.label ?? 'the first pool'
  return {
    kind: 'failed',
    err: { InstructionError: [2, { Custom: 6001 }] },
    logs: [
      'Demo: derived from the Quote, not run on mainnet',
      `Program ${JUPITER_PROGRAM} invoke [1]`,
      'Program log: Instruction: Route',
      `Program log: ${first}: the price moved before the swap landed`,
      'Program log: AnchorError occurred. Error Code: SlippageToleranceExceeded. Error Number: 6001. Error Message: Slippage tolerance exceeded.',
      `Program ${JUPITER_PROGRAM} failed: custom program error: 0x1771`,
    ],
  }
}

function notEnoughToken(held: bigint, needed: bigint): Effect {
  return {
    kind: 'failed',
    err: { InstructionError: [2, { Custom: 1 }] },
    logs: [
      'Demo: derived from the Quote, not run on mainnet',
      `Program ${TOKEN_PROGRAM} invoke [2]`,
      'Program log: Instruction: Transfer',
      `Program log: Error: insufficient funds (${held} held, ${needed} needed)`,
      `Program ${TOKEN_PROGRAM} failed: custom program error: 0x1`,
    ],
  }
}

function notEnoughSol(held: bigint, needed: bigint): Effect {
  return {
    kind: 'failed',
    err: { InstructionError: [1, { Custom: 1 }] },
    logs: [
      'Demo: derived from the Quote, not run on mainnet',
      `Program ${SYSTEM_PROGRAM} invoke [1]`,
      `Transfer: insufficient lamports ${held}, need ${needed}`,
      `Program ${SYSTEM_PROGRAM} failed: custom program error: 0x1`,
    ],
  }
}

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

/** A 32-byte address from base58. */
function keyBytes(text: string): Uint8Array {
  let n = 0n
  for (const char of text) n = n * 58n + BigInt(ALPHABET.indexOf(char))
  const bytes = new Uint8Array(32)
  for (let i = 31; i >= 0; i--) {
    bytes[i] = Number(n & 0xffn)
    n >>= 8n
  }
  return bytes
}

/** A pretend address for the token account the Swap opens: the owner and mint mixed. */
function derive(owner: string, mint: string): string {
  const a = keyBytes(owner)
  const b = keyBytes(mint)
  return base58(a.map((byte, i) => byte ^ b[31 - i]! ^ 0x5a))
}

/** An initialized 165-byte SPL token account: no delegate, no close authority. */
function tokenAccountData(mint: string, owner: string, amount: bigint): Uint8Array {
  const data = new Uint8Array(165)
  data.set(keyBytes(mint), 0)
  data.set(keyBytes(owner), 32)
  let n = amount
  for (let i = 64; i < 72; i++) {
    data[i] = Number(n & 0xffn)
    n >>= 8n
  }
  data[108] = 1
  return data
}
