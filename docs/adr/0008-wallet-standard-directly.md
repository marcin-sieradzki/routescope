# Wallet Standard directly, behind our own Wallet port

Wallets are found and used through Wallet Standard (`@wallet-standard/app`'s `getWallets()`, `standard:connect`, `standard:events` and `solana:signAndSendTransaction`) behind a small Wallet port of our own; the Demo wallet is a second implementation of the same port. `@solana/wallet-adapter-react` was rejected: it is a React context, so it would pull wallet I/O into the View and break the layers (ADR 0005); it is larger; and it hides the standard Phantom's own engineers work with. The cost is ours to carry: silent reconnect (the last wallet's name in localStorage, then `standard:connect` with `silent`), account-change events, and base58 encoding of the returned signature.

Every detected wallet that supports `solana:signAndSendTransaction` is listed, Phantom first; only Phantom is tested. On a phone with no wallet, the connect dialog offers "Open in Phantom" (Phantom's browse deep link) and the Demo wallet.
