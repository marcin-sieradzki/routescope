// The chain side of the Review on mainnet (ADR 0010): the Built transaction assembled with
// web3.js, loaded on first use (ADR 0014), and the reads and Simulation through the RPC proxy.
// The Demo chain (ADR 0009) is the other implementation of the same port.
import type { Quote } from '../jupiter/jupiter.ts'
import type {
  AccountState,
  PrioritizationFee,
  Rpc,
  RpcAnswer,
  RpcCall,
  SignatureStatus,
  Simulation,
} from '../rpc/rpc.ts'
import type { BuiltTransaction } from './build.ts'

export type { BuiltTransaction } from './build.ts'

export interface Chain {
  /** The Built transaction, exactly as `quote`'s instructions say. */
  build(quote: Quote): Promise<BuiltTransaction>
  accounts(addresses: string[], call?: RpcCall): Promise<RpcAnswer<(AccountState | null)[]>>
  simulate(
    built: BuiltTransaction,
    addresses: string[],
    call?: RpcCall,
  ): Promise<RpcAnswer<Simulation>>
  blockHeight(call?: RpcCall): Promise<RpcAnswer<number>>
  /** Where sent Swaps stand, from history too (ADR 0003): Confirmation, a failure or nothing yet. */
  signatureStatuses(
    signatures: string[],
    call?: RpcCall,
  ): Promise<RpcAnswer<(SignatureStatus | null)[]>>
  priorityFees(accounts: string[], call?: RpcCall): Promise<RpcAnswer<PrioritizationFee[]>>
}

export function createSolanaChain({
  rpc,
  load = () => import('./build.ts'),
}: {
  rpc: Rpc
  load?: () => Promise<typeof import('./build.ts')>
}): Chain {
  return {
    async build(quote) {
      const { buildTransaction } = await load()
      return buildTransaction(quote)
    },
    accounts: (addresses, call) => rpc.accounts(addresses, call),
    simulate: (built, addresses, call) => rpc.simulate(built.base64, addresses, call),
    blockHeight: (call) => rpc.blockHeight(call),
    signatureStatuses: (signatures, call) => rpc.signatureStatuses(signatures, call),
    priorityFees: (accounts, call) => rpc.recentPrioritizationFees(accounts, call),
  }
}
