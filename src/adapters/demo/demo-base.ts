// The Demo wallet's Base side (ADR 0009, 0016): pretend ETH and USDC at a placeholder address,
// already allowed, answered from memory. No provider, no ethers and no network.
import type { BaseBalances, BaseReader } from '../base/base-reader.ts'

export const DEMO_BASE_ADDRESS = '0xdE30000000000000000000000000000000000d3e'

/** About 1.25 ETH and 2,400 USDC. */
const DEMO_BASE_BALANCES: BaseBalances = {
  eth: 1_250_000_000_000_000_000n,
  usdc: 2_400_000_000n,
}

export function createDemoBase(): BaseReader {
  const allowed = { kind: 'allowed', address: DEMO_BASE_ADDRESS } as const
  return {
    address: async () => allowed,
    ask: async () => allowed,
    balances: async () => ({ kind: 'ok', value: DEMO_BASE_BALANCES }),
  }
}
