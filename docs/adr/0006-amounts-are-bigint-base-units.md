# Amounts are bigint base units

Every token amount, from Jupiter's strings to RPC balances, is held as a `bigint` of the token's base units (lamports for SOL, 10^-6 USDC for USDC), and turned into a decimal string only for display, with the token's decimals. A 5,000 SOL Swap is 5 \* 10^12 lamports and BONK has 5 decimals with supplies near 10^17, so JavaScript numbers would lose units, and a Savings of a few hundred units must be exact. USD values are the only floats: price times amount, display only. The same idea as the live market view's integer ticks (its ADR 0011).
