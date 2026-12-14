# Routescope

A Solana swap app that shows how a Swap is routed: live Jupiter Quotes, an animated diagram of the Route's Split across Pools, Savings against Single-DEX alternatives, and a Review that Simulates the Built transaction before Phantom signs and sends it. Vite, React 19 and TypeScript, static on Vercel with one Vercel Function that proxies Solana RPC. See `README.md`; the approved design is the "crypto look" Routescope row of the Phantom demo canvas (home-repo `designs/routescope`, once saved there).

- Work is done when `npm run check` passes (types, lint, format, contrast, unit tests).
- Read the ADRs in `docs/adr/` before changing an area; the ones most often broken: `/build` only, never `/order` (0002), the wallet sends the Swap and the proxy never does (0003, 0011), four layers each importing only the one below (0005), amounts are bigint base units (0006), every Jupiter call goes through the one budget (0007).
- Tests cut in at the seams in `docs/testing-seams.md` and replay Captures from `fixtures/`; no test calls Jupiter, Helius, Base or a real wallet. Captures are recorded in Marcin's Chrome (Jupiter and Helius are blocked from the cloud). Playwright journeys run on Marcin's computer.
- `HELIUS_API_KEY` lives only in Vercel's environment and the proxy; never in the browser bundle, a Capture, a commit or a log.
- UI: ui-sdk components styled with Tailwind, classes combined with `tailwind-merge`, on the crypto look's tokens in both themes (ADR 0013). Writing or changing React code: follow the `vercel-react-best-practices` skill (in home-repo); its Next.js and server rules don't apply, and an ADR here wins where they differ.
- Use the words in `GLOSSARY.md`.
- The build skills (`to-spec`, `to-tickets`, `implement-spec`, `tdd`, `code-review`) live in home-repo; sessions start there with this repo at `repos/routescope`.
- Never merge a PR without Marcin's go-ahead: main deploys to production.
- Skills and this file: write them with the `writing-for-agents` skill (in home-repo).

## Agent skills

### Issue tracker

GitHub Issues in this repository, with sub-issues and native blocking. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.
