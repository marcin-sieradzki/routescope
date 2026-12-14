# Routescope

A Solana swap app that shows how a swap is routed. Pick two tokens and an amount, and Routescope shows Jupiter's live Quote, an animated diagram of how the swap splits across pools and hops, how it compares with using a single DEX, and what splitting saves. Connect Phantom and the Review builds the transaction, simulates it on mainnet, shows every balance change in your wallet, and only then asks Phantom to sign and send it. Without a wallet, "Try the demo wallet" exercises every part of the app and sends nothing.

Built for Marcin Sieradzki's portfolio. Unaudited: use at your own risk. Routescope takes no fees.

## How it is built

- Vite, React 19 and TypeScript, static on Vercel, plus one Vercel Function that proxies Solana RPC so the Helius key stays on the server ([ADR 0001](docs/adr/0001-static-vite-app-with-one-rpc-proxy.md)).
- Quotes and Routes from Jupiter's `/build`, called from the browser; the transaction is assembled here with `@solana/web3.js` 1.x ([ADR 0002](docs/adr/0002-jupiter-build-only.md)).
- Phantom through Wallet Standard; Phantom signs and sends ([ADRs 0003](docs/adr/0003-phantom-sends-the-swap.md), [0008](docs/adr/0008-wallet-standard-directly.md)). A read-only Base panel with ethers.js ([ADR 0016](docs/adr/0016-base-panel-is-read-only.md)).
- Four layers: adapters, a pure Swap model, Flow stores, and the View ([ADR 0005](docs/adr/0005-four-layers.md)).

Words used here: [GLOSSARY.md](GLOSSARY.md). All decisions: [docs/adr](docs/adr). Jupiter's API as checked: [docs/jupiter-api.md](docs/jupiter-api.md).

## What `/build` gives up

Routescope uses Jupiter's Metis router only, because it is the one that shows its Route and can be limited to a single DEX. So it does not get RFQ market-maker prices (sometimes slightly better), gasless swaps or Jupiter's own transaction landing.
