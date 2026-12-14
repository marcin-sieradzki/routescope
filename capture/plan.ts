// What the capture page records, and how: each Capture is asked the way the app asks it, through
// the same adapters (the Jupiter budget, `/build`, Price v3, Tokens v2, the RPC adapter and the
// Built transaction), and shaped into the fixture it replaces by name. Fetch and the clock are
// passed in, so tests run the whole plan against saved answers.
import '../src/adapters/solana/buffer.ts'
import { PublicKey } from '@solana/web3.js'
import type { Clock } from '../src/clock.ts'
import { createBudget, Priority, type Budget } from '../src/adapters/jupiter/budget.ts'
import {
  createJupiter,
  JUPITER_BASE,
  type Quote,
  type QuoteAnswer,
  type QuoteRequest,
} from '../src/adapters/jupiter/jupiter.ts'
import { createTokenSearch } from '../src/adapters/jupiter/tokens.ts'
import { createRpc, type Rpc, type RpcAnswer, type Simulation } from '../src/adapters/rpc/rpc.ts'
import { buildTransaction, type BuiltTransaction } from '../src/adapters/solana/build.ts'
import { alternativeDexes } from '../src/model/alternatives.ts'
import { PLACEHOLDER_TAKER } from '../src/model/quote.ts'
import { explainFailure, type SimulationFailure } from '../src/model/review.ts'
import { LISTED, SOL, USDC } from '../src/model/tokens.ts'
import { FIXTURE_RPC_URL, toCapture, type Capture } from './shape.ts'

const JUP = LISTED.find((token) => token.symbol === 'JUP')!.mint
const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const ASSOCIATED_TOKEN_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL'
const SLIPPAGE_BPS = 50
const LAMPORTS_PER_SOL = 1_000_000_000n
const COMMITMENT = { commitment: 'confirmed' }

export interface CaptureContext {
  /** Calls Jupiter; every call but the 429's goes through one paced budget (ADR 0007). */
  jupiterFetch: typeof globalThis.fetch
  /** Calls the RPC proxy, running locally with the Helius key (ADR 0011). */
  rpcFetch: typeof globalThis.fetch
  /** The local proxy's absolute URL. */
  rpcUrl: string
  clock: Clock
  /** The funded wallet the Simulations are run for; any will do, nothing is signed. */
  wallet: string | null
  /** Real signatures for `getSignatureStatuses`: a finalized one, a failed one, an unknown one. */
  signatures: string[]
  /** How long a 0 bps Quote waits for the price to move before it is Simulated, and how often. */
  slippage?: { waitMs: number; tries: number }
  /** The budget's spacing; the app's 2.2 s unless a test says otherwise. */
  spacingMs?: number
}

/** One Capture ready to save; with a `problem` it is shown and not saved. */
export interface Recorded {
  file: string
  capture: Capture
  problem: string | null
}

export interface Step {
  id: string
  title: string
  /** What the step needs from the page before it can run. */
  needs: 'wallet' | 'signatures' | null
  /** The fixtures it replaces; Single-DEX alternatives the app picks are found as it runs. */
  files: string[]
  run(): Promise<Recorded[]>
}

/** A DEX label as a file name part: `Raydium CLMM` is `raydium-clmm`. */
export const dexSlug = (label: string): string =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** The wallet's associated token account for `mint` under the Token program. */
export function associatedTokenAccount(owner: string, mint: string): string {
  return PublicKey.findProgramAddressSync(
    [
      new PublicKey(owner).toBuffer(),
      new PublicKey(TOKEN_PROGRAM).toBuffer(),
      new PublicKey(mint).toBuffer(),
    ],
    new PublicKey(ASSOCIATED_TOKEN_PROGRAM),
  )[0].toBase58()
}

export function isAddress(text: string): boolean {
  try {
    return new PublicKey(text).toBase58() === text
  } catch {
    return false
  }
}

const NOTE = 'Captured with `npm run capture` in Marcin’s Chrome (ticket #14).'
const sol = (n: number) => BigInt(n) * LAMPORTS_PER_SOL

/** Jupiter's own Response for the last call through the budget, as the adapter received it. */
function tap(budget: Budget) {
  let last: { url: string; response: Response } | null = null
  return {
    budget: {
      async fetch(url, call) {
        const response = await budget.fetch(url, call)
        last = { url, response: response.clone() }
        return response
      },
    } satisfies Budget,
    take() {
      const taken = last
      last = null
      return taken
    },
  }
}

/** The RPC adapter's own request and Response for the last call. */
function tapFetch(fetch: typeof globalThis.fetch) {
  let last: { body: unknown; response: Response } | null = null
  return {
    fetch: (async (input, init) => {
      const response = await fetch(input, init)
      last = { body: JSON.parse(String(init?.body)), response: response.clone() }
      return response
    }) as typeof globalThis.fetch,
    take() {
      const taken = last
      last = null
      return taken
    },
  }
}

export function capturePlan(ctx: CaptureContext): { steps: Step[]; limit: Step } {
  const { clock } = ctx
  const budget = createBudget({ fetch: ctx.jupiterFetch, clock, spacingMs: ctx.spacingMs })
  const jupiterTap = tap(budget)
  const jupiter = createJupiter({ budget: jupiterTap.budget })
  const tokens = createTokenSearch({ budget: jupiterTap.budget })
  const capturedAt = () => new Date(clock.now()).toISOString()
  const wait = (ms: number) => new Promise<void>((resolve) => clock.after(ms, resolve))
  const slippage = ctx.slippage ?? { waitMs: 20_000, tries: 6 }

  async function fromJupiter(file: string, note: string, problem: string | null) {
    const taken = jupiterTap.take()
    if (!taken) throw new Error(`Jupiter did not answer for ${file} (network or CORS)`)
    const capture = await toCapture({
      request: { url: taken.url },
      response: taken.response,
      note: `${NOTE} ${note}`,
      capturedAt: capturedAt(),
    })
    return { file, capture, problem }
  }

  /** A `/build` call; a 429 is waited out by the budget and asked again, up to three times. */
  async function quote(request: QuoteRequest, priority: Priority): Promise<QuoteAnswer> {
    for (let attempt = 0; ; attempt++) {
      const answer = await jupiter.quote(request, { priority })
      if (answer.kind !== 'rate-limited' || attempt === 2) return answer
      jupiterTap.take()
    }
  }

  const describe = (answer: QuoteAnswer) =>
    answer.kind === 'failed' && answer.reason !== 'network'
      ? `${answer.reason} (${answer.status})`
      : answer.kind

  async function quoteCapture(
    file: string,
    request: QuoteRequest,
    note: string,
    expect: 'quote' | 'no-route' = 'quote',
  ): Promise<{ recorded: Recorded; quote: Quote | null }> {
    const answer = await quote(request, Priority.bestQuote)
    if (answer.kind === 'rate-limited' || (answer.kind === 'failed' && answer.reason === 'network'))
      throw new Error(`Jupiter did not answer for ${file}: ${describe(answer)}`)
    const problem =
      answer.kind === expect ? null : `expected ${expect}, Jupiter answered ${describe(answer)}`
    return {
      recorded: await fromJupiter(file, note, problem),
      quote: answer.kind === 'quote' ? answer.quote : null,
    }
  }

  const solToUsdc = (amount: bigint, extra: Partial<QuoteRequest> = {}): QuoteRequest => ({
    inputMint: SOL.mint,
    outputMint: USDC.mint,
    amount,
    slippageBps: SLIPPAGE_BPS,
    taker: PLACEHOLDER_TAKER,
    ...extra,
  })

  /** A "Try a size" preset, the Single-DEX alternatives named here, then those the app asks for. */
  function preset(size: number, fixed: { dex: string; file: string; expect?: 'no-route' }[]): Step {
    const base = `jupiter/build-${size}-sol-usdc`
    return {
      id: `quote-${size}`,
      title: `${size.toLocaleString('en')} SOL to USDC, with its Single-DEX alternatives`,
      needs: null,
      files: [`${base}.json`, ...fixed.map((f) => f.file)],
      async run() {
        const best = await quoteCapture(
          `${base}.json`,
          solToUsdc(sol(size)),
          `The ${size.toLocaleString('en')} SOL preset, keyless, for the placeholder Quote taker.`,
        )
        const recorded = [best.recorded]
        const asked = new Set(fixed.map((f) => f.dex))
        const picked = best.quote ? alternativeDexes(best.quote).filter((d) => !asked.has(d)) : []
        for (const { dex, file, expect } of fixed)
          recorded.push(
            (await quoteCapture(file, solToUsdc(sol(size), { dexes: dex }), `${dex} only.`, expect))
              .recorded,
          )
        for (const dex of picked) {
          const answer = await quote(solToUsdc(sol(size), { dexes: dex }), Priority.alternatives)
          if (
            answer.kind === 'rate-limited' ||
            (answer.kind === 'failed' && answer.reason === 'network')
          )
            throw new Error(`Jupiter did not answer for ${dex} only: ${describe(answer)}`)
          const suffix = answer.kind === 'no-route' ? '-no-route' : ''
          const problem =
            answer.kind === 'quote' || answer.kind === 'no-route'
              ? null
              : `Jupiter answered ${describe(answer)}`
          recorded.push(
            await fromJupiter(
              `${base}-${dexSlug(dex)}${suffix}.json`,
              `${dex} only: a Single-DEX alternative the app asks for at this size.`,
              problem,
            ),
          )
        }
        return recorded
      },
    }
  }

  // --- The RPC proxy --------------------------------------------------------------------------

  /** A fresh adapter per Capture, so its JSON-RPC id is 1 as in the fixtures. */
  async function viaRpc<T>(
    file: string,
    note: string,
    ask: (rpc: Rpc) => Promise<RpcAnswer<T>>,
  ): Promise<{ recorded: Recorded; answer: RpcAnswer<T> }> {
    const fetchTap = tapFetch(ctx.rpcFetch)
    const answer = await ask(createRpc({ fetch: fetchTap.fetch, url: ctx.rpcUrl }))
    const taken = fetchTap.take()
    if (!taken) throw new Error(`The RPC proxy did not answer for ${file}`)
    const capture = await toCapture({
      request: { url: FIXTURE_RPC_URL, body: taken.body },
      response: taken.response,
      note: `${NOTE} Through the local RPC proxy. ${note}`,
      capturedAt: capturedAt(),
    })
    const problem =
      answer.kind === 'ok'
        ? null
        : `RPC unavailable: ${answer.reason}${'status' in answer ? ` (${answer.status})` : ''}${'message' in answer ? `: ${answer.message}` : ''}`
    return { recorded: { file, capture, problem }, answer }
  }

  /** One call the app sends inside a batch, sent alone with id 1 as the fixtures keep it. */
  async function rawRpc(file: string, note: string, method: string, params: unknown[]) {
    const body = { jsonrpc: '2.0', id: 1, method, params }
    const response = await ctx.rpcFetch(ctx.rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const capture = await toCapture({
      request: { url: FIXTURE_RPC_URL, body },
      response,
      note: `${NOTE} Through the local RPC proxy. ${note}`,
      capturedAt: capturedAt(),
    })
    const answer = capture.response.body as { error?: { message?: string } } | undefined
    const problem =
      response.status !== 200
        ? `RPC unavailable (${response.status})`
        : answer?.error
          ? `RPC error: ${answer.error.message ?? ''}`
          : null
    return { file, capture, problem }
  }

  const wallet = () => {
    if (!ctx.wallet || !isAddress(ctx.wallet)) throw new Error('Type a wallet address first')
    return ctx.wallet
  }

  /** `/build` for the wallet, then the Built transaction exactly as the Review assembles it. */
  async function buildFor(owner: string, request: Omit<QuoteRequest, 'taker'>, priority: Priority) {
    const answer = await quote({ ...request, taker: owner }, priority)
    return { answer, built: answer.kind === 'quote' ? buildTransaction(answer.quote) : null }
  }

  const simulated = (answer: RpcAnswer<Simulation>): SimulationFailure | null =>
    answer.kind === 'ok' && answer.value.err !== null
      ? explainFailure(answer.value.err, answer.value.logs)
      : null

  function simulate(file: string, note: string, built: BuiltTransaction) {
    return viaRpc(file, note, (rpc) => rpc.simulate(built.base64, built.writable))
  }

  /**
   * Minimum received not met, for real: a 0 bps Quote, Simulated after the price has had time to
   * move, until Jupiter's program refuses it (error 6001).
   */
  async function minimumNotMet(file: string, outputMint: string): Promise<Recorded[]> {
    const owner = wallet()
    let last: Recorded | null = null
    for (let attempt = 1; attempt <= slippage.tries; attempt++) {
      const { answer, built } = await buildFor(
        owner,
        { inputMint: SOL.mint, outputMint, amount: sol(1), slippageBps: 0 },
        Priority.review,
      )
      jupiterTap.take()
      if (!built) throw new Error(`No Quote to Simulate: Jupiter answered ${describe(answer)}`)
      await wait(slippage.waitMs)
      const { recorded, answer: simulation } = await simulate(
        file,
        `A 1 SOL Swap quoted at a 0 bps Slippage limit and Simulated ${slippage.waitMs / 1000} s later (try ${attempt}): Minimum received not met (Jupiter error 6001, 0x1771). A failed Simulation returns no accounts.`,
        built,
      )
      if (recorded.problem) return [recorded]
      if (simulated(simulation)?.kind === 'minimum-not-met') return [recorded]
      last = {
        ...recorded,
        problem: `the price did not move enough in ${slippage.tries} tries; run this step again`,
      }
    }
    return [last!]
  }

  const steps: Step[] = [
    preset(1, []),
    preset(250, []),
    preset(5000, [
      { dex: 'BisonFi', file: 'jupiter/build-5000-sol-usdc-bisonfi.json' },
      { dex: 'Whirlpool', file: 'jupiter/build-5000-sol-usdc-whirlpool.json' },
      { dex: 'Raydium CLMM', file: 'jupiter/build-5000-sol-usdc-raydium-clmm.json' },
      {
        dex: 'Scorch',
        file: 'jupiter/build-5000-sol-usdc-scorch-no-route.json',
        expect: 'no-route',
      },
    ]),
    {
      id: 'no-route',
      title: 'No route: 1 lamport of SOL',
      needs: null,
      files: ['jupiter/build-no-route.json'],
      async run() {
        const file = 'jupiter/build-no-route.json'
        const { recorded } = await quoteCapture(
          file,
          solToUsdc(1n),
          '1 lamport of SOL.',
          'no-route',
        )
        return [recorded]
      },
    },
    {
      id: 'prices',
      title: 'Price v3 for SOL and JUP',
      needs: null,
      files: ['jupiter/price-sol-jup.json'],
      async run() {
        const answer = await jupiter.prices([SOL.mint, JUP], { priority: Priority.prices })
        const problem = answer.kind === 'prices' ? null : `Jupiter answered ${answer.kind}`
        return [await fromJupiter('jupiter/price-sol-jup.json', 'SOL and JUP in USD.', problem)]
      },
    },
    {
      id: 'tokens',
      title: 'Token search: “usd” and the JUP mint',
      needs: null,
      files: ['jupiter/tokens-search-usd.json', 'jupiter/tokens-search-jup-mint.json'],
      async run() {
        const recorded: Recorded[] = []
        for (const [query, file, note] of [
          ['usd', 'jupiter/tokens-search-usd.json', 'Tokens v2 search for “usd”.'],
          [JUP, 'jupiter/tokens-search-jup-mint.json', 'A pasted mint: the JUP mint.'],
        ] as const) {
          const answer = await tokens.search(query, { priority: Priority.tokenSearch })
          const problem = answer.kind === 'tokens' ? null : `Jupiter answered ${answer.kind}`
          recorded.push(await fromJupiter(file, note, problem))
        }
        return recorded
      },
    },
    {
      id: 'chain',
      title: 'Block height and recent priority fees',
      needs: null,
      files: ['rpc/get-block-height.json', 'rpc/get-recent-prioritization-fees.json'],
      async run() {
        const height = await viaRpc('rpc/get-block-height.json', 'Block height.', (rpc) =>
          rpc.blockHeight(),
        )
        const fees = await viaRpc(
          'rpc/get-recent-prioritization-fees.json',
          'Recent slots for the Jupiter program, in micro-lamports per compute unit.',
          (rpc) => rpc.recentPrioritizationFees([JUPITER_PROGRAM]),
        )
        return [height.recorded, fees.recorded]
      },
    },
    {
      id: 'wallet',
      title: 'The wallet’s balances and accounts',
      needs: 'wallet',
      files: [
        'rpc/get-balance.json',
        'rpc/get-token-accounts-by-owner-token.json',
        'rpc/get-token-accounts-by-owner-token-2022.json',
        'rpc/get-multiple-accounts.json',
      ],
      async run() {
        const owner = wallet()
        const accounts = (program: string) => [
          owner,
          { programId: program },
          { encoding: 'jsonParsed', ...COMMITMENT },
        ]
        const recorded = [
          await rawRpc('rpc/get-balance.json', 'The wallet’s SOL.', 'getBalance', [
            owner,
            COMMITMENT,
          ]),
          await rawRpc(
            'rpc/get-token-accounts-by-owner-token.json',
            'The wallet’s token accounts under the Token program.',
            'getTokenAccountsByOwner',
            accounts(TOKEN_PROGRAM),
          ),
          await rawRpc(
            'rpc/get-token-accounts-by-owner-token-2022.json',
            'The wallet’s token accounts under the Token-2022 program.',
            'getTokenAccountsByOwner',
            accounts(TOKEN_2022_PROGRAM),
          ),
        ]
        const read = [
          owner,
          associatedTokenAccount(owner, USDC.mint),
          associatedTokenAccount(owner, JUP),
        ]
        const many = await viaRpc(
          'rpc/get-multiple-accounts.json',
          'The wallet, its USDC account and its JUP account (null when it has none).',
          (rpc) => rpc.accounts(read),
        )
        return [...recorded, many.recorded]
      },
    },
    {
      id: 'signatures',
      title: 'Signature statuses',
      needs: 'signatures',
      files: ['rpc/get-signature-statuses.json'],
      async run() {
        if (ctx.signatures.length === 0) throw new Error('Paste signatures first')
        const { recorded } = await viaRpc(
          'rpc/get-signature-statuses.json',
          'Statuses of the signatures pasted into the capture page, from history.',
          (rpc) => rpc.signatureStatuses(ctx.signatures.slice(0, 10)),
        )
        return [recorded]
      },
    },
    {
      id: 'review',
      title: 'Review of 1 SOL to USDC: build, before-state, Simulation',
      needs: 'wallet',
      files: [
        'review/build-1-sol-usdc-for-wallet.json',
        'review/get-multiple-accounts-1-sol-usdc.json',
        'review/simulate-1-sol-usdc.json',
      ],
      async run() {
        const owner = wallet()
        const { answer, built } = await buildFor(
          owner,
          { inputMint: SOL.mint, outputMint: USDC.mint, amount: sol(1), slippageBps: SLIPPAGE_BPS },
          Priority.review,
        )
        const build = await fromJupiter(
          'review/build-1-sol-usdc-for-wallet.json',
          'The 1 SOL to USDC Quote built for the wallet typed into the capture page.',
          built ? null : `expected a Quote, Jupiter answered ${describe(answer)}`,
        )
        if (!built) return [build]
        const mints = [SOL.mint, USDC.mint].filter((mint) => !built.writable.includes(mint))
        const before = await viaRpc(
          'review/get-multiple-accounts-1-sol-usdc.json',
          'Before-state of the 1 SOL to USDC Review: the Built transaction’s writable accounts, then the Pay and Receive mints for the Token-2022 transfer-fee check.',
          (rpc) => rpc.accounts([...built.writable, ...mints]),
        )
        const after = await simulate(
          'review/simulate-1-sol-usdc.json',
          'The Built 1 SOL to USDC transaction Simulated with its writable accounts asked after.',
          built,
        )
        const failure = simulated(after.answer)
        if (failure && !after.recorded.problem)
          after.recorded.problem = `the Simulation failed (${failure.kind}); the wallet needs a little over 1 SOL`
        return [build, before.recorded, after.recorded]
      },
    },
    {
      id: 'review-minimum',
      title: 'Review: Minimum received not met',
      needs: 'wallet',
      files: ['review/simulate-1-sol-usdc-slippage.json'],
      run: () => minimumNotMet('review/simulate-1-sol-usdc-slippage.json', USDC.mint),
    },
    {
      id: 'review-not-enough-sol',
      title: 'Review: not enough SOL',
      needs: 'wallet',
      files: ['review/simulate-sol-usdc-not-enough-sol.json'],
      async run() {
        const owner = wallet()
        const file = 'review/simulate-sol-usdc-not-enough-sol.json'
        const balance = await createRpc({ fetch: ctx.rpcFetch, url: ctx.rpcUrl }).accounts([owner])
        if (balance.kind !== 'ok') throw new Error(`RPC unavailable: ${balance.reason}`)
        const lamports = balance.value[0]?.lamports ?? 0n
        const { answer, built } = await buildFor(
          owner,
          {
            inputMint: SOL.mint,
            outputMint: USDC.mint,
            amount: lamports + LAMPORTS_PER_SOL,
            slippageBps: SLIPPAGE_BPS,
          },
          Priority.review,
        )
        jupiterTap.take()
        if (!built) throw new Error(`No Quote to Simulate: Jupiter answered ${describe(answer)}`)
        const { recorded, answer: simulation } = await simulate(
          file,
          'A Swap of 1 SOL more than the wallet holds, Simulated: not enough SOL.',
          built,
        )
        const failure = simulated(simulation)
        if (!recorded.problem && failure?.kind !== 'not-enough-sol')
          recorded.problem = `expected not enough SOL, the Simulation said ${failure?.kind ?? 'success'}`
        return [recorded]
      },
    },
    {
      id: 'simulate-jup',
      title: 'Simulations of 1 SOL to JUP: success and Minimum received not met',
      needs: 'wallet',
      files: ['rpc/simulate-transaction.json', 'rpc/simulate-transaction-slippage.json'],
      async run() {
        const owner = wallet()
        const { answer, built } = await buildFor(
          owner,
          { inputMint: SOL.mint, outputMint: JUP, amount: sol(1), slippageBps: SLIPPAGE_BPS },
          Priority.review,
        )
        jupiterTap.take()
        if (!built) throw new Error(`No Quote to Simulate: Jupiter answered ${describe(answer)}`)
        const success = await simulate(
          'rpc/simulate-transaction.json',
          'A 1 SOL to JUP Swap built for the wallet and Simulated.',
          built,
        )
        const failure = simulated(success.answer)
        if (failure && !success.recorded.problem)
          success.recorded.problem = `the Simulation failed (${failure.kind}); the wallet needs a little over 1 SOL`
        return [
          success.recorded,
          ...(await minimumNotMet('rpc/simulate-transaction-slippage.json', JUP)),
        ]
      },
    },
  ]

  /**
   * A 429, the one Capture that cannot go through the budget, whose job is never to cause one:
   * the 1 SOL Quote fired in parallel bursts until Jupiter refuses. Run it last.
   */
  const limit: Step = {
    id: 'limit',
    title: 'A 429 (spends the rate limit: run it last)',
    needs: null,
    files: ['jupiter/build-429.json'],
    async run() {
      const params = new URLSearchParams({
        inputMint: SOL.mint,
        outputMint: USDC.mint,
        amount: sol(1).toString(),
        taker: PLACEHOLDER_TAKER,
        slippageBps: String(SLIPPAGE_BPS),
      })
      const url = `${JUPITER_BASE}/swap/v2/build?${params}`
      for (let burst = 0; burst < 8; burst++) {
        const responses = await Promise.all(
          Array.from({ length: 10 }, () => ctx.jupiterFetch(url).catch(() => null)),
        )
        const limited = responses.find((response) => response?.status === 429)
        if (limited) {
          const capture = await toCapture({
            request: { url },
            response: limited,
            note: `${NOTE} The 1 SOL Quote asked in parallel bursts until Jupiter answered 429.`,
            capturedAt: capturedAt(),
          })
          return [{ file: 'jupiter/build-429.json', capture, problem: null }]
        }
      }
      throw new Error('Jupiter answered 80 calls without a 429')
    },
  }

  return { steps, limit }
}
