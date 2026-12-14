import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const script = fileURLToPath(new URL('./bundle-budget.mjs', import.meta.url))

/** Text that gzips to about `kb` KB: random bytes as base64. */
const sized = (kb) =>
  randomBytes(kb * 1024)
    .toString('base64')
    .slice(0, Math.ceil((kb * 1024 * 4) / 3))

/**
 * A dist/ folder shaped like Vite's build: the app's entry imports `shared`, and loads web3.js,
 * ethers, two Recorded quotes and two dialogs later, the dialogs sharing ui-sdk's dialog part.
 */
function dist({ entry = 100, web3 = 60 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'budget-'))
  mkdirSync(join(dir, 'assets'))
  mkdirSync(join(dir, '.vite'))
  const files = {
    'assets/index-a.js': entry,
    'assets/runtime-a.js': 1,
    'assets/build-a.js': web3,
    'assets/ethers-balances-a.js': 90,
    'assets/build-1-sol-usdc-a.js': 2,
    'assets/build-5000-sol-usdc-a.js': 2,
    'assets/ConnectDialog-a.js': 2,
    'assets/ReviewSheet-a.js': 9,
    'assets/dialog-a.js': 4,
  }
  for (const [name, kb] of Object.entries(files)) writeFileSync(join(dir, name), sized(kb))
  writeFileSync(join(dir, 'assets/index-a.css'), sized(20))
  const lazy = (file, src, imports = []) => [src, { file, src, isDynamicEntry: true, imports }]
  const manifest = Object.fromEntries([
    [
      'index.html',
      {
        file: 'assets/index-a.js',
        isEntry: true,
        imports: ['_runtime-a.js'],
        css: ['assets/index-a.css'],
        dynamicImports: [
          'src/adapters/solana/build.ts',
          'src/adapters/base/ethers-balances.ts',
          'fixtures/jupiter/build-1-sol-usdc.json',
          'fixtures/jupiter/build-5000-sol-usdc.json',
          'src/view/ConnectDialog.tsx',
          'src/view/ReviewSheet.tsx',
        ],
      },
    ],
    ['_runtime-a.js', { file: 'assets/runtime-a.js' }],
    ['_dialog-a.js', { file: 'assets/dialog-a.js' }],
    lazy('assets/build-a.js', 'src/adapters/solana/build.ts', ['_runtime-a.js']),
    lazy('assets/ethers-balances-a.js', 'src/adapters/base/ethers-balances.ts'),
    lazy('assets/build-1-sol-usdc-a.js', 'fixtures/jupiter/build-1-sol-usdc.json'),
    lazy('assets/build-5000-sol-usdc-a.js', 'fixtures/jupiter/build-5000-sol-usdc.json'),
    lazy('assets/ConnectDialog-a.js', 'src/view/ConnectDialog.tsx', ['_dialog-a.js']),
    lazy('assets/ReviewSheet-a.js', 'src/view/ReviewSheet.tsx', ['_dialog-a.js']),
  ])
  writeFileSync(join(dir, '.vite/manifest.json'), JSON.stringify(manifest))
  return dir + '/'
}

const run = (dir) => spawnSync(process.execPath, [script, dir], { encoding: 'utf8' })
const line = (out, label) => out.stdout.split('\n').find((l) => l.includes(label)) ?? ''
const kb = (text) => Number(/(\d+\.\d) KB/.exec(text)?.[1])

describe('npm run budget (ADR 0014: the first load has a 150 KB target; lazy chunks apart)', () => {
  it('counts the entry and what it imports as the first load, not the lazy chunks', () => {
    const out = run(dist())
    expect(out.status).toBe(0)
    expect(out.stderr).toBe('')
    const first = kb(line(out, 'First load'))
    expect(first).toBeGreaterThan(98)
    expect(first).toBeLessThan(104)
    expect(line(out, 'First load')).toContain('target 150 KB gzipped')
  })

  it('reports web3.js, ethers, the Recorded quotes and the dialogs each on a line of its own', () => {
    const out = run(dist())
    expect(kb(line(out, 'web3.js'))).toBeGreaterThan(58)
    expect(kb(line(out, 'ethers'))).toBeGreaterThan(88)
    expect(kb(line(out, 'Recorded quotes'))).toBeGreaterThan(3.5)
    // Both dialogs and the part they share.
    expect(kb(line(out, 'Dialogs'))).toBeGreaterThan(14)
    expect(out.stdout).toContain('src/view/ReviewSheet.tsx')
    expect(out.stdout).toMatch(/assets\/index-a\.css.*not counted/)
  })

  it('warns by how much the first load is over 150 KB, and does not fail', () => {
    const out = run(dist({ entry: 160 }))
    expect(out.status).toBe(0)
    expect(out.stderr).toMatch(/Warning: the first load is \d+\.\d KB over its 150 KB target/)
  })

  it('fails when there is no build to measure', () => {
    expect(run(join(tmpdir(), 'no-such-dist/')).status).not.toBe(0)
  })
})
