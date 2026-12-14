import { describe, expect, it } from 'vitest'
import { filterTokens, isMintLike, LISTED, pickToken, rescale, SOL, USDC } from './tokens.ts'

const symbols = (query: string) => filterTokens(LISTED, query).map((t) => t.symbol)
const JUP = LISTED.find((t) => t.symbol === 'JUP')!

describe('Listed tokens', () => {
  it('are the dozen well-known tokens, each with its own mint', () => {
    expect(LISTED.map((t) => t.symbol)).toEqual([
      'SOL',
      'USDC',
      'USDT',
      'JUP',
      'BONK',
      'JitoSOL',
      'mSOL',
      'WIF',
      'PYTH',
      'RAY',
      'ORCA',
      'JTO',
    ])
    expect(new Set(LISTED.map((t) => t.mint)).size).toBe(12)
    for (const token of LISTED) expect(isMintLike(token.mint)).toBe(true)
  })

  it('filter locally by symbol, name or the start of a mint, symbol matches first', () => {
    expect(symbols('')).toHaveLength(12)
    expect(symbols('sol')).toEqual(['SOL', 'JitoSOL', 'mSOL'])
    expect(symbols('jito')).toEqual(['JitoSOL', 'JTO'])
    expect(symbols('dogwif')).toEqual(['WIF'])
    expect(symbols('  usd ')).toEqual(['USDC', 'USDT'])
    expect(symbols('JUPyiw')).toEqual(['JUP'])
    expect(symbols(JUP.mint)).toEqual(['JUP'])
    expect(symbols('nothing like it')).toEqual([])
  })
})

describe('isMintLike', () => {
  it('tells a pasted address from typed text', () => {
    expect(isMintLike(' EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v ')).toBe(true)
    expect(isMintLike('usdc')).toBe(false)
    // 0, O, I and l are not base58.
    expect(isMintLike('0PjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')).toBe(false)
  })
})

describe('pickToken', () => {
  const pair = { pay: SOL, receive: USDC }

  it('replaces the token on the side that was picked', () => {
    expect(pickToken(pair, 'pay', JUP)).toEqual({ pay: JUP, receive: USDC })
    expect(pickToken(pair, 'receive', JUP)).toEqual({ pay: SOL, receive: JUP })
  })

  it("swaps the two when the other side's token is picked", () => {
    expect(pickToken(pair, 'pay', USDC)).toEqual({ pay: USDC, receive: SOL })
    expect(pickToken(pair, 'receive', SOL)).toEqual({ pay: USDC, receive: SOL })
  })

  it('leaves the pair as it is when the same token is picked again', () => {
    expect(pickToken(pair, 'pay', SOL)).toBe(pair)
  })
})

describe('rescale', () => {
  it('keeps the amount a person typed across decimals, rounding down', () => {
    expect(rescale(1_500_000_000n, 9, 6)).toBe(1_500_000n)
    expect(rescale(1_500_000n, 6, 9)).toBe(1_500_000_000n)
    expect(rescale(1_234_567_891n, 9, 5)).toBe(123_456n)
  })
})
