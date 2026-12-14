# A static Vite app with one Vercel Function that proxies Solana RPC

Routescope follows the live market view's shape (its ADR 0001): Vite, React 19 and TypeScript with the React Compiler, no router, built to static files on Vercel Hobby, at routescope.marcinsieradzki.com. Jupiter's APIs answer browsers directly (CORS, no key), so they are called from the page. The one thing that needs a server is a Solana RPC with a key: public mainnet RPC rate-limits browsers hard and refuses `simulateTransaction` at any useful rate, so `POST /api/rpc` is a Vercel Function that passes JSON-RPC to Helius with `HELIUS_API_KEY` from Vercel's environment (ADR 0011). Next.js was rejected for the same reason as in the live market view: nothing here is rendered on a server.

The function is a plain `(Request) => Response` handler, so tests call it directly and `npm run dev` mounts it in Vite through a small middleware; nobody needs `vercel dev`.
