# Jupiter API, as checked

Checked on 2026-12-14 from a page on another origin in Marcin's Chrome (Jupiter is blocked from cloud sessions). Recheck before relying on a number here.

- **Base**: `https://api.jup.ag`. Swap API v2 at `/swap/v2`, Price v3 at `/price/v3?ids=<mints>`, Tokens v2 at `/tokens/v2/search?query=<text or mint>`.
- **Keyless works** from a browser: CORS allowed, no `x-api-key`. Jupiter's docs give keyless 0.5 requests per second; a free key 1 per second.
- **One bucket**: `/build`, Price v3 and Tokens v2 all lowered the same `x-ratelimit-remaining`; page code can read `x-ratelimit-remaining` and `x-ratelimit-reset` (Unix seconds).
- **`GET /swap/v2/build`** (Metis router only): requires `inputMint`, `outputMint`, `amount` (base units) and `taker` (400 without it; any valid base58 address works for quoting). Accepts `dexes=` (one DEX by its label, for example `Whirlpool`, `Raydium CLMM`) and `slippageBps`. Returns `inAmount`, `outAmount`, `otherAmountThreshold`, `slippageBps`, `priceImpactPct`, `routePlan`, `computeBudgetInstructions`, `setupInstructions`, `swapInstruction`, `cleanupInstruction`, `otherInstructions`, `tipInstruction`, `addressesByLookupTableAddress` (the tables' contents, so no RPC lookup), `blockhashWithMetadata` (blockhash bytes and `lastValidBlockHeight`) and `transactionVersion`. No USD values.
- **`routePlan`** steps carry `swapInfo` (`ammKey`, `label`, `inputMint`, `outputMint`, `inAmount`, `outAmount`) and `bps`, the share of that step's own input token. 5,000 SOL to USDC gave `BisonFi 5222 | Scorch 2427 | Raydium CLMM 10000 | Whirlpool 2351`: three Steps from SOL and one Hop that takes all of Whirlpool's output on to USDC.
- **Single-DEX comparison** at 5,000 SOL: best 289,928 USDC; Whirlpool only 289,338 (0.2% less); Raydium CLMM only 275,972 (4.8% less). 1 SOL went through one Pool (BisonFi).
- **`GET /swap/v2/order`** (not used, ADR 0002): competes four routers; 250 SOL to USDC answered with router `jupiterz` and one step "JupiterZ", nothing to draw. Does not accept `dexes`.
- **Token icons** are on `static.datapi.jup.ag`.
