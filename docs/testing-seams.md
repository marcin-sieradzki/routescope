# Testing seams

Tests cut in at these seams only. Each is fed from Captures in `fixtures/` or from fakes passed in, so no test calls Jupiter, Helius, Base or a real wallet.

1. **Jupiter adapter**: saved `/build`, Price v3 and Tokens v2 responses in; Quotes (with their raw route plan), prices and tokens out. Catches parsing into bigint base units (ADR 0006), the 429 and no-route cases, and that every call goes through the budget.
2. **Jupiter budget**: a fake clock, fake responses with and without rate-limit headers, and calls with priorities and AbortSignals in; the calls actually made and when out (ADR 0007). Catches spacing, priority order, dropping on input change and waiting for the reset after a 429.
3. **Swap model**: pure. Route plans in, Route graphs with Shares of the whole Swap out (single Pool, Split, Split with a Hop); Quotes and Single-DEX alternatives in, Savings out; Minimum received, Price impact and fee totals; account states before and after in, Balance changes and Authority changes out (ADR 0010).
4. **Route layout**: a Route graph and a width in, geometry out (ADR 0012). Catches Share-proportional bands with a minimum, spanning Steps, label collisions and the narrow layout.
5. **Quote loop**: a fake Jupiter adapter and a fake clock in; Quote states out. Catches debounce, the 20 s and 60 s refreshes, the 30 s cache keyed by Quote taker, aborting on input change, Stale quotes and pausing while hidden.
6. **Swap flow**: a fake Wallet port and a fake RPC (or the Demo chain) in; the Swap's states out. Catches building for the real wallet, Simulation success and failure, rebuild while the Review is open and its limits, rejection in the wallet, Confirmation, Expired and Recent swaps.
7. **RPC proxy handler**: a Request and a fake upstream `fetch` in, a Response out (ADR 0011). Catches the method allowlist, parameter caps, batch and body limits, the Origin check and the per-IP counter.
8. **Demo chain**: a Quote, the Demo wallet's balances and a Demo outcome in; the Simulation, Balance changes and Confirmation out (ADR 0009).
9. **Wallet port**: a fake Wallet Standard wallet in (registers, connects, changes account, rejects); the port's wallets, account and results out (ADR 0008).
10. **Base reader**: a fake EIP-1193 provider and a fake Base RPC in; the address and ETH and USDC balances out (ADR 0016).
11. **Capture page** (`capture/`): a fake Jupiter and a fake proxy answering from `fixtures/`, and a fake clock, in; the Captures the page would save out. Catches asking each Capture exactly as its fixture was asked, the budget's pacing, unexpected answers held back, and `/capture/save` refusing the Helius key.

React components and the SVG drawing are checked by Playwright journeys on Marcin's computer, with Jupiter and the proxy answered from Captures, not by unit tests.
