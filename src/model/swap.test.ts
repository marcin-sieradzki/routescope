import { describe, expect, it } from 'vitest'
import fiveThousandSol from '../../fixtures/jupiter/build-5000-sol-usdc.json'
import oneSol from '../../fixtures/jupiter/build-1-sol-usdc.json'
import { withComputeUnitPrice } from './priority-fee.ts'
import type { Quote } from './quote.ts'
import {
  amountText,
  fees,
  minimumReceived,
  needsPrices,
  parseAmount,
  priceImpact,
  rate,
  usdOf,
  usdValues,
} from './swap.ts'
import { SOL, USDC, USDT, type Token } from './tokens.ts'

const JUP: Token = {
  symbol: 'JUP',
  name: 'Jupiter',
  mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  decimals: 6,
}

/** The fields of a Quote the Swap model reads, from a saved `/build` body. */
interface SavedBody {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  otherAmountThreshold: string
  slippageBps: number
  priceImpactPct: string
  computeBudgetInstructions: Quote['instructions']['computeBudgetInstructions']
}

function quoteFrom(body: SavedBody, over: Partial<Quote> = {}): Quote {
  return {
    inputMint: body.inputMint,
    outputMint: body.outputMint,
    inAmount: BigInt(body.inAmount),
    outAmount: BigInt(body.outAmount),
    otherAmountThreshold: BigInt(body.otherAmountThreshold),
    slippageBps: body.slippageBps,
    priceImpactPct: Number(body.priceImpactPct),
    taker: '2UviS61zvbaMAAGRbU23HrDiGwS64Hj59D95KaPn7GR1',
    routePlan: [],
    instructions: {
      computeBudgetInstructions: body.computeBudgetInstructions,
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
    ...over,
  }
}

const one = quoteFrom(oneSol.response.body)
const big = quoteFrom(fiveThousandSol.response.body)

describe('Swap model: Minimum received', () => {
  it('is the Quote’s otherAmountThreshold, in Receive base units', () => {
    expect(minimumReceived(one)).toBe(57_701_913n)
    expect(minimumReceived(big)).toBe(288_478_387_544n)
  })
})

describe('Swap model: Price impact', () => {
  it('turns Jupiter’s fraction into a percentage', () => {
    expect(priceImpact(big).percent).toBeCloseTo(0.41)
  })

  it('tags under 1% low, 1-5% medium, over 5% high, with a word, not just a colour', () => {
    const tag = (priceImpactPct: number) => priceImpact({ ...one, priceImpactPct }).tag
    expect(tag(0.0000172)).toBe('low')
    expect(tag(0.0099)).toBe('low')
    expect(tag(0.01)).toBe('medium')
    expect(tag(0.05)).toBe('medium')
    expect(tag(0.0501)).toBe('high')
  })

  it('never shows a negative impact', () => {
    expect(priceImpact({ ...one, priceImpactPct: -0.0002 }).percent).toBe(0)
  })
})

describe('Swap model: USD display values', () => {
  it('needs no prices when a side is USDC or USDT', () => {
    expect(needsPrices(SOL, USDC)).toBe(false)
    expect(needsPrices(USDT, SOL)).toBe(false)
    expect(needsPrices(SOL, JUP)).toBe(true)
  })

  it('values both sides from the stablecoin side when one is USDC', () => {
    expect(usdValues(one, SOL, USDC, {})).toEqual({ pay: 57.991873, receive: 57.991873 })
  })

  it('values both sides from the stablecoin side when one is USDT, in either direction', () => {
    const reverse = {
      ...one,
      inputMint: USDT.mint,
      outputMint: SOL.mint,
      inAmount: 58_000_000n,
      outAmount: 999_000_000n,
    }
    expect(usdValues(reverse, USDT, SOL, {})).toEqual({ pay: 58, receive: 58 })
  })

  it('uses Price v3 prices otherwise, and shows nothing for a side without a price', () => {
    const solJup = { ...one, outputMint: JUP.mint, outAmount: 140_250_000n }
    const prices = { [SOL.mint]: 158.04, [JUP.mint]: 0.4121 }
    const values = usdValues(solJup, SOL, JUP, prices)
    expect(values.pay).toBeCloseTo(158.04)
    expect(values.receive).toBeCloseTo(57.797)
    expect(usdValues(solJup, SOL, JUP, { [SOL.mint]: 158.04 }).receive).toBeNull()
  })
})

describe('Swap model: rate', () => {
  it('reads both ways: Receive per Pay and Pay per Receive', () => {
    const r = rate(big, SOL, USDC)
    expect(r.receivePerPay).toBeCloseTo(57.9856, 4)
    expect(r.payPerReceive).toBeCloseTo(1 / 57.9856, 8)
  })
})

describe('Swap model: fees', () => {
  it('has a Network fee of 5,000 lamports and a Priority fee from the compute budget', () => {
    // SetComputeUnitLimit 613,568 CU at SetComputeUnitPrice 1,000,000 micro-lamports per CU.
    expect(fees(one)).toEqual({ networkFee: 5000n, priorityFee: 613_568n })
  })

  it('without a unit limit, charges Solana’s default per instruction, the compute budget’s own left out', () => {
    // Only a SetComputeUnitPrice of 1,000,000 micro-lamports per CU, no limit.
    const price = withComputeUnitPrice([], 1_000_000n)
    const noLimit = {
      ...one,
      instructions: { ...one.instructions, computeBudgetInstructions: price },
    }
    const { setupInstructions, cleanupInstruction, otherInstructions, tipInstruction } =
      one.instructions
    const counted =
      setupInstructions.length +
      1 +
      (cleanupInstruction ? 1 : 0) +
      otherInstructions.length +
      (tipInstruction ? 1 : 0)
    expect(fees(noLimit).priorityFee).toBe(BigInt(Math.min(counted * 200_000, 1_400_000)))
  })

  it('has no Priority fee when the Quote sets no compute unit price', () => {
    const bare = { ...one, instructions: { ...one.instructions, computeBudgetInstructions: [] } }
    expect(fees(bare)).toEqual({ networkFee: 5000n, priorityFee: 0n })
  })
})

describe('Swap model: typed amounts', () => {
  it('parses a typed Pay amount into base units', () => {
    expect(parseAmount('1', 9)).toBe(1_000_000_000n)
    expect(parseAmount('5,000.5', 9)).toBe(5_000_500_000_000n)
    expect(parseAmount('.25', 6)).toBe(250_000n)
    expect(parseAmount('0.000001', 6)).toBe(1n)
  })

  it('refuses text that is not an amount, or more decimals than the token has', () => {
    for (const text of ['', '.', 'abc', '1.2.3', '-1', '0.0000001'])
      expect(parseAmount(text, 6)).toBeNull()
  })

  it('writes base units back as plain text, for flipping the Receive amount into Pay', () => {
    expect(amountText(57_991_873n, 6)).toBe('57.991873')
    expect(amountText(5_000_000_000_000n, 9)).toBe('5000')
    expect(amountText(1n, 9)).toBe('0.000000001')
  })
})

describe('Swap model: USD of an amount', () => {
  it('counts USDC and USDT as one dollar, prices other tokens from Price v3, else none', () => {
    expect(usdOf(590_017_267n, USDC, {})).toBeCloseTo(590.017267, 6)
    expect(usdOf(2_500_000n, USDT, {})).toBe(2.5)
    expect(usdOf(1_500_000_000n, SOL, { [SOL.mint]: 158 })).toBeCloseTo(237)
    expect(usdOf(1_500_000_000n, SOL, {})).toBeNull()
  })
})
