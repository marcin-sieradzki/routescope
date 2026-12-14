import { describe, expect, it } from 'vitest'
import { createDemoWallet } from './demo-wallet.ts'

const PLACEHOLDER = '2UviS61zvbaMAAGRbU23HrDiGwS64Hj59D95KaPn7GR1'
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'

describe('the Demo wallet, as a Wallet port', () => {
  it('is connected from the start at the address it is given, the only wallet listed', () => {
    const demo = createDemoWallet({ address: PLACEHOLDER })
    expect(demo.wallets().map((w) => w.name)).toEqual(['Demo wallet'])
    expect(demo.wallets()[0]!.icon).toMatch(/^data:image\/svg\+xml/)
    expect(demo.account()).toEqual({ wallet: 'Demo wallet', address: PLACEHOLDER })
  })

  it('holds about 6,000 SOL, 50,000 USDC and some JUP and BONK, read from memory', async () => {
    const demo = createDemoWallet({ address: PLACEHOLDER })
    const answer = await demo.balances(PLACEHOLDER)
    expect(answer.kind).toBe('ok')
    if (answer.kind !== 'ok') return
    expect(answer.value.lamports).toBe(6_000_000_000_000n)
    const byMint = Object.fromEntries(answer.value.tokens.map((t) => [t.mint, t]))
    expect(byMint[USDC]).toMatchObject({ amount: 50_000_000_000n, decimals: 6, program: 'token' })
    expect(byMint[JUP]).toMatchObject({ amount: 2_500_000_000n, decimals: 6 })
    expect(byMint[BONK]).toMatchObject({ amount: 12_000_000_00000n, decimals: 5 })
    // Each token account has its own address.
    expect(new Set(answer.value.tokens.map((t) => t.address)).size).toBe(3)
  })

  it('keeps new balances in memory, for the Demo chain to write after a demo Swap', async () => {
    const demo = createDemoWallet({ address: PLACEHOLDER })
    const before = await demo.balances(PLACEHOLDER)
    if (before.kind !== 'ok') throw new Error('no demo balances')
    demo.setHoldings({ ...before.value, lamports: 1_000_000_000_000n })
    const after = await demo.balances(PLACEHOLDER)
    expect(after.kind === 'ok' && after.value.lamports).toBe(1_000_000_000_000n)
    // A fresh Demo wallet starts over.
    const fresh = await createDemoWallet({ address: PLACEHOLDER }).balances(PLACEHOLDER)
    expect(fresh.kind === 'ok' && fresh.value.lamports).toBe(6_000_000_000_000n)
  })

  it('disconnects and connects again, telling its listeners', async () => {
    const demo = createDemoWallet({ address: PLACEHOLDER })
    let told = 0
    demo.subscribe(() => (told += 1))
    await demo.disconnect()
    expect(demo.account()).toBeNull()
    expect(await demo.connect('Phantom')).toEqual({ kind: 'not-found' })
    expect(await demo.connect('Demo wallet')).toEqual({
      kind: 'connected',
      account: { wallet: 'Demo wallet', address: PLACEHOLDER },
    })
    expect(demo.account()?.address).toBe(PLACEHOLDER)
    expect(told).toBe(2)
  })

  it('answers a send with a pretend base58 signature and sends nothing', async () => {
    const demo = createDemoWallet({ address: PLACEHOLDER, random: (bytes) => bytes.fill(7) })
    const answer = await demo.signAndSend(new Uint8Array([1, 2, 3]), PLACEHOLDER)
    expect(answer.kind).toBe('sent')
    if (answer.kind !== 'sent') return
    expect(answer.signature).toMatch(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/)
    await demo.disconnect()
    expect((await demo.signAndSend(new Uint8Array([1]), PLACEHOLDER)).kind).toBe('failed')
  })
})
