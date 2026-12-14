// Solana's well-known addresses and sizes, in one place for every layer: the adapters use them
// here, and the Swap model re-exports them upward (ADR 0005). Plain values, no imports.

export const SYSTEM_PROGRAM = '11111111111111111111111111111111'
export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
export const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111'
/** Jupiter's swap program, which every Swap goes through. */
export const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4'
/** Wrapped SOL's mint, which Jupiter and the Swap model use for SOL. */
export const SOL_MINT = 'So11111111111111111111111111111111111111112'

/** Lamports a 165-byte token account holds to be rent-exempt. */
export const TOKEN_ACCOUNT_RENT = 2_039_280n
