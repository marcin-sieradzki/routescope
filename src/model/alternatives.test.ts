import { describe, expect, it } from 'vitest'
import oneSol from '../../fixtures/jupiter/build-1-sol-usdc.json'
import twoFiftySol from '../../fixtures/jupiter/build-250-sol-usdc.json'
import fiveThousandSol from '../../fixtures/jupiter/build-5000-sol-usdc.json'
import raydiumOnly from '../../fixtures/jupiter/build-5000-sol-usdc-raydium-clmm.json'
import whirlpoolOnly from '../../fixtures/jupiter/build-5000-sol-usdc-whirlpool.json'
import { alternativeDexes, savings, shortfall, type Alternative } from './alternatives.ts'
import type { Quote, RoutePlanStep } from './quote.ts'

interface SavedBody {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  otherAmountThreshold: string
  slippageBps: number
  priceImpactPct: string
  routePlan: { swapInfo: Record<string, string>; bps: number }[]
}

/** The Quote the Jupiter adapter parses from a saved `/build` answer, as far as Savings reads it. */
function quoteOf({ response: { body } }: { response: { body: SavedBody } }): Quote {
  const routePlan: RoutePlanStep[] = body.routePlan.map(({ swapInfo, bps }) => ({
    swapInfo: {
      ammKey: swapInfo.ammKey!,
      label: swapInfo.label!,
      inputMint: swapInfo.inputMint!,
      outputMint: swapInfo.outputMint!,
      inAmount: BigInt(swapInfo.inAmount!),
      outAmount: BigInt(swapInfo.outAmount!),
    },
    bps,
  }))
  return {
    inputMint: body.inputMint,
    outputMint: body.outputMint,
    inAmount: BigInt(body.inAmount),
    outAmount: BigInt(body.outAmount),
    otherAmountThreshold: BigInt(body.otherAmountThreshold),
    slippageBps: body.slippageBps,
    priceImpactPct: Number(body.priceImpactPct),
    taker: '2UviS61zvbaMAAGRbU23HrDiGwS64Hj59D95KaPn7GR1',
    routePlan,
    instructions: {
      computeBudgetInstructions: [],
      setupInstructions: [],
      swapInstruction: {
        programId: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
        accounts: [],
        data: '',
      },
      cleanupInstruction: null,
      otherInstructions: [],
      tipInstruction: null,
    },
    addressesByLookupTableAddress: {},
    blockhash: { value: [], lastValidBlockHeight: 1 },
  }
}

const one = quoteOf(oneSol)
const twoFifty = quoteOf(twoFiftySol)
const big = quoteOf(fiveThousandSol)
const quoted = (dex: string, saved: Parameters<typeof quoteOf>[0]): Alternative => ({
  dex,
  kind: 'quote',
  outAmount: quoteOf(saved).outAmount,
})

describe('Swap model: which Single-DEX alternatives to ask for', () => {
  it('takes the two DEXes with the biggest Share of the Route', () => {
    // BisonFi 52.22%, Scorch 24.27%, Whirlpool and Raydium CLMM 23.51% each (the USDT Hop).
    expect(alternativeDexes(big)).toEqual(['BisonFi', 'Scorch'])
    expect(alternativeDexes(twoFifty)).toEqual(['BisonFi', 'Whirlpool'])
  })

  it('adds up a DEX’s Steps, so two Whirlpool Pools count as one DEX', () => {
    expect(alternativeDexes(quoteOf(whirlpoolOnly))).toEqual(['Raydium CLMM', 'Meteora DLMM'])
  })

  it('asks Whirlpool, Raydium CLMM and Meteora DLMM when the Route uses one DEX', () => {
    expect(alternativeDexes(one)).toEqual(['Whirlpool', 'Raydium CLMM', 'Meteora DLMM'])
    // The Route's own DEX alone would be the Route itself.
    expect(alternativeDexes(quoteOf(raydiumOnly))).toEqual(['Whirlpool', 'Meteora DLMM'])
  })
})

describe('Swap model: Savings', () => {
  it('is the Route’s Receive amount less the best Single-DEX alternative’s, in base units', () => {
    const alternatives = [quoted('Raydium CLMM', raydiumOnly), quoted('Whirlpool', whirlpoolOnly)]
    // 289,928.027683 - 289,338.010416 USDC.
    expect(savings(big, alternatives)).toEqual({ amount: 590_017_267n, versus: 'Whirlpool' })
  })

  it('leaves out alternatives with no route, still loading or unavailable', () => {
    const alternatives: Alternative[] = [
      { dex: 'Meteora DLMM', kind: 'no-route' },
      { dex: 'BisonFi', kind: 'loading' },
      { dex: 'Scorch', kind: 'unavailable' },
      quoted('Raydium CLMM', raydiumOnly),
    ]
    // 289,928.027683 - 275,972.251386 USDC.
    expect(savings(big, alternatives)).toEqual({
      amount: 13_955_776_297n,
      versus: 'Raydium CLMM',
    })
    expect(savings(big, alternatives.slice(0, 3))).toBeNull()
  })

  it('is none for a one-Pool Route: there is nothing to split', () => {
    expect(savings(one, [{ dex: 'Whirlpool', kind: 'quote', outAmount: 57_900_000n }])).toBeNull()
  })

  it('is zero, never negative, when an alternative matches or beats the Route', () => {
    const alternatives: Alternative[] = [
      { dex: 'Whirlpool', kind: 'quote', outAmount: big.outAmount + 5n },
    ]
    expect(savings(big, alternatives)).toEqual({ amount: 0n, versus: 'Whirlpool' })
  })
})

describe('Swap model: how much less a Single-DEX alternative gets', () => {
  it('says the shortfall in base units and as a percentage of the Route’s Receive amount', () => {
    const whirlpool = shortfall(big, quoteOf(whirlpoolOnly).outAmount)
    expect(whirlpool.amount).toBe(590_017_267n)
    expect(whirlpool.percent).toBeCloseTo(0.2035, 4)
    const raydium = shortfall(big, quoteOf(raydiumOnly).outAmount)
    expect(raydium.amount).toBe(13_955_776_297n)
    expect(raydium.percent).toBeCloseTo(4.8135, 4)
  })
})
