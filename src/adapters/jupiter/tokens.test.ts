import { describe, expect, it } from 'vitest'
import limited from '../../../fixtures/jupiter/build-429.json'
import jupMint from '../../../fixtures/jupiter/tokens-search-jup-mint.json'
import usd from '../../../fixtures/jupiter/tokens-search-usd.json'
import { fakeClock } from '../../test-clock.ts'
import { createBudget, Priority } from './budget.ts'
import { replay, type SavedAnswer } from './replay.ts'
import { createTokenSearch } from './tokens.ts'

const START = Date.UTC(2026, 11, 14, 12)
const search = { priority: Priority.tokenSearch }

function tokensAnswering(answer: (url: string) => Response | Promise<Response>) {
  const clock = fakeClock(START)
  const calls: string[] = []
  const fetch = (async (url: string) => {
    calls.push(url)
    return answer(url)
  }) as typeof globalThis.fetch
  const tokens = createTokenSearch({ budget: createBudget({ fetch, clock }) })
  return { tokens, calls, clock }
}

const answering = (saved: SavedAnswer) => tokensAnswering(() => replay(saved))

describe('Jupiter adapter, Tokens v2 search', () => {
  it('asks /tokens/v2/search with the typed text', async () => {
    const { tokens, calls } = answering(usd)
    await tokens.search('usd', search)
    const url = new URL(calls[0]!)
    expect(url.origin + url.pathname).toBe('https://api.jup.ag/tokens/v2/search')
    expect(url.searchParams.get('query')).toBe('usd')
  })

  it('parses verified, Unverified and Token-2022 tokens, and skips an entry it cannot read', async () => {
    const { tokens } = answering(usd)
    const answer = await tokens.search('usd', search)
    expect(answer).toEqual({
      kind: 'tokens',
      tokens: [
        {
          mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          symbol: 'USDC',
          name: 'USD Coin',
          decimals: 6,
          icon: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/logo.png',
        },
        {
          mint: '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo',
          symbol: 'PYUSD',
          name: 'PayPal USD',
          decimals: 6,
          icon: 'https://static.datapi.jup.ag/tokens/2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo.png',
          token2022: true,
        },
        {
          mint: '6eDtDghBiAUrtjt4Ct1nr391vSnqRwxv1qKiSySLfHVS',
          symbol: 'USDC',
          name: 'USD Coin',
          decimals: 6,
          unverified: true,
        },
      ],
    })
  })

  it('finds the one token for a pasted mint', async () => {
    const { tokens, calls } = answering(jupMint)
    const answer = await tokens.search('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', search)
    expect(new URL(calls[0]!).searchParams.get('query')).toBe(
      'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    )
    expect(answer.kind === 'tokens' && answer.tokens.map((t) => t.symbol)).toEqual(['JUP'])
  })

  it('reports a 429 with its reset time, read against Jupiter’s clock', async () => {
    const { tokens } = answering(limited)
    // Jupiter's Date is 9 s before its reset.
    expect(await tokens.search('usd', search)).toEqual({
      kind: 'rate-limited',
      resetAt: START + 9000,
    })
  })

  it('reports a failure without throwing, for a network error or a body that is not a list', async () => {
    const offline = tokensAnswering(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(await offline.tokens.search('usd', search)).toEqual({ kind: 'failed' })
    const odd = tokensAnswering(() => Response.json({ error: 'bad query' }, { status: 400 }))
    expect(await odd.tokens.search('usd', search)).toEqual({ kind: 'failed' })
  })

  it('rejects with an AbortError when the search is aborted', async () => {
    const { tokens } = answering(usd)
    const controller = new AbortController()
    controller.abort()
    await expect(
      tokens.search('usd', { ...search, signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' })
  })
})
