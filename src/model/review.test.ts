import { describe, expect, it } from 'vitest'
import before from '../../fixtures/review/get-multiple-accounts-1-sol-usdc.json'
import authority from '../../fixtures/review/simulate-authority-changes.json'
import slippage from '../../fixtures/review/simulate-1-sol-usdc-slippage.json'
import simulation from '../../fixtures/review/simulate-1-sol-usdc.json'
import { accountStates } from '../test-accounts.ts'
import { balanceChanges, explainFailure, nothingElseLeaves } from './review.ts'
import { SOL, USDC } from './tokens.ts'

const ALICE = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'
const DRAINER = 'Dra1nEyexb9Q3AvbbkNyMKgGWWh2WcTRu7Fxjb3Ac56T'
const JUP = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo'
const FEES = { networkFee: 5000n, priorityFee: 613_568n }

function oneSolToUsdc() {
  const addresses = (simulation.request.body.params[1] as { accounts: { addresses: string[] } })
    .accounts.addresses
  return balanceChanges({
    wallet: ALICE,
    addresses,
    before: accountStates(before.response.body.result.value.slice(0, addresses.length)),
    after: accountStates(simulation.response.body.result.value.accounts),
    ...FEES,
  })
}

function drainer() {
  return balanceChanges({
    wallet: ALICE,
    addresses: authority.addresses,
    before: accountStates(authority.before.value),
    after: accountStates(authority.after.value.accounts),
    ...FEES,
  })
}

describe('Balance changes from a Simulation', () => {
  it('itemises the SOL line: 1 SOL paid, the Network fee, the Priority fee, no Rent', () => {
    expect(oneSolToUsdc().sol).toEqual({
      before: 6_218_403_112n,
      after: 5_217_784_544n,
      change: -1_000_618_568n,
      networkFee: 5000n,
      priorityFee: 613_568n,
      rent: 0n,
      swap: -1_000_000_000n,
    })
  })

  it('lists only the wallet’s token accounts: its USDC gains, the pool’s vaults are left out', () => {
    expect(oneSolToUsdc().tokens).toEqual([
      {
        address: '2uBgn6bmw95ThCVGVbnXhaxDMWoR1VxeC5QSjQFXyEGx',
        mint: USDC.mint,
        program: 'token',
        before: 412_385_220n,
        after: 470_375_632n,
        change: 57_990_412n,
        opened: false,
      },
    ])
    expect(oneSolToUsdc().authority).toEqual([])
  })

  it('says nothing else leaves the wallet when only SOL and the fees do', () => {
    expect(nothingElseLeaves(oneSolToUsdc(), SOL.mint, 1_000_000_000n)).toBe(true)
  })

  it('counts Rent for a token account the Swap opens, and lists it as opened', () => {
    const changes = drainer()
    expect(changes.sol.rent).toBe(2_074_080n)
    expect(changes.sol.swap).toBe(-100_000_000n)
    expect(changes.tokens).toEqual([
      expect.objectContaining({
        mint: PYUSD,
        program: 'token-2022',
        change: 5_801_552n,
        opened: true,
      }),
    ])
  })
})

describe('Authority changes from a Simulation', () => {
  it('finds a new delegate on the SPL Token account and a new close authority on the Token-2022 one', () => {
    expect(drainer().authority).toEqual([
      {
        kind: 'delegate',
        address: '2uBgn6bmw95ThCVGVbnXhaxDMWoR1VxeC5QSjQFXyEGx',
        mint: USDC.mint,
        from: null,
        to: DRAINER,
        amount: 2n ** 64n - 1n,
      },
    ])
  })

  it('never says nothing else leaves the wallet with an Authority change', () => {
    expect(nothingElseLeaves(drainer(), SOL.mint, 1_000_000_000n)).toBe(false)
  })

  it('finds an owner change, and the wallet handed to another program', () => {
    const states = accountStates(authority.before.value)
    const usdc = states[1]!
    const stolen = new Uint8Array(usdc.data)
    stolen.set(stolen.subarray(0, 32), 32)
    const changes = balanceChanges({
      wallet: ALICE,
      addresses: [ALICE, '2uBgn6bmw95ThCVGVbnXhaxDMWoR1VxeC5QSjQFXyEGx'],
      before: [states[0]!, usdc],
      after: [
        { ...states[0]!, owner: DRAINER },
        { ...usdc, data: stolen },
      ],
      ...FEES,
    })
    expect(changes.authority).toEqual([
      { kind: 'program', address: ALICE, from: '11111111111111111111111111111111', to: DRAINER },
      expect.objectContaining({ kind: 'owner', from: ALICE, to: USDC.mint }),
    ])
    expect(changes.tokens).toEqual([expect.objectContaining({ change: -412_385_220n })])
  })

  it('never says nothing else leaves when a token besides the Pay token goes down', () => {
    const changes = oneSolToUsdc()
    const less = { ...changes, tokens: [{ ...changes.tokens[0]!, change: -1n }] }
    expect(nothingElseLeaves(less, SOL.mint, 1_000_000_000n)).toBe(false)
  })

  it('never says nothing else leaves when SOL beyond the fees goes and SOL is not the Pay token', () => {
    expect(nothingElseLeaves(oneSolToUsdc(), USDC.mint, 1_000_000_000n)).toBe(false)
  })

  it('never says nothing else leaves when more of the Pay token goes than the Pay amount', () => {
    expect(nothingElseLeaves(oneSolToUsdc(), SOL.mint, 999_999_999n)).toBe(false)
    const changes = oneSolToUsdc()
    const usdcPaid = {
      ...changes,
      sol: { ...changes.sol, swap: 0n },
      tokens: [{ ...changes.tokens[0]!, change: -58_000_001n }],
    }
    expect(nothingElseLeaves(usdcPaid, USDC.mint, 58_000_001n)).toBe(true)
    expect(nothingElseLeaves(usdcPaid, USDC.mint, 58_000_000n)).toBe(false)
  })

  it('counts wrapped SOL leaving with SOL when SOL is the Pay token', () => {
    const changes = oneSolToUsdc()
    const wrapped = {
      ...changes,
      sol: { ...changes.sol, swap: -600_000_000n },
      tokens: [
        ...changes.tokens,
        { ...changes.tokens[0]!, mint: SOL.mint, address: 'wsol', change: -400_000_001n },
      ],
    }
    expect(nothingElseLeaves(wrapped, SOL.mint, 1_000_000_000n)).toBe(false)
    expect(nothingElseLeaves(wrapped, SOL.mint, 1_000_000_001n)).toBe(true)
  })
})

describe('a failed Simulation in plain words', () => {
  it('reads Jupiter’s slippage error as Minimum received not met', () => {
    const { err, logs } = slippage.response.body.result.value
    expect(explainFailure(err, logs)).toEqual({ kind: 'minimum-not-met' })
  })

  it('reads not enough SOL, an expired blockhash and an empty token account', () => {
    expect(explainFailure('InsufficientFundsForFee', [])).toEqual({ kind: 'not-enough-sol' })
    expect(explainFailure({ InsufficientFundsForRent: { account_index: 0 } }, [])).toEqual({
      kind: 'not-enough-sol',
    })
    expect(
      explainFailure({ InstructionError: [3, { Custom: 1 }] }, [
        'Transfer: insufficient lamports 2039280, need 1000000000',
      ]),
    ).toEqual({ kind: 'not-enough-sol' })
    expect(explainFailure('BlockhashNotFound', [])).toEqual({ kind: 'expired-blockhash' })
    expect(
      explainFailure({ InstructionError: [4, { Custom: 1 }] }, [
        'Program log: Error: insufficient funds',
      ]),
    ).toEqual({ kind: 'not-enough-token' })
  })

  it('reads a 6001 as Minimum received not met only when Jupiter’s program raised it', () => {
    const DEX = 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc'
    const otherProgram = [
      `Program ${JUP} invoke [1]`,
      `Program ${DEX} invoke [2]`,
      'Program log: AnchorError occurred. Error Code: SlippageToleranceExceeded. Error Number: 6001.',
      `Program ${DEX} failed: custom program error: 0x1771`,
      `Program ${JUP} failed: custom program error: 0x1771`,
    ]
    const err = { InstructionError: [3, { Custom: 6001 }] }
    expect(explainFailure(err, otherProgram).kind).toBe('other')
    // The words alone, without Jupiter's InstructionError, are not enough either.
    expect(explainFailure('AccountInUse', otherProgram.slice(2)).kind).toBe('other')
  })

  it('keeps any other error as it came, for the log disclosure', () => {
    expect(explainFailure({ InstructionError: [2, 'InvalidAccountData'] }, [])).toEqual({
      kind: 'other',
      error: '{"InstructionError":[2,"InvalidAccountData"]}',
    })
  })
})
