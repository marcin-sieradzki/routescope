# Routescope

A Solana swap app that shows how a Swap is routed. Pick two tokens and an amount. Routescope shows Jupiter's live Quote, draws the Route as an animated diagram of Splits and Hops across Pools, compares it with Single-DEX alternatives, and says in plain words what splitting saves. Connect Phantom and the Review builds the transaction for your wallet, Simulates it on mainnet and lists every Balance change. Only then does Phantom sign and send it. Without a wallet, "Try the demo wallet" runs every feature and sends nothing.

- Live app: https://routescope.marcinsieradzki.com
- Demo, opening on 5,000 SOL to USDC with a Split drawn: https://routescope.marcinsieradzki.com/?demo

Both go live when the build PR merges to main. Built for Marcin Sieradzki's portfolio. It is unaudited, so use it at your own risk. Routescope takes no fees.

## What it showed live

Checked on the Vercel preview on 2026-12-14 in Marcin's Chrome:

- 5,000 SOL to USDC split across 3 Pools: BisonFi 52.7%, Whirlpool 24.7% and GoonFi V2 the rest. That was 411.16 USDC more than BisonFi alone, at 0.11% Price impact.
- The RPC proxy answered `getBlockHeight` through Helius and refused `sendTransaction` with a 400.

Not done yet:

- **Marcin's first real swap.** He skipped the funded wallet for now. So nothing here says yet whether Phantom changes the Priority fee or warns about the new domain on a first 0.01 SOL swap ([ADR 0015](docs/adr/0015-priority-fee-replaces-builds.md)). It goes here once he has sent it from a throwaway wallet.
- **Real Captures.** All 29 fixtures in `fixtures/` are still hand-made stand-ins, counted with `grep -rl '"capturedAt": "hand-made"' fixtures | wc -l` on 2026-12-14. [Captures](#captures) says how to record them.

## How it works

Four layers, each importing only the one below ([ADR 0005](docs/adr/0005-four-layers.md)). The entry point, [src/wire.ts](src/wire.ts), plugs real or Demo adapters into the Flow. Each box links to its module.

```mermaid
flowchart TB
  subgraph view["View: React, ui-sdk, hand-written SVG"]
    App["App"]
    Card["Swap card"]
    RoutePanel["Route diagram"]
    Sheet["Review sheet"]
  end
  subgraph flow["Flow: plain TypeScript stores"]
    Loop["Quote loop"]
    ReviewFlow["Swap flow (Review)"]
    WalletFlow["Wallet"]
    BaseFlow["Base panel"]
  end
  subgraph model["Swap model: pure"]
    Route["Route graph and Shares"]
    Layout["Route layout"]
    Alts["Savings"]
    Changes["Balance and Authority changes"]
  end
  subgraph adapters["Adapters"]
    Jup["Jupiter /build, Price v3, Tokens v2"]
    Budget["Jupiter budget"]
    Build["Built transaction (web3.js, lazy)"]
    Rpc["RPC adapter"]
    WS["Wallet port (Wallet Standard)"]
    Demo["Demo wallet and Demo chain"]
    BaseR["Base reader (ethers, lazy)"]
  end
  Proxy["RPC proxy, Vercel Function"]
  Wire["Entry point: wire"]

  view --> flow --> model --> adapters
  Wire --> view
  Wire --> flow
  Wire --> adapters
  Jup --> Budget
  Rpc --> Proxy

  click App "src/view/App.tsx"
  click Card "src/view/SwapCard.tsx"
  click RoutePanel "src/view/RoutePanel.tsx"
  click Sheet "src/view/ReviewSheet.tsx"
  click Loop "src/flow/quote-loop.ts"
  click ReviewFlow "src/flow/review.ts"
  click WalletFlow "src/flow/wallet.ts"
  click BaseFlow "src/flow/base.ts"
  click Route "src/model/route.ts"
  click Layout "src/model/route-layout.ts"
  click Alts "src/model/alternatives.ts"
  click Changes "src/model/review.ts"
  click Jup "src/adapters/jupiter/jupiter.ts"
  click Budget "src/adapters/jupiter/budget.ts"
  click Build "src/adapters/solana/build.ts"
  click Rpc "src/adapters/rpc/rpc.ts"
  click WS "src/adapters/wallet/wallet-standard.ts"
  click Demo "src/adapters/demo/demo-chain.ts"
  click BaseR "src/adapters/base/base-reader.ts"
  click Proxy "api/rpc.ts"
  click Wire "src/wire.ts"
```

1. **Adapters** turn each outside API into plain values. Jupiter is called from the browser. Solana RPC goes through the proxy. The wallet goes through Wallet Standard. Base balances are read with ethers. The Demo wallet and Demo chain stand in for the wallet and RPC under `?demo` ([ADR 0009](docs/adr/0009-demo-wallet-and-demo-chain.md)).
2. **The Swap model** does no I/O. It handles amounts as bigint base units ([ADR 0006](docs/adr/0006-amounts-are-bigint-base-units.md)). It turns a route plan into a Route graph with each Step's Share of the whole Swap, and works out Savings, Minimum received and Price impact. It gets Balance changes and Authority changes by decoding SPL token accounts by hand. It also lays out the diagram ([ADR 0012](docs/adr/0012-route-diagram-is-hand-written-svg.md)).
3. **Flow** is made of Zustand vanilla stores that run without React. The Quote loop handles debounce, refresh, cache and Stale quotes. The Swap flow runs from the Review to Confirmation.
4. **The View** reads the stores and calls their actions. It never calls an adapter.

Stack: Vite, React 19 with the React Compiler, TypeScript, Tailwind with ui-sdk, static on Vercel, plus one Vercel Function ([ADR 0001](docs/adr/0001-static-vite-app-with-one-rpc-proxy.md)). Terms are defined in [GLOSSARY.md](GLOSSARY.md), decisions are in [docs/adr](docs/adr), and Jupiter's API as checked is in [docs/jupiter-api.md](docs/jupiter-api.md).

### The Jupiter budget

Jupiter is called without a key, from each visitor's browser, so visitors never share a limit. A key in the browser would be public, and a key behind the proxy would make every visitor share its 1 request per second. Keyless calls get about 0.5 per second per IP ([ADR 0007](docs/adr/0007-one-jupiter-budget-keyless-from-the-browser.md), checked 2026-12-14). Every call goes through one scheduler, [budget.ts](src/adapters/jupiter/budget.ts):

- It spaces calls one per 2.2 s.
- It reads `x-ratelimit-*`, and after a 429 it waits for the reset.
- It serves calls in priority order: Review build, best Quote, token search, Single-DEX alternatives, then prices. Lower priorities are dropped when the input changes.

The [Quote loop](src/flow/quote-loop.ts) asks 400 ms after typing stops and refreshes the best Quote every 20 s. It refreshes alternatives and prices every 60 s, caches Quotes for 30 s and pauses while the tab is hidden. All of these are constants in the two linked files. When Jupiter refuses, the app shows "Quotes paused, retrying in Ns", keeps the last Quote and marks it stale.

### The RPC proxy

`POST /api/rpc` ([api/rpc.ts](api/rpc.ts)) passes JSON-RPC to Helius with `HELIUS_API_KEY`. The key lives only in Vercel's environment and never reaches the browser ([ADR 0011](docs/adr/0011-the-rpc-proxy.md)). The limits below are the constants at the top of `api/rpc.ts`.

- **Methods forwarded:** only the reads and the Simulation the app needs: `getBalance`, `getTokenAccountsByOwner` (Token and Token-2022), `getMultipleAccounts` (at most 100 keys), `simulateTransaction`, `getSignatureStatuses` (at most 10), `getBlockHeight` and `getRecentPrioritizationFees`. There is no `sendTransaction`, because the wallet sends the Swap ([ADR 0003](docs/adr/0003-phantom-sends-the-swap.md)).
- **Size:** bodies up to 16 KB, batches up to 5 calls.
- **Origins:** the production domain, this project's Vercel URLs and localhost.
- **Rate:** 120 calls per 60 s per IP in each warm instance (a batch counts each of its calls), backed by a Vercel WAF rule of 120 requests.
- **Errors:** upstream text is passed on with the key scrubbed out. When the proxy fails, wallet features say "RPC unavailable" and Quotes keep working.

Set up in Vercel (Marcin):

1. In Project settings, Environment Variables, add `HELIUS_API_KEY` for Production and Preview. Leave "Automatically expose System Environment Variables" on: the proxy reads `VERCEL_URL` and `VERCEL_BRANCH_URL` to accept previews.
2. In Firewall, Rate limiting, add the one rule Hobby allows. Name it `rpc-proxy`. Set it to match when Request Path equals `/api/rpc`, with a Fixed Window of 60 s, 120 requests, keyed by IP, and the action Rate Limit (which answers 429). Publish.

## What `/build` gives up

Routescope uses only Jupiter's Metis router, through `/build` ([ADR 0002](docs/adr/0002-jupiter-build-only.md)). It is the one router that shows its Route and can be limited to a single DEX (`dexes=<label>`), which the Route diagram and the Single-DEX alternatives need. Routescope assembles the transaction itself with `@solana/web3.js` 1.x and puts the Settings Priority fee in place of Jupiter's ([ADR 0015](docs/adr/0015-priority-fee-replaces-builds.md)). This means it does not get:

- RFQ market-maker prices, which are sometimes slightly better.
- Gasless swaps.
- Jupiter's own transaction landing (`/order` and `/execute`).

## The Review's honesty rules

From [ADR 0010](docs/adr/0010-review-simulates-what-we-built.md), in [src/flow/review.ts](src/flow/review.ts) and [src/model/review.ts](src/model/review.ts):

- **It Simulates the exact Built transaction.** It reads the before-state of every writable account with one `getMultipleAccounts`, then runs `simulateTransaction` (`sigVerify: false`) for the after-state. Balance changes are worked out from those two states, not taken from the Quote.
- **The SOL line adds up.** It is split into Network fee, Priority fee and Rent.
- **"Nothing else leaves your wallet" has to be true to be shown.** It appears only when every Balance change other than the Pay token and fees is zero or more, and no account changes owner, delegate or close authority. An Authority change is shown as a warning.
- **A failed Simulation blocks signing.** Common reasons are given in plain words. Any other reason shows the program log behind a disclosure.
- **It never signs an old price.** While the Review is open, a Quote older than 20 s, or a blockhash within 30 blocks of expiry, is rebuilt and Simulated again. If Minimum received fell, you have to press again. Rebuilding stops after 2 minutes or when the tab is hidden, and never happens after Sign.
- **Unverified tokens get a warning.** Token-2022 tokens with a transfer fee can be quoted but not reviewed.
- **The demo says what it is.** Its checks say they are derived from the Quote. It shows "Demo: no transaction on-chain" instead of a Solscan link, and it never touches an installed wallet or the proxy.

## Wallets, signing and sending

Wallets are found through Wallet Standard (`@wallet-standard/app`), without a wallet-adapter context ([ADR 0008](docs/adr/0008-wallet-standard-directly.md)). Every wallet with `solana:signAndSendTransaction` is listed, with Phantom first.

- **Reconnecting:** The last wallet's name is kept in localStorage (`routescope:wallet`) and reconnected silently on the next visit.
- **Switching account:** Balances are read again and the Quote is asked again for the new account.
- **Phones:** On a phone with no wallet, the app offers "Open in Phantom".
- **Signing:** "Sign in wallet" hands the Built transaction to the wallet, which signs and sends it. Nothing is rebuilt after that.
- **Confirming:** Routescope polls `getSignatureStatuses` every 2 s until it can show "Swap confirmed in slot N" with a Solscan link. If `getBlockHeight` passes the transaction's `lastValidBlockHeight` first, the Swap is Expired.
- **Recent swaps:** The last 10 are kept per wallet in localStorage (`routescope:recent-swaps:<address>`). Swaps still sending when you left are checked again when you come back.

A read-only Base panel shows the same Phantom account's ETH and USDC on Base, through ethers ([ADR 0016](docs/adr/0016-base-panel-is-read-only.md)).

## Bundle sizes

Measured with `npm run build && npm run budget` on 2026-12-14. Sizes are gzipped, and 1 KB is 1,024 bytes. The target is from [ADR 0014](docs/adr/0014-solana-and-ethers-load-lazily.md).

| Chunk                         | Loads when                                           | Size                          |
| ----------------------------- | ---------------------------------------------------- | ----------------------------- |
| First load (JS)               | the page opens                                       | 130.8 KB of the 150 KB target |
| First load (CSS, not counted) | the page opens                                       | 19.2 KB                       |
| web3.js                       | a wallet connects, the demo starts or a Review opens | 66.1 KB                       |
| ethers                        | the Base panel reads balances                        | 90.0 KB                       |
| Recorded quotes               | Jupiter first fails in demo                          | 13.5 KB                       |
| Dialogs                       | each one opens for the first time                    | 97.2 KB                       |
| All lazy chunks               |                                                      | 266.7 KB                      |

## Run, test, record

```sh
npm install
npm run dev      # the app, with the RPC proxy mounted by Vite middleware
npm run check    # types, lint, format, contrast, unit tests
npm run build && npm run budget
npm run a11y     # axe in both themes at 1280 and 390 px (needs Playwright's Chromium)
```

For wallet features in `npm run dev`, put `HELIUS_API_KEY=...` in `.env.local`, which is gitignored. Without it the proxy answers "RPC unavailable" and Quotes still work.

On 2026-12-14 `npm run check` ran 367 tests in 42 files. They cut in at the seams in [docs/testing-seams.md](docs/testing-seams.md) and replay Captures from `fixtures/`. No test calls Jupiter, Helius, Base or a real wallet. Playwright journeys run on Marcin's computer.

### Captures

Tests and the demo's Recorded quotes replay saved answers from `fixtures/`. `npm run capture` records the real ones. It starts the dev server with the proxy and opens a capture page ([capture/](capture)). The page asks Jupiter and the proxy exactly as the app does, and writes each answer over the fixture of the same name with `capturedAt` set.

1. Put `HELIUS_API_KEY=...` in `.env.local`.
2. Run `npm run capture` and use the page in Chrome. Jupiter and Helius are blocked from cloud sessions.
3. Type a wallet address for the Simulations, or leave it empty to skip them. Any wallet holding a little over 1 SOL works, because nothing is signed or sent. The address and its balances end up in this public repo, so use a throwaway wallet. Optionally, paste up to 10 signatures for `getSignatureStatuses`.
4. Press "Record the Captures". It is paced through the app's budget, so a full run takes a few minutes.
5. Press "Record a 429" last. It bursts the 1 SOL Quote past the budget until Jupiter refuses.
6. Run `npm run check`, fix the tests that asserted hand-made numbers, and review the diff in `fixtures/` before committing.

The page records:

- the 1, 250 and 5,000 SOL Quotes
- their Single-DEX alternatives
- no route, and a 429
- Price v3 and token search
- block height and priority fees
- the wallet's balances and accounts
- signature statuses
- the Review of 1 SOL to USDC, plus the failing Simulations (Minimum received not met, not enough SOL)

The page shows an unexpected answer and doesn't save it. `/capture/save` refuses any file that holds the Helius key. Three things stay hand-made: `review/simulate-authority-changes.json` (a made-up drainer transaction), `review/get-multiple-accounts-token-2022-mints.json` (a made-up transfer-fee mint) and `base/`.
