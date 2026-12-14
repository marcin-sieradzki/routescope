# The Settings priority fee replaces the one `/build` chose

`/build` returns its own compute-budget instructions. Routescope keeps its compute unit limit but replaces the compute unit price with the one from Settings (Low, Medium, High from `getRecentPrioritizationFees`, or Jupiter's own), so the fee shown in the swap card and the Review is the fee in the Built transaction. Phantom may still set its own priority fee when it sends; the first real Swap checks whether it does, and if so the Settings copy says the wallet may adjust it.
