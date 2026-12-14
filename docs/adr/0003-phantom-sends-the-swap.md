# The wallet sends the Swap; the proxy never sends transactions

The signed Swap is sent by the wallet through Wallet Standard's `solana:signAndSendTransaction`, the path Phantom recommends: Phantom runs its own checks and lands it through its own RPC. Routescope then polls `getSignatureStatuses` every 2 s through the proxy until Confirmation, and calls it Expired once `getBlockHeight` passes the Built transaction's `lastValidBlockHeight`. Signing with `signTransaction` and sending through Helius was rejected: it puts `sendTransaction` on a public proxy and adds retry logic for no gain the reviewer would see.

Consequences: the wallet may add instructions (Phantom can add its own guard or fees) before it signs, so the Review promises to show what the Built transaction does, never "exactly what you sign". Confirmation is polled, never through websockets (the proxy is plain HTTP), so web3.js's `confirmTransaction` is not used.
