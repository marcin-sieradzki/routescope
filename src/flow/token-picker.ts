import { createStore, type StoreApi } from 'zustand/vanilla'
import type { Clock } from '../clock.ts'
import { Priority } from '../model/quote.ts'
import { filterTokens, isMintLike, LISTED, type Token } from '../model/tokens.ts'
import type { TokenSearchAnswer } from '../model/tokens.ts'

/** What the token picker needs from the Jupiter adapter's Tokens v2 search. */
export interface TokenSearchSource {
  search(
    query: string,
    call: { priority: Priority; signal?: AbortSignal },
  ): Promise<TokenSearchAnswer>
}

/**
 * `waiting`: for typing to pause. `paused`: Jupiter rate-limited the search; it runs again at
 * `retryAt`. `failed`: the search didn't answer; the Listed matches still show.
 */
export type TokenSearchStatus = 'idle' | 'waiting' | 'searching' | 'done' | 'paused' | 'failed'

export interface TokenPickerState {
  query: string
  /** The Listed tokens that match, filtered locally. */
  listed: Token[]
  /** Tokens v2's answer for `query`, without the Listed tokens. */
  found: Token[]
  status: TokenSearchStatus
  retryAt: number | null
}

export interface TokenPicker {
  store: StoreApi<TokenPickerState>
  setQuery(query: string): void
  /** Back to the Listed tokens, as when the picker opens. */
  clear(): void
}

const PAUSE_MS = 400
const MIN_SEARCH_LENGTH = 2

export function createTokenPicker({
  source,
  clock,
  listed = LISTED,
}: {
  source: TokenSearchSource
  clock: Clock
  listed?: readonly Token[]
}): TokenPicker {
  const initial = (): TokenPickerState => ({
    query: '',
    listed: [...listed],
    found: [],
    status: 'idle',
    retryAt: null,
  })
  const store = createStore<TokenPickerState>(initial)
  const listedMints = new Set(listed.map((t) => t.mint))
  const answers = new Map<string, Token[]>()
  let inFlight: AbortController | null = null
  let cancelTimer: (() => void) | null = null

  function cancel() {
    inFlight?.abort()
    inFlight = null
    cancelTimer?.()
    cancelTimer = null
  }

  async function search(query: string) {
    cancelTimer = null
    const controller = new AbortController()
    inFlight = controller
    store.setState({ status: 'searching', retryAt: null })
    let answer: TokenSearchAnswer
    try {
      answer = await source.search(query, {
        priority: Priority.tokenSearch,
        signal: controller.signal,
      })
    } catch (error) {
      if (controller.signal.aborted) return
      throw error
    }
    if (controller.signal.aborted) return
    inFlight = null
    switch (answer.kind) {
      case 'tokens': {
        const found = answer.tokens.filter((t) => !listedMints.has(t.mint))
        answers.set(query, found)
        store.setState({ status: 'done', found })
        return
      }
      case 'rate-limited':
        store.setState({ status: 'paused', retryAt: answer.resetAt })
        cancelTimer = clock.after(answer.resetAt - clock.now(), () => void search(query))
        return
      case 'failed':
        store.setState({ status: 'failed' })
    }
  }

  return {
    store,
    setQuery(text) {
      cancel()
      const query = text.trim()
      const matches = filterTokens(listed, query)
      const known = answers.get(query)
      const base = { query: text, listed: matches, retryAt: null }
      if (!query) return store.setState({ ...base, found: [], status: 'idle' })
      if (known) return store.setState({ ...base, found: known, status: 'done' })
      const mint = isMintLike(query)
      if ((mint && listedMints.has(query)) || (!mint && query.length < MIN_SEARCH_LENGTH))
        return store.setState({ ...base, found: [], status: 'done' })
      if (mint) {
        store.setState({ ...base, found: [] })
        void search(query)
        return
      }
      store.setState({ ...base, found: [], status: 'waiting' })
      cancelTimer = clock.after(PAUSE_MS, () => void search(query))
    },
    clear() {
      cancel()
      store.setState(initial())
    },
  }
}
