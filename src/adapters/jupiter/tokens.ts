import { RateLimited, type Budget, type BudgetCall } from './budget.ts'
import { JUPITER_BASE } from './jupiter.ts'

export interface Token {
  symbol: string
  name: string
  mint: string
  decimals: number
  /** A remote icon URL (https only) from Tokens v2. Listed tokens' logos live in the repo instead. */
  icon?: string
  /** Jupiter doesn't mark it verified: it can be quoted, and the Review warns about it. */
  unverified?: true
  /**
   * The mint belongs to Token-2022. Tokens v2 doesn't say whether it charges a transfer fee, so the
   * Review reads the mint's TransferFeeConfig before it refuses one (spec: quote yes, Review no).
   */
  token2022?: true
}

export type TokenSearchAnswer =
  | { kind: 'tokens'; tokens: Token[] }
  | { kind: 'rate-limited'; resetAt: number }
  | { kind: 'failed' }

export interface TokenSearch {
  /** Tokens v2 search by name, symbol or mint. Rejects only with an AbortError. */
  search(query: string, call: BudgetCall): Promise<TokenSearchAnswer>
}

export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'

export function createTokenSearch({
  budget,
  base = JUPITER_BASE,
}: {
  budget: Budget
  base?: string
}): TokenSearch {
  return {
    async search(query, call) {
      const params = new URLSearchParams({ query })
      let body: unknown
      try {
        const response = await budget.fetch(`${base}/tokens/v2/search?${params}`, call)
        if (!response.ok) return { kind: 'failed' }
        body = await response.json()
      } catch (error) {
        if (error instanceof RateLimited) return { kind: 'rate-limited', resetAt: error.resetAt }
        if (error instanceof Error && error.name === 'AbortError') throw error
        return { kind: 'failed' }
      }
      if (!Array.isArray(body)) return { kind: 'failed' }
      return { kind: 'tokens', tokens: body.flatMap((entry) => parseToken(entry) ?? []) }
    },
  }
}

function parseToken(value: unknown): Token | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  const { id, symbol, name, decimals, icon } = raw
  if (typeof id !== 'string' || typeof symbol !== 'string' || typeof name !== 'string') return null
  if (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0 || decimals > 18)
    return null
  const token: Token = { mint: id, symbol, name, decimals }
  if (typeof icon === 'string' && icon.startsWith('https://')) token.icon = icon
  const tags = Array.isArray(raw.tags) ? raw.tags : []
  if (raw.isVerified !== true && !tags.includes('verified')) token.unverified = true
  if (raw.tokenProgram === TOKEN_2022_PROGRAM) token.token2022 = true
  return token
}
