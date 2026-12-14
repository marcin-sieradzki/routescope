# Jupiter's `/build` for every Quote, never `/order`

Every Quote, Single-DEX alternative and Built transaction comes from Jupiter Swap API v2's `GET /build` (the Metis router), which returns the Route's Steps and the raw instructions, address lookup tables and blockhash; Routescope assembles the v0 transaction itself with `@solana/web3.js` 1.x. `/build` is the only endpoint that accepts `dexes=` (so Single-DEX alternatives exist), and checked live on 2026-12-14 it returns real Splits and Hops (5,000 SOL to USDC: BisonFi 52%, Scorch 24%, Whirlpool then Raydium CLMM 24%).

`/order` was rejected: it lets RFQ market makers compete, and for 250 SOL it answered with one JupiterZ step, so there was no Route to draw; it ignores `dexes`; and Jupiter assembles and lands the transaction, which hides the part this app exists to show. What that costs, and the README says so: RFQ prices that are sometimes slightly better, gasless swaps, and Jupiter's transaction landing. `/build` charges no Jupiter fee, and Routescope adds none.

`/build` requires a `taker`. Without a wallet, Quotes use a fixed placeholder Quote taker; the Route and amounts do not depend on it, but setup instructions (creating the Receive token's account) do, so the Review always builds for the real wallet.
