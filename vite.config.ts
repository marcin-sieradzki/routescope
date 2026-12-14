import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import { loadEnv, type Connect, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { createRpcHandler } from './api/rpc.ts'

/**
 * Mounts the RPC proxy's `(Request) => Response` handler at `/api/rpc` in `npm run dev` and
 * `npm run preview` (ADR 0001), so nobody needs `vercel dev`. `HELIUS_API_KEY` comes from the
 * shell or a gitignored `.env.local`; it has no `VITE_` prefix, so Vite never bundles it.
 */
function rpcProxy(): Plugin {
  let middleware: Connect.NextHandleFunction
  const mount = (server: { middlewares: Connect.Server }) => {
    server.middlewares.use('/api/rpc', middleware)
  }
  return {
    name: 'routescope-rpc-proxy',
    configResolved(config) {
      const env = { ...loadEnv(config.mode, config.root, ''), ...process.env }
      const handle = createRpcHandler({ env, fetch: globalThis.fetch })
      middleware = (req, res, next) => {
        serve(handle, req, res).catch(next)
      }
    },
    configureServer: mount,
    configurePreviewServer: mount,
  }
}

async function serve(
  handle: (request: Request) => Promise<Response>,
  req: IncomingMessage,
  res: ServerResponse,
) {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers))
    if (typeof value === 'string') headers.set(name, value)
    else if (Array.isArray(value)) headers.set(name, value.join(', '))
  headers.set('x-real-ip', req.socket.remoteAddress ?? 'unknown')
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const request = new Request(`http://${req.headers.host ?? 'localhost'}/api/rpc`, {
    method: req.method,
    headers,
    body: hasBody ? (Readable.toWeb(req) as ReadableStream<Uint8Array>) : undefined,
    duplex: 'half',
  } as RequestInit)
  const response = await handle(request)
  res.statusCode = response.status
  response.headers.forEach((value, name) => res.setHeader(name, value))
  res.end(Buffer.from(await response.arrayBuffer()))
}

export default defineConfig({
  plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss(), rpcProxy()],
  // Every browser the app supports has modulepreload; Vite's polyfill for it is dead weight.
  build: { modulePreload: { polyfill: false } },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'api/**/*.test.ts', 'scripts/**/*.test.mjs'],
    environment: 'node',
  },
})
