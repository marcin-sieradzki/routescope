// Recorded quotes (ADR 0009): in demo, a Quote Jupiter cannot give (rate-limited, network or
// server failure) is answered from the Capture saved for the same pair, size, Slippage limit and
// DEX, parsed the same way as a live answer and labelled with the Capture's date. The Captures
// are loaded on the first failure, never before.
import type { Clock } from '../../clock.ts'
import { createJupiter, type Jupiter, type QuoteAnswer, type QuoteRequest } from './jupiter.ts'
import { replay, type SavedAnswer } from './replay.ts'

const keyOf = (
  r: Pick<QuoteRequest, 'inputMint' | 'outputMint' | 'slippageBps' | 'dexes'> & {
    amount: bigint | string
  },
) => `${r.inputMint}|${r.outputMint}|${r.amount}|${r.slippageBps}|${r.dexes ?? ''}`

/** The request a saved `/build` answer was recorded for, as the key Quotes are matched by. */
function savedKey({ request }: SavedAnswer): string | null {
  const url = new URL(request.url)
  if (!url.pathname.endsWith('/swap/v2/build')) return null
  const p = url.searchParams
  return keyOf({
    inputMint: p.get('inputMint') ?? '',
    outputMint: p.get('outputMint') ?? '',
    amount: p.get('amount') ?? '',
    slippageBps: Number(p.get('slippageBps') ?? 50),
    dexes: p.get('dexes') ?? undefined,
  })
}

export function withRecordedQuotes({
  live,
  load,
  clock,
}: {
  live: Jupiter
  /** The Captures: a lazy import in the browser. */
  load: () => Promise<SavedAnswer[]>
  clock: Clock
}): Jupiter {
  let recordings: Promise<Map<string, SavedAnswer>> | null = null
  /** Jupiter rate-limited us until then: matching Quotes come from the Captures without asking. */
  let limitedUntil = -Infinity

  function captures() {
    if (recordings) return recordings
    const loading = load().then((saved) => {
      const byKey = new Map<string, SavedAnswer>()
      for (const answer of saved) {
        // A 429 is a Capture too, but never a Recorded quote.
        if (answer.response.status === 429) continue
        const key = savedKey(answer)
        if (key) byKey.set(key, answer)
      }
      return byKey
    })
    // A load that failed (a chunk that didn't arrive) is tried again on the next failure.
    loading.catch(() => {
      if (recordings === loading) recordings = null
    })
    recordings = loading
    return loading
  }

  /** The Recorded quote for `request`; null when none matches or the Captures didn't load. */
  async function recorded(request: QuoteRequest): Promise<QuoteAnswer | null> {
    let byKey: Map<string, SavedAnswer>
    try {
      byKey = await captures()
    } catch {
      return null
    }
    const saved = byKey.get(keyOf(request))
    if (!saved) return null
    // Parsed by the same adapter as a live answer, from the saved Response.
    const replayer = createJupiter({ budget: { fetch: async () => replay(saved) } })
    const answer = await replayer.quote(request, { priority: 0 })
    if (answer.kind !== 'quote') return answer
    return { kind: 'quote', quote: { ...answer.quote, recorded: { capturedAt: saved.capturedAt } } }
  }

  return {
    async quote(request, call) {
      if (clock.now() < limitedUntil) {
        const answer = await recorded(request)
        if (answer) return answer
      }
      const answer = await live.quote(request, call)
      if (answer.kind === 'rate-limited') limitedUntil = answer.resetAt
      if (answer.kind !== 'rate-limited' && answer.kind !== 'failed') return answer
      call.signal?.throwIfAborted()
      return (await recorded(request)) ?? answer
    },
    prices: (mints, call) => live.prices(mints, call),
  }
}
