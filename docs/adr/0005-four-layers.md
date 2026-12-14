# Four layers, each importing only the one below

1. **Adapters**: Jupiter (`/build`, Price v3, Tokens v2, and the request budget of ADR 0007), the Solana RPC through the proxy, the Wallet port (Wallet Standard or the Demo wallet, ADR 0008), the Demo chain (ADR 0009) and the Base reader (ADR 0016). Each turns an outside API into plain values.
2. **Swap model**: pure, no I/O. A Jupiter route plan into a Route graph with Shares of the whole Swap; Savings against Single-DEX alternatives; Minimum received, Price impact and fees; Balance changes and Authority changes from account states before and after a Simulation (SPL token accounts decoded by hand, no `@solana/spl-token`); the route diagram's layout (ADR 0012).
3. **Flow**: plain TypeScript stores, testable without React: the quote loop (debounce, refresh, cache, abort, Stale quote) and the Swap state machine (idle, quoting, reviewing, simulating, awaiting signature, sending, confirmed, failed, expired).
4. **View**: React, ui-sdk components and the SVG route diagram. It reads the Flow stores and calls their actions; it never calls an adapter.

The app's entry point wires real or Demo adapters into the Flow and may import all layers. The same structure as the live market view's ADR 0009, so a reviewer who has read one can read the other.
