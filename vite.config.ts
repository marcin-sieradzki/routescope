import { mkdir, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import { loadEnv, type Connect, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import { createRpcHandler } from './api/rpc.ts'
import { createSaveHandler } from './capture/save.ts'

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

/**
 * `npm run capture` only (mode `capture`): mounts `/capture/save`, which writes a Capture from
 * the capture page into fixtures/, formatted by Prettier, after checking it holds no Helius key.
 */
function captureSave(): Plugin {
  let middleware: Connect.NextHandleFunction
  return {
    name: 'routescope-capture-save',
    apply: (_config, { command, mode }) => command === 'serve' && mode === 'capture',
    configResolved(config) {
      const env = { ...loadEnv(config.mode, config.root, ''), ...process.env }
      const fixtures = join(config.root, 'fixtures')
      const handle = createSaveHandler({
        env,
        async write(file, text) {
          const path = join(fixtures, file)
          await mkdir(dirname(path), { recursive: true })
          await writeFile(path, text)
        },
        async format(text) {
          const prettier = await import('prettier')
          const options = await prettier.resolveConfig(join(fixtures, 'capture.json'))
          return prettier.format(text, { ...options, parser: 'json' })
        },
      })
      middleware = (req, res, next) => {
        serve(handle, req, res, '/capture/save').catch(next)
      }
    },
    configureServer(server) {
      server.middlewares.use('/capture/save', middleware)
    },
  }
}

async function serve(
  handle: (request: Request) => Promise<Response>,
  req: IncomingMessage,
  res: ServerResponse,
  path = '/api/rpc',
) {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers))
    if (typeof value === 'string') headers.set(name, value)
    else if (Array.isArray(value)) headers.set(name, value.join(', '))
  headers.set('x-real-ip', req.socket.remoteAddress ?? 'unknown')
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const request = new Request(`http://${req.headers.host ?? 'localhost'}${path}`, {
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
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    rpcProxy(),
    captureSave(),
  ],
  // Every browser the app supports has modulepreload; Vite's polyfill for it is dead weight.
  // The manifest tells `npm run budget` the first load from each lazy chunk (ADR 0014).
  build: { modulePreload: { polyfill: false }, manifest: true },
  test: {
    include: [
      'src/**/*.test.{ts,tsx}',
      'api/**/*.test.ts',
      'capture/**/*.test.ts',
      'scripts/**/*.test.mjs',
    ],
    environment: 'node',
  },
})
