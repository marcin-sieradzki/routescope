# Routescope

A Solana swap app that shows how a Swap is routed across pools, what splitting saves, and what the transaction will do before the person signs it.

## The swap

**Swap**:
Exchanging an amount of one token for another on Solana, from one wallet, in one transaction.
_Avoid_: Trade, exchange, order

**Pay token** / **Receive token**:
The token the person gives up and the token they get. The amount typed is always the Pay amount.
_Avoid_: Input/output token, from/to, base/quote

**Quote**:
Jupiter's answer for one Pay token, Receive token, Pay amount and Slippage limit: the Receive amount, the Route and the Minimum received, at one moment.
_Avoid_: Price, offer, estimate

**Stale quote**:
A Quote that is too old, or that the latest refresh failed to replace. It stays on screen, marked, and cannot be reviewed.

**Quote taker**:
The wallet address a Quote is built for. Without a wallet it is a fixed placeholder that never signs.

## Routes

**Route**:
How a Quote moves the Pay amount to the Receive token: a set of Steps that may run side by side (a Split) and one after another (Hops).
_Avoid_: Path, plan, routing

**Step**:
One swap through one Pool inside a Route, from one token to another.
_Avoid_: Leg, swap, routePlan entry

**Pool**:
A single liquidity pool on a DEX that a Step trades against.
_Avoid_: Market, AMM (when the pool is meant)

**DEX**:
The exchange program a Pool belongs to, such as Orca Whirlpool or Raydium CLMM.
_Avoid_: Venue, AMM, label

**Share**:
The part of the Pay amount that flows through a Step, as a percentage of the whole Swap, not of the Step's own input.

**Split**:
A Route whose Pay amount is divided between more than one Step at the same point.

**Hop**:
A Step whose input is an intermediate token produced by an earlier Step.

**Single-DEX alternative**:
The best Quote for the same Swap when routing is limited to one DEX, shown beside the Route for comparison.
_Avoid_: Single-pool alternative, naive route

**Savings**:
How much more of the Receive token the Route gets than the best Single-DEX alternative, in the Receive token and in USD.

## Costs and limits

**Price impact**:
How much the Swap's own size moves the price it gets, as a percentage.

**Slippage limit**:
The largest drop from the quoted Receive amount the person accepts before the Swap fails.
_Avoid_: Slippage tolerance, max slippage

**Minimum received**:
The Receive amount below which the Swap fails, set by the Slippage limit.

**Network fee**:
The base fee Solana charges for the transaction's signature.

**Priority fee**:
An extra fee that gets the transaction into a block sooner when the network is busy.

**Rent**:
SOL locked to create a token account the wallet does not have yet, such as the first account for the Receive token.

## Review and sending

**Review**:
The step between choosing a Quote and signing: the transaction is built for the person's wallet, Simulated, and its Balance changes shown.
_Avoid_: Confirm screen, preview

**Built transaction**:
The transaction Routescope assembles for the Review. The wallet may add to it before signing.

**Simulation**:
Running the Built transaction against current mainnet state without sending it.
_Avoid_: Dry run, preflight

**Balance change**:
How much SOL or of a token one of the wallet's accounts gains or loses in the Simulation.

**Authority change**:
A change the Simulation shows to who owns, may spend or may close one of the wallet's token accounts.

**Confirmation**:
The moment the sent Swap is seen in a confirmed block, with its slot.

**Expired**:
A sent Swap that was never confirmed before its blockhash stopped being valid, so it can no longer land.

**Recent swap**:
A Swap sent from this browser, kept with its status for the wallet that sent it.

## Wallets

**Wallet**:
The browser wallet (such as Phantom) the person connects to see balances and sign. In this app, also the Demo wallet.

**Demo wallet**:
A pretend Wallet with pretend balances that lets anyone try every part of the app; nothing it does is sent.

**Demo outcome**:
The result the person picks for the next Demo Swap: success, Minimum received not met, rejected in the wallet, or Expired.

**Recorded quote**:
A saved Quote from a Capture, shown in demo when Jupiter cannot answer, labelled with the date it was recorded.

**Base panel**:
The read-only view of the connected Phantom account's ETH and USDC on Base.

## Tokens

**Listed token**:
One of the dozen well-known tokens offered first in the token picker.
_Avoid_: Default token, popular token

**Unverified token**:
A token Jupiter does not mark as verified; it can be quoted but the Review warns about it.

## Building

**Capture**:
Saved responses from Jupiter and the Solana RPC, recorded in a real browser, that tests and the demo replay.
_Avoid_: Fixture (in conversation), mock, snapshot
