import { VersionedTransaction } from '@solana/web3.js'
import { Buffer } from 'buffer'
import { describe, expect, it } from 'vitest'
import forWallet from '../../../fixtures/review/build-1-sol-usdc-for-wallet.json'
import simulation from '../../../fixtures/review/simulate-1-sol-usdc.json'
import { fakeClock } from '../../test-clock.ts'
import { createBudget, Priority } from '../jupiter/budget.ts'
import { createJupiter, type Quote } from '../jupiter/jupiter.ts'
import { replay } from '../jupiter/replay.ts'
import { buildTransaction } from './build.ts'

const simulatedAddresses = (
  simulation.request.body.params[1] as { accounts: { addresses: string[] } }
).accounts.addresses
const ALICE = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'

async function savedQuote(): Promise<Quote> {
  const fetch = (async () => replay(forWallet)) as unknown as typeof globalThis.fetch
  const jupiter = createJupiter({ budget: createBudget({ fetch, clock: fakeClock() }) })
  const answer = await jupiter.quote(
    {
      inputMint: 'So11111111111111111111111111111111111111112',
      outputMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      amount: 1_000_000_000n,
      slippageBps: 50,
      taker: ALICE,
    },
    { priority: Priority.review },
  )
  if (answer.kind !== 'quote') throw new Error(answer.kind)
  return answer.quote
}

describe('the Built transaction', () => {
  it('is a v0 transaction for the wallet, on the Quote’s blockhash, with the lookup table', async () => {
    const quote = await savedQuote()
    const built = buildTransaction(quote)
    const tx = VersionedTransaction.deserialize(built.bytes)
    expect(tx.version).toBe(0)
    expect(tx.message.staticAccountKeys[0]!.toBase58()).toBe(ALICE)
    expect(tx.message.recentBlockhash).toBe('6RaCq7aBXQbBoqFAfXFpuRDDJSSpsR8oQK3seHy6we8d')
    expect(tx.message.addressTableLookups.map((l) => l.accountKey.toBase58())).toEqual([
      'G99EeGmt3NZtS4eU1VFcEpRzq7j7jk37vLZzhvmkWKfp',
    ])
    expect(tx.signatures).toHaveLength(1)
    expect(built.base64).toBe(Buffer.from(built.bytes).toString('base64'))
  })

  it('lists every account it may write, the lookup table’s included', async () => {
    const built = buildTransaction(await savedQuote())
    expect(built.writable).toEqual(simulatedAddresses)
  })

  it('carries exactly the instructions it is given, the compute unit price among them', async () => {
    const quote = await savedQuote()
    const tx = VersionedTransaction.deserialize(buildTransaction(quote).bytes)
    const keys = tx.message.staticAccountKeys.map((k) => k.toBase58())
    const budget = tx.message.compiledInstructions
      .filter((ix) => keys[ix.programIdIndex] === 'ComputeBudget111111111111111111111111111111')
      .map((ix) => Buffer.from(ix.data).toString('base64'))
    expect(budget).toEqual(quote.instructions.computeBudgetInstructions.map((ix) => ix.data))
  })
})
