// Assembles the Built transaction (ADR 0010): a v0 message from `/build`'s instructions and the
// lookup tables' contents it sends, so no RPC lookup is needed. Loaded on demand with web3.js
// 1.x (ADR 0014); nothing in the first load imports this module.
import './buffer.ts'
import { Buffer } from 'buffer'
import {
  AddressLookupTableAccount,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import type { Instruction, Quote } from '../jupiter/jupiter.ts'

export interface BuiltTransaction {
  /** The Quote it was built from, with the instructions as built. */
  quote: Quote
  /** The unsigned transaction, serialized, for the wallet to sign and send. */
  bytes: Uint8Array
  /** The same, in base64, for `simulateTransaction`. */
  base64: string
  /** Every account the message may write, static keys first, then from lookup tables. */
  writable: string[]
}

function instruction({ programId, accounts, data }: Instruction): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(programId),
    keys: accounts.map((a) => ({
      pubkey: new PublicKey(a.pubkey),
      isSigner: a.isSigner,
      isWritable: a.isWritable,
    })),
    data: Buffer.from(data, 'base64'),
  })
}

/** A blockhash is 32 bytes in base58, like an address. */
function blockhashText(value: Quote['blockhash']['value']): string {
  return typeof value === 'string' ? value : new PublicKey(Uint8Array.from(value)).toBase58()
}

export function buildTransaction(quote: Quote): BuiltTransaction {
  const ix = quote.instructions
  const instructions = [
    ...ix.computeBudgetInstructions,
    ...ix.setupInstructions,
    ix.swapInstruction,
    ...(ix.cleanupInstruction ? [ix.cleanupInstruction] : []),
    ...ix.otherInstructions,
    ...(ix.tipInstruction ? [ix.tipInstruction] : []),
  ].map(instruction)
  const tables = Object.entries(quote.addressesByLookupTableAddress).map(
    ([key, addresses]) =>
      new AddressLookupTableAccount({
        key: new PublicKey(key),
        state: {
          deactivationSlot: 2n ** 64n - 1n,
          lastExtendedSlot: 0,
          lastExtendedSlotStartIndex: 0,
          authority: undefined,
          addresses: addresses.map((a) => new PublicKey(a)),
        },
      }),
  )
  const message = new TransactionMessage({
    payerKey: new PublicKey(quote.taker),
    recentBlockhash: blockhashText(quote.blockhash.value),
    instructions,
  }).compileToV0Message(tables)
  const transaction = new VersionedTransaction(message)
  const bytes = transaction.serialize()
  const keys = message.getAccountKeys({ addressLookupTableAccounts: tables })
  const writable: string[] = []
  for (let i = 0; i < keys.length; i++)
    if (message.isAccountWritable(i)) writable.push(keys.get(i)!.toBase58())
  return { quote, bytes, base64: Buffer.from(bytes).toString('base64'), writable }
}
