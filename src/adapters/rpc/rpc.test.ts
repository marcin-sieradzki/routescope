import { describe, expect, it } from 'vitest'
import balance from '../../../fixtures/rpc/get-balance.json'
import blockHeight from '../../../fixtures/rpc/get-block-height.json'
import multipleAccounts from '../../../fixtures/rpc/get-multiple-accounts.json'
import fees from '../../../fixtures/rpc/get-recent-prioritization-fees.json'
import statuses from '../../../fixtures/rpc/get-signature-statuses.json'
import tokenAccounts from '../../../fixtures/rpc/get-token-accounts-by-owner-token.json'
import token2022Accounts from '../../../fixtures/rpc/get-token-accounts-by-owner-token-2022.json'
import simulation from '../../../fixtures/rpc/simulate-transaction.json'
import failedSimulation from '../../../fixtures/rpc/simulate-transaction-slippage.json'
import { createRpc } from './rpc.ts'

const PROXY = 'https://routescope.marcinsieradzki.com/api/rpc'
const WALLET = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'
const USDC_ACCOUNT = 'Borqy3dEjw9az7Uj9nW69A9ZDansFGHWEggUx7tkv44f'
const JUP_ACCOUNT = 'B1rADWGjAKbZYVHMYhS5ZKyMbqFB65vmNNxUXdgFBoh3'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
const SYSTEM = '11111111111111111111111111111111'

interface Saved {
  request: { body: { method: string; params?: unknown } }
  response: { status: number; body: { result?: unknown } }
}
interface SentCall {
  jsonrpc: string
  id: number
  method: string
  params?: unknown
}

/** An RPC adapter whose proxy answers each call from the saved response for its method. */
function rpcAnswering(...saved: Saved[]) {
  const sent: { url: string; init: RequestInit | undefined; body: SentCall | SentCall[] }[] = []
  const fetch = (async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as SentCall | SentCall[]
    sent.push({ url, init, body })
    const answer = (call: SentCall) => {
      const match = saved.find(
        (s) =>
          s.request.body.method === call.method &&
          JSON.stringify(s.request.body.params) === JSON.stringify(call.params),
      )
      if (!match) throw new Error(`no saved answer for ${call.method}`)
      return { ...match.response.body, id: call.id }
    }
    // A batch is answered out of order, as JSON-RPC allows.
    const reply = Array.isArray(body) ? body.map(answer).reverse() : answer(body)
    return Response.json(reply)
  }) as typeof globalThis.fetch
  return { rpc: createRpc({ fetch, url: PROXY }), sent }
}

describe('RPC adapter', () => {
  it('needs the absolute proxy URL', () => {
    expect(() => createRpc({ fetch: globalThis.fetch, url: '/api/rpc' })).toThrow()
  })

  it('reads the wallet balances in one batch: SOL in lamports, tokens of both token programs', async () => {
    const { rpc, sent } = rpcAnswering(balance, tokenAccounts, token2022Accounts)
    const answer = await rpc.balances(WALLET)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.url).toBe(PROXY)
    expect(sent[0]!.init?.method).toBe('POST')
    expect((sent[0]!.body as SentCall[]).map((call) => call.method)).toEqual([
      'getBalance',
      'getTokenAccountsByOwner',
      'getTokenAccountsByOwner',
    ])
    expect(answer).toEqual({
      kind: 'ok',
      slot: 389214577,
      value: {
        lamports: 6_218_403_112n,
        tokens: [
          {
            address: USDC_ACCOUNT,
            mint: USDC,
            amount: 412_385_220n,
            decimals: 6,
            program: 'token',
          },
          {
            address: 'AUH6c4QLMr2qQr9N5Kkpz5astDM9gBNroXCSxQiFTGQv',
            mint: JUP,
            amount: 1_250_500_000n,
            decimals: 6,
            program: 'token',
          },
          {
            address: 'DYougPS3ao5Ticdy5bFcKKcXgSjHVJ2yuwaMgxHpPoQr',
            mint: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo',
            amount: 25_000_000n,
            decimals: 6,
            program: 'token-2022',
          },
        ],
      },
    })
  })

  it('reads account states for the Review, raw bytes and lamports, null when missing', async () => {
    const { rpc } = rpcAnswering(multipleAccounts)
    const answer = await rpc.accounts([WALLET, USDC_ACCOUNT, JUP_ACCOUNT])
    expect(answer.kind).toBe('ok')
    if (answer.kind !== 'ok') return
    expect(answer.slot).toBe(389214577)
    const [wallet, usdc, jup] = answer.value
    expect(wallet).toEqual({ lamports: 6_218_403_112n, owner: SYSTEM, data: new Uint8Array() })
    expect(usdc?.lamports).toBe(2_039_280n)
    expect(usdc?.owner).toBe(TOKEN)
    expect(usdc?.data).toHaveLength(165)
    // An SPL token account's amount is the u64 at byte 64.
    expect(new DataView(usdc!.data.buffer).getBigUint64(64, true)).toBe(412_385_220n)
    expect(jup).toBeNull()
  })

  it('simulates a Built transaction without checking signatures and reads the accounts after', async () => {
    const { rpc, sent } = rpcAnswering(simulation)
    const transaction = simulation.request.body.params[0] as string
    const answer = await rpc.simulate(transaction, [WALLET, USDC_ACCOUNT, JUP_ACCOUNT])
    expect((sent[0]!.body as SentCall).params).toEqual([
      transaction,
      {
        encoding: 'base64',
        sigVerify: false,
        replaceRecentBlockhash: false,
        commitment: 'confirmed',
        accounts: { encoding: 'base64', addresses: [WALLET, USDC_ACCOUNT, JUP_ACCOUNT] },
      },
    ])
    expect(answer.kind).toBe('ok')
    if (answer.kind !== 'ok') return
    expect(answer.slot).toBe(389214579)
    expect(answer.value.err).toBeNull()
    expect(answer.value.unitsConsumed).toBe(133125)
    expect(answer.value.logs).toContain('Program log: Instruction: Route')
    const [wallet, , jup] = answer.value.accounts
    expect(wallet?.lamports).toBe(5_216_333_832n)
    expect(new DataView(jup!.data.buffer).getBigUint64(64, true)).toBe(318_244_051n)
  })

  it('reports a failed Simulation with its error and program log, and no accounts after', async () => {
    const { rpc } = rpcAnswering(failedSimulation)
    const transaction = failedSimulation.request.body.params[0] as string
    const answer = await rpc.simulate(transaction, [WALLET, USDC_ACCOUNT, JUP_ACCOUNT])
    expect(answer.kind).toBe('ok')
    if (answer.kind !== 'ok') return
    expect(answer.value.err).toEqual({ InstructionError: [3, { Custom: 6001 }] })
    expect(answer.value.logs.at(-1)).toBe(
      'Program JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4 failed: custom program error: 0x1771',
    )
    expect(answer.value.accounts).toEqual([null, null, null])
  })

  it('reads signature statuses from history: landed, failed on-chain, not found', async () => {
    const { rpc } = rpcAnswering(statuses)
    const signatures = statuses.request.body.params[0] as string[]
    const answer = await rpc.signatureStatuses(signatures)
    expect(answer).toEqual({
      kind: 'ok',
      slot: 389214617,
      value: [
        { slot: 389211457, err: null, confirmationStatus: 'finalized' },
        {
          slot: 389214605,
          err: { InstructionError: [3, { Custom: 6001 }] },
          confirmationStatus: 'confirmed',
        },
        null,
      ],
    })
  })

  it('reads the block height', async () => {
    const { rpc } = rpcAnswering(blockHeight)
    expect(await rpc.blockHeight()).toEqual({ kind: 'ok', value: 367_802_115 })
  })

  it('reads recent prioritization fees in micro-lamports per compute unit', async () => {
    const { rpc } = rpcAnswering(fees)
    const answer = await rpc.recentPrioritizationFees([
      'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
    ])
    expect(answer.kind).toBe('ok')
    if (answer.kind !== 'ok') return
    expect(answer.value).toHaveLength(150)
    expect(answer.value[0]).toEqual({
      slot: fees.response.body.result[0]!.slot,
      microLamportsPerCu: fees.response.body.result[0]!.prioritizationFee,
    })
  })

  describe('RPC unavailable', () => {
    const proxyAnswering = (respond: () => Response | Promise<Response>) =>
      createRpc({ fetch: (async () => respond()) as typeof globalThis.fetch, url: PROXY })

    it('when the proxy cannot be reached', async () => {
      const rpc = proxyAnswering(() => Promise.reject(new TypeError('Failed to fetch')))
      expect(await rpc.blockHeight()).toEqual({ kind: 'unavailable', reason: 'network' })
    })

    it('when the proxy refuses or is rate-limited', async () => {
      const refusal = (status: number) => () =>
        Response.json(
          { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'x' } },
          { status },
        )
      expect(await proxyAnswering(refusal(403)).blockHeight()).toEqual({
        kind: 'unavailable',
        reason: 'refused',
        status: 403,
      })
      expect(await proxyAnswering(refusal(429)).blockHeight()).toEqual({
        kind: 'unavailable',
        reason: 'rate-limited',
        status: 429,
      })
      expect(await proxyAnswering(refusal(502)).blockHeight()).toEqual({
        kind: 'unavailable',
        reason: 'server',
        status: 502,
      })
    })

    it('when Helius answers a JSON-RPC error', async () => {
      const rpc = proxyAnswering(() =>
        Response.json({
          jsonrpc: '2.0',
          id: 1,
          error: { code: -32005, message: 'Node is behind' },
        }),
      )
      expect(await rpc.blockHeight()).toEqual({
        kind: 'unavailable',
        reason: 'rpc-error',
        code: -32005,
        message: 'Node is behind',
      })
    })

    it('when the answer is not the shape asked for', async () => {
      const rpc = proxyAnswering(() => Response.json({ jsonrpc: '2.0', id: 1, result: 'nope' }))
      expect(await rpc.blockHeight()).toEqual({
        kind: 'unavailable',
        reason: 'bad-response',
        status: 200,
      })
    })
  })

  it('passes an AbortSignal through, and an abort rejects rather than reading as unavailable', async () => {
    const controller = new AbortController()
    const rpc = createRpc({
      url: PROXY,
      fetch: ((_: string, init?: RequestInit) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)),
        )) as typeof globalThis.fetch,
    })
    const pending = rpc.blockHeight({ signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})
