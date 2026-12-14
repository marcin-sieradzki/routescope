// Measures the built JavaScript in dist/ against the first-load target (ADR 0014): 150 KB gzipped
// before a wallet connects. The first load is what index.html loads: its module script and the
// chunks it preloads. Every other chunk loads later (web3.js, ethers, the demo) and is listed apart.
// Going over warns; it does not fail. Run after `npm run build`.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const BUDGET = 150 * 1024
const dir = process.argv[2] ?? new URL('../dist/', import.meta.url).pathname

function* jsFiles(path) {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const full = join(path, entry.name)
    if (entry.isDirectory()) yield* jsFiles(full)
    else if (entry.name.endsWith('.js')) yield full
  }
}

const html = readFileSync(join(dir, 'index.html'), 'utf8')
const firstLoad = new Set(
  [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="\/?([^"]+\.js)"/g)].map((m) => m[1]),
)

let first = 0
let later = 0
for (const file of jsFiles(dir)) {
  const name = file.slice(dir.length).replace(/^\//, '')
  const size = gzipSync(readFileSync(file), { level: 9 }).length
  const initial = firstLoad.has(name)
  if (initial) first += size
  else later += size
  console.log(`${(size / 1024).toFixed(1).padStart(7)} KB  ${name}${initial ? '' : '  (lazy)'}`)
}
console.log(`${(later / 1024).toFixed(1).padStart(7)} KB  lazy chunks`)
console.log(
  `${(first / 1024).toFixed(1).padStart(7)} KB  first load, target ${BUDGET / 1024} KB gzipped`,
)
if (first > BUDGET)
  console.error(
    `Warning: the first load is ${((first - BUDGET) / 1024).toFixed(1)} KB over its target (ADR 0014).`,
  )
