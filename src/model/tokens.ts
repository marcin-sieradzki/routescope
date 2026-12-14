import { SOL_MINT } from '../adapters/solana/constants.ts'
import type { Token } from '../adapters/jupiter/tokens.ts'

export type { Token, TokenSearchAnswer } from '../adapters/jupiter/tokens.ts'

export const SOL: Token = {
  symbol: 'SOL',
  name: 'Solana',
  mint: SOL_MINT,
  decimals: 9,
}

export const USDC: Token = {
  symbol: 'USDC',
  name: 'USD Coin',
  mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  decimals: 6,
}

export const USDT: Token = {
  symbol: 'USDT',
  name: 'Tether USD',
  mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  decimals: 6,
}

/** The Listed tokens, offered first in the token picker; their logos are saved in the repo. */
export const LISTED: readonly Token[] = [
  SOL,
  USDC,
  USDT,
  {
    symbol: 'JUP',
    name: 'Jupiter',
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    decimals: 6,
  },
  {
    symbol: 'BONK',
    name: 'Bonk',
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    decimals: 5,
  },
  {
    symbol: 'JitoSOL',
    name: 'Jito Staked SOL',
    mint: 'J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn',
    decimals: 9,
  },
  {
    symbol: 'mSOL',
    name: 'Marinade staked SOL',
    mint: 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So',
    decimals: 9,
  },
  {
    symbol: 'WIF',
    name: 'dogwifhat',
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    decimals: 6,
  },
  {
    symbol: 'PYTH',
    name: 'Pyth Network',
    mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
    decimals: 6,
  },
  {
    symbol: 'RAY',
    name: 'Raydium',
    mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
    decimals: 6,
  },
  {
    symbol: 'ORCA',
    name: 'Orca',
    mint: 'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kQGzm9',
    decimals: 6,
  },
  { symbol: 'JTO', name: 'Jito', mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', decimals: 9 },
]

/** A Solana address as typed or pasted: 32 to 44 base58 characters. */
export const isMintLike = (text: string): boolean =>
  /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text.trim())

/**
 * The tokens whose symbol or name contains the text, or whose mint starts with it; symbols that
 * start with it come first, then the list's own order.
 */
export function filterTokens(tokens: readonly Token[], query: string): Token[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...tokens]
  const rank = (t: Token) => {
    const symbol = t.symbol.toLowerCase()
    if (symbol === q || t.mint.toLowerCase() === q) return 0
    if (symbol.startsWith(q)) return 1
    if (symbol.includes(q) || t.name.toLowerCase().includes(q)) return 2
    if (t.mint.toLowerCase().startsWith(q)) return 3
    return -1
  }
  return tokens
    .map((token, at) => ({ token, at, rank: rank(token) }))
    .filter((t) => t.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map((t) => t.token)
}

export type Side = 'pay' | 'receive'

export interface Pair {
  pay: Token
  receive: Token
}

/** Picking a token on one side; picking the other side's token swaps the two. */
export function pickToken(pair: Pair, side: Side, token: Token): Pair {
  const other = side === 'pay' ? pair.receive : pair.pay
  const current = side === 'pay' ? pair.pay : pair.receive
  if (token.mint === current.mint) return pair
  if (token.mint === other.mint) return { pay: pair.receive, receive: pair.pay }
  return side === 'pay' ? { pay: token, receive: pair.receive } : { pay: pair.pay, receive: token }
}

/** The same amount in another token's base units, rounded down: 1.5 SOL (9) to 1.5 USDC (6). */
export function rescale(amount: bigint, from: number, to: number): bigint {
  return to >= from ? amount * 10n ** BigInt(to - from) : amount / 10n ** BigInt(from - to)
}
