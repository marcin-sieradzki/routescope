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

## Wallets

Wallets are found through Wallet Standard (`@wallet-standard/app`), not a wallet-adapter React context ([ADR 0008](docs/adr/0008-wallet-standard-directly.md)). Every wallet with `solana:signAndSendTransaction` is listed, Phantom first. The last connected wallet's name is kept in localStorage (`routescope:wallet`) and reconnected with `standard:connect` `{ silent: true }` on the next visit; switching account in the wallet re-reads balances and re-quotes for the new Quote taker. Balances are SOL plus the token accounts of both token programs, read through the proxy; the USD total prices SOL and held Listed tokens through Jupiter's Price v3 at the lowest priority. On a phone with no wallet, the connect dialog offers "Open in Phantom", Phantom's browse deep link.

## Signing and sending

"Sign in wallet" hands the Built transaction to the wallet's `solana:signAndSendTransaction`; the wallet signs and sends it, never the proxy ([ADR 0003](docs/adr/0003-phantom-sends-the-swap.md)). Nothing is rebuilt once Sign is pressed. Routescope then polls `getSignatureStatuses` every 2 s until the Swap is seen in a confirmed block ("Swap confirmed in slot N", with a Solscan link), and calls it Expired once `getBlockHeight` has passed its `lastValidBlockHeight` and it is still unseen. Balances are read again once it lands.

Recent swaps are kept in localStorage per wallet (`routescope:recent-swaps:<address>`): the last 10, in a versioned shape, with signature, pair, amounts, status, time and `lastValidBlockHeight`. An entry that is corrupted or from an older shape is discarded. Swaps still sending when the page was left are re-checked in one `getSignatureStatuses` call with `searchTransactionHistory` when the wallet connects again.

First real swap: not done yet. Whether Phantom changed the Priority fee or warned about the domain on the first 0.01 SOL swap gets noted here once Marcin has sent it from a throwaway wallet.

## The RPC proxy

`POST /api/rpc` ([api/rpc.ts](api/rpc.ts)) passes JSON-RPC to Helius with `HELIUS_API_KEY`, which lives only in Vercel's environment and never reaches the browser ([ADR 0011](docs/adr/0011-the-rpc-proxy.md)). It forwards only `getBalance`, `getTokenAccountsByOwner` (Token and Token-2022 programs), `getMultipleAccounts` (at most 100 keys), `simulateTransaction`, `getSignatureStatuses` (at most 10), `getBlockHeight` and `getRecentPrioritizationFees`; bodies up to 16 KB and batches up to 5 calls; from the production domain, this deployment's own Vercel URLs and localhost; and at most 120 requests per 60 s per IP in each warm instance. Upstream text is passed on with the key scrubbed out.

Locally, `npm run dev` mounts the same handler through a Vite middleware. Put `HELIUS_API_KEY=...` in `.env.local` (gitignored) or the shell; without it the proxy answers "RPC unavailable" and Quotes still work.

### Set up in Vercel (Marcin)

1. Project settings, Environment Variables: add `HELIUS_API_KEY` for Production and Preview. Leave "Automatically expose System Environment Variables" on: the proxy reads `VERCEL_URL` and `VERCEL_BRANCH_URL` to accept this project's previews.
2. Firewall, Rate limiting, add the one rule Hobby allows: name `rpc-proxy`; if Request Path equals `/api/rpc`; Fixed Window, 60 s, 120 requests, keyed by IP; action Rate Limit (answers 429). Publish.

## Captures

Tests and the demo's Recorded quotes replay saved answers from `fixtures/` ([testing seams](docs/testing-seams.md)). Until they are recorded, those are hand-made stand-ins marked `"capturedAt": "hand-made"`. `npm run capture` records the real ones: it starts the dev server with the RPC proxy and opens a capture page ([capture/](capture)) that asks Jupiter and the proxy exactly as the app does and writes each answer over the fixture of the same name, with `capturedAt` set to the time it was recorded.

1. Put `HELIUS_API_KEY=...` in `.env.local`.
2. Run `npm run capture`; the page opens in the browser (use Chrome; Jupiter and Helius are blocked from cloud sessions).
3. Type a wallet address for the Simulations, or leave it empty to skip them. Any wallet holding a little over 1 SOL works, because Simulations skip signature checks and nothing is signed or sent. The address, its balances and token accounts end up in this public repo, so prefer a throwaway wallet. Optionally paste up to 10 signatures for `getSignatureStatuses`.
4. Press "Record the Captures". Jupiter is paced through the app's budget (one call per 2.2 s), so a full run takes a few minutes; the two Minimum received not met Simulations quote at a 0 bps Slippage limit and wait 20 s for the price to move, up to 6 tries each.
5. Last, press "Record a 429", which bursts the 1 SOL Quote past the budget until Jupiter refuses.
6. Run `npm run check`, fix tests that asserted hand-made numbers, and review the diff in `fixtures/` before committing.

What it records: the 1, 250 and 5,000 SOL Quotes, the 5,000 SOL Single-DEX alternatives the tests name (BisonFi, Whirlpool, Raydium CLMM, Scorch with no route) and the alternatives the app picks for each preset (new `build-<size>-sol-usdc-<dex>.json` files, which the demo's Recorded quotes pick up), no route, a 429, Price v3, token search, block height, priority fees, the wallet's balances and accounts, signature statuses, and the Review of 1 SOL to USDC (build, before-state, Simulation), Minimum received not met and not enough SOL (`review/simulate-sol-usdc-not-enough-sol.json`, new), plus 1 SOL to JUP Simulations for the RPC adapter's tests.

An answer that is not what the fixture stands for (Scorch finding a route, a failed Simulation where a success is wanted, "RPC unavailable") is shown on the page and not saved. `/capture/save` refuses any file holding the Helius key or an `api-key=` parameter, and writes only `jupiter/`, `rpc/` and `review/` names under `fixtures/`. Not recorded, left hand-made: `review/simulate-authority-changes.json` and `review/get-multiple-accounts-token-2022-mints.json` (a made-up drainer transaction and a made-up transfer-fee mint), and `base/` (the Base panel's).
