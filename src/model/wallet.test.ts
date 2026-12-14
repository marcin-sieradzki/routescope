import { describe, expect, it } from 'vitest'
import { SOL, USDC, USDT, type Token } from './tokens.ts'
import {
  balanceOf,
  halfPay,
  heldPriceMints,
  maxPay,
  overBalance,
  walletWorth,
  type Holdings,
} from './wallet.ts'

const JUP: Token = {
  symbol: 'JUP',
  name: 'Jupiter',
  mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  decimals: 6,
}
const BONK: Token = {
  symbol: 'BONK',
  name: 'Bonk',
  mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  decimals: 5,
}
const PYUSD = '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo'

/** The saved balances fixture's wallet: about 6.22 SOL, USDC and JUP, and PYUSD on Token-2022. */
const holdings: Holdings = {
  lamports: 6_218_403_112n,
  tokens: [
    { address: 'a1', mint: USDC.mint, amount: 412_385_220n, decimals: 6, program: 'token' },
    { address: 'a2', mint: JUP.mint, amount: 1_250_500_000n, decimals: 6, program: 'token' },
    { address: 'a3', mint: PYUSD, amount: 25_000_000n, decimals: 6, program: 'token-2022' },
  ],
}

describe('wallet balances', () => {
  it('reads SOL in lamports and a token as the sum of its accounts', () => {
    expect(balanceOf(holdings, SOL)).toBe(6_218_403_112n)
    expect(balanceOf(holdings, USDC)).toBe(412_385_220n)
    const twoAccounts: Holdings = {
      lamports: 0n,
      tokens: [
        { address: 'x', mint: JUP.mint, amount: 5n, decimals: 6, program: 'token' },
        { address: 'y', mint: JUP.mint, amount: 7n, decimals: 6, program: 'token' },
      ],
    }
    expect(balanceOf(twoAccounts, JUP)).toBe(12n)
    expect(balanceOf(holdings, BONK)).toBe(0n)
  })

  it('says when the Pay amount is more than the balance', () => {
    expect(overBalance(holdings, USDC, 412_385_220n)).toBe(false)
    expect(overBalance(holdings, USDC, 412_385_221n)).toBe(true)
    expect(overBalance(holdings, SOL, 7_000_000_000n)).toBe(true)
    expect(overBalance(holdings, SOL, null)).toBe(false)
  })
})

describe('Max and Half', () => {
  const priorityFee = 614_000n

  it('Max of SOL leaves the Network fee, the Priority fee and the Rent of the wrapped SOL account', () => {
    // 6.218403112 SOL less 0.000005 network, 0.000614 priority and 0.00203928 rent.
    expect(maxPay({ holdings, pay: SOL, receive: USDC, priorityFee })).toBe(6_215_744_832n)
  })

  it('Max of SOL also leaves the Rent for a Receive token account the wallet lacks', () => {
    // As above, less a second 0.00203928 SOL for the new BONK account.
    expect(maxPay({ holdings, pay: SOL, receive: BONK, priorityFee })).toBe(6_213_705_552n)
  })

  it('Max of SOL leaves the larger Rent of a Token-2022 Receive account, with room for extensions', () => {
    const fee: Token = {
      ...BONK,
      symbol: 'T22',
      mint: 'T22mintZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB2',
      token2022: true,
    }
    // As for BONK, but a 512-byte Token-2022 account: (128 + 512) × 6,960 = 0.0044544 SOL.
    expect(maxPay({ holdings, pay: SOL, receive: fee, priorityFee })).toBe(
      6_215_744_832n - 4_454_400n,
    )
  })

  it('Max of a token is the whole balance; its fees are paid in SOL', () => {
    expect(maxPay({ holdings, pay: USDC, receive: SOL, priorityFee })).toBe(412_385_220n)
  })

  it('Max is never below zero', () => {
    const dust: Holdings = { lamports: 1_000_000n, tokens: [] }
    expect(maxPay({ holdings: dust, pay: SOL, receive: USDC, priorityFee })).toBe(0n)
  })

  it('Half is half the balance, but never more than Max', () => {
    expect(halfPay({ holdings, pay: USDC, receive: SOL, priorityFee })).toBe(206_192_610n)
    expect(halfPay({ holdings, pay: SOL, receive: USDC, priorityFee })).toBe(3_109_201_556n)
    const low: Holdings = { lamports: 4_000_000n, tokens: holdings.tokens }
    // Max is 0.004 less 0.002658280 SOL = 1,341,720 lamports; half the balance would be 2,000,000.
    expect(halfPay({ holdings: low, pay: SOL, receive: USDC, priorityFee })).toBe(1_341_720n)
  })
})

describe('what the wallet is worth', () => {
  it('adds SOL and tokens at their prices, dollars at one, and counts what has no price', () => {
    const worth = walletWorth(holdings, { [SOL.mint]: 140, [JUP.mint]: 0.8 })
    // 6.218403112 × 140 + 412.38522 + 1250.5 × 0.8 = 870.57643568 + 412.38522 + 1000.4
    expect(worth.usd).toBeCloseTo(2283.36165568, 6)
    expect(worth.unpriced).toBe(1)
  })

  it('has no total while SOL has no price yet', () => {
    expect(walletWorth(holdings, {}).usd).toBeNull()
  })

  it('asks prices for SOL and the held Listed tokens that are not dollars', () => {
    const more: Holdings = {
      ...holdings,
      tokens: [
        ...holdings.tokens,
        { address: 'b', mint: BONK.mint, amount: 0n, decimals: 5, program: 'token' },
        { address: 'c', mint: USDT.mint, amount: 9n, decimals: 6, program: 'token' },
      ],
    }
    expect(heldPriceMints(more, [SOL, USDC, USDT, JUP, BONK])).toEqual([SOL.mint, JUP.mint])
  })
})
