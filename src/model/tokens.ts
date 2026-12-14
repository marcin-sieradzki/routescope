export interface Token {
  symbol: string
  name: string
  mint: string
  decimals: number
}

// The first of the Listed tokens; the token picker's ticket adds the rest with their logos.
export const SOL: Token = {
  symbol: 'SOL',
  name: 'Solana',
  mint: 'So11111111111111111111111111111111111111112',
  decimals: 9,
}

export const USDC: Token = {
  symbol: 'USDC',
  name: 'USD Coin',
  mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  decimals: 6,
}

// An intermediate token big Routes Hop through; the token picker's ticket lists it with the rest.
export const USDT: Token = {
  symbol: 'USDT',
  name: 'Tether USD',
  mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  decimals: 6,
}
