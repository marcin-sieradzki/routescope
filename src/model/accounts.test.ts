import { describe, expect, it } from 'vitest'
import mints from '../../fixtures/review/get-multiple-accounts-token-2022-mints.json'
import authority from '../../fixtures/review/simulate-authority-changes.json'
import before from '../../fixtures/review/get-multiple-accounts-1-sol-usdc.json'
import { accountState, accountStates } from '../test-accounts.ts'
import { chargesTransferFee, decodeTokenAccount, transferFeeOf } from './accounts.ts'

const ALICE = '6anbDQNCcVh2f6okexjaX1VGj6tEnizJ1kV5UTBS8Zhi'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo'

describe('token accounts, decoded by hand', () => {
  it('reads an SPL Token account: mint, owner, amount, no delegate or close authority', () => {
    const [, , usdc] = accountStates(before.response.body.result.value)
    expect(decodeTokenAccount(usdc!)).toEqual({
      program: 'token',
      mint: USDC,
      owner: ALICE,
      amount: 412_385_220n,
      delegate: null,
      delegatedAmount: 0n,
      closeAuthority: null,
    })
  })

  it('reads a delegate on an SPL Token account and a close authority on a Token-2022 account with extensions', () => {
    const [, usdc, pyusd] = accountStates(authority.after.value.accounts)
    expect(decodeTokenAccount(usdc!)).toMatchObject({
      delegate: 'Dra1nEyexb9Q3AvbbkNyMKgGWWh2WcTRu7Fxjb3Ac56T',
      delegatedAmount: 2n ** 64n - 1n,
    })
    expect(pyusd!.data.length).toBeGreaterThan(165)
    expect(decodeTokenAccount(pyusd!)).toEqual({
      program: 'token-2022',
      mint: PYUSD,
      owner: ALICE,
      amount: 5_801_552n,
      delegate: null,
      delegatedAmount: 0n,
      closeAuthority: 'Dra1nEyexb9Q3AvbbkNyMKgGWWh2WcTRu7Fxjb3Ac56T',
    })
  })

  it('is not a token account: the wallet, a pool, a missing account, a mint', () => {
    const states = accountStates(before.response.body.result.value)
    expect(decodeTokenAccount(states[0]!)).toBeNull()
    expect(decodeTokenAccount(states[1] ?? null)).toBeNull()
    expect(decodeTokenAccount(states[3]!)).toBeNull()
    expect(decodeTokenAccount(states.at(-1)!)).toBeNull()
  })
})

describe('the Token-2022 transfer fee', () => {
  const [usdc, pyusd, feeToken] = mints.response.body.result.value.map(accountState)

  it('finds the TransferFeeConfig extension in a Token-2022 mint', () => {
    expect(transferFeeOf(pyusd!)).toEqual({ olderBps: 0, newerBps: 0 })
    expect(transferFeeOf(feeToken!)).toEqual({ olderBps: 100, newerBps: 100 })
    expect(transferFeeOf(usdc!)).toBeNull()
  })

  it('refuses only a mint that charges a fee', () => {
    expect(chargesTransferFee(feeToken!)).toBe(true)
    expect(chargesTransferFee(pyusd!)).toBe(false)
    expect(chargesTransferFee(usdc!)).toBe(false)
    expect(chargesTransferFee(null)).toBe(false)
  })
})
