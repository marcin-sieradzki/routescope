# The Review simulates the Built transaction and checks balances and authorities

The Review builds the transaction for the connected wallet (reusing the current Quote's build when it was made for that wallet and is still fresh), then reads the before-state of every writable account in it with one `getMultipleAccounts` and runs `simulateTransaction` (`sigVerify: false`) asking for the same accounts after. From the two states the Swap model lists, for the wallet and each token account it owns before or after: Balance changes, and Authority changes (owner, delegate, close authority). The SOL line is itemised into Network fee, Priority fee and Rent, so the SOL left matches what the person expects; Max reserves for them.

"Nothing else leaves your wallet" is shown only when every Balance change other than the Pay token and fees is zero or more and there is no Authority change. A failed Simulation blocks signing; the common reasons (Minimum received not met, not enough SOL, expired blockhash) are said in plain words and any other shows the program log behind a disclosure.

While the sheet is open, a Quote older than 20 s or a blockhash within 30 blocks of expiry is rebuilt and simulated again, with "Updated quote" when the Minimum received changed and a fresh press needed if it fell. Rebuilding stops after 2 minutes or when the tab is hidden ("Refresh quote"), and never happens after Sign is pressed.

Unverified tokens get a warning line in the Review. Token-2022 tokens with a transfer fee can be quoted but not reviewed, since their Minimum received would be wrong.
