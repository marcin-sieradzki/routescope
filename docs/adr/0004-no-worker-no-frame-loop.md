# No Web Worker and no frame loop, unlike the live market view

The live market view runs its feed in a Web Worker and paints from one animation-frame loop because it handles about 1,700 messages a second (its ADRs 0002 and 0004). Routescope receives one Quote every 20 seconds and a handful of RPC answers per Swap, so both would be cost without benefit: Quotes, balances and the Swap's state reach the screen through ordinary React state from the Flow layer's stores. What carries over is the layering (ADR 0005) and the rule that pure code has no I/O.

The one fast-changing value, the "New quote in Ns" countdown, lives in a leaf component (or a CSS animation) so it never re-renders the swap card. Revisit only if a measurement shows input lag.
