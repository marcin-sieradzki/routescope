// Measures the built JavaScript in dist/ against the first-load target (ADR 0014): 150 KB gzipped
// before a wallet connects. Reads Vite's manifest (dist/.vite/manifest.json): the first load is
// index.html's entry and every chunk it imports statically. Each lazy group gets a line of its own
// with what it adds on top of the first load: web3.js, ethers, the Recorded quotes and the dialogs
// (with the parts of ui-sdk they load on demand, such as its sheet). A chunk two groups both need
// is listed as shared. CSS is listed, not counted, as in the live market view. Going over warns;
// it does not fail. Run after `npm run build`.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const BUDGET = 150 * 1024
// Another folder to measure may be named, as the script's own test does.
const dir = process.argv[2] ?? new URL('../dist/', import.meta.url).pathname

const GROUPS = [
  {
    name: 'web3.js',
    when: 'a wallet connects, the demo starts or a Review opens',
    test: /\/solana\/build\.ts$/,
  },
  { name: 'ethers', when: 'the Base panel reads balances', test: /\/base\/ethers-balances\.ts$/ },
  { name: 'Recorded quotes', when: 'Jupiter first fails in demo', test: /^fixtures\/jupiter\// },
  {
    name: 'Dialogs',
    when: 'each on its first open',
    test: /^src\/view\/.*\.tsx$|^node_modules\/@ui-sdk\//,
  },
]
const OTHER = { name: 'Other lazy chunks', when: 'on demand', test: () => true }

let manifest
try {
  manifest = JSON.parse(readFileSync(join(dir, '.vite/manifest.json'), 'utf8'))
} catch {
  console.error(`No build to measure in ${dir}: run \`npm run build\` first.`)
  process.exit(1)
}

const sizes = new Map()
const gz = (file) => {
  if (!sizes.has(file))
    sizes.set(file, gzipSync(readFileSync(join(dir, file)), { level: 9 }).length)
  return sizes.get(file)
}
const kb = (bytes) => `${(bytes / 1024).toFixed(1).padStart(7)} KB`

/** The chunk keys `key` loads with it: itself and its static imports, transitively. */
function closure(key, into = new Set()) {
  if (into.has(key)) return into
  into.add(key)
  for (const next of manifest[key]?.imports ?? []) closure(next, into)
  return into
}

const entries = Object.keys(manifest).filter((key) => manifest[key].isEntry)
const first = new Set()
for (const key of entries) closure(key, first)

// Each lazy entry's own chunks: what it loads that the first load does not already hold.
const lazy = Object.keys(manifest)
  .filter((key) => manifest[key].isDynamicEntry && !first.has(key))
  .map((key) => {
    const group = GROUPS.find((g) => g.test.test(manifest[key].src ?? key)) ?? OTHER
    return { key, group, chunks: [...closure(key)].filter((k) => !first.has(k)) }
  })
const groupsOf = new Map()
for (const { key, group, chunks } of lazy)
  for (const chunk of chunks) {
    if (!groupsOf.has(chunk)) groupsOf.set(chunk, new Set())
    if (chunk !== key) groupsOf.get(chunk).add(group)
  }
const sharedAcross = (chunk) => groupsOf.get(chunk).size > 1

// The first load.
let firstLoad = 0
for (const key of first) firstLoad += gz(manifest[key].file)
console.log(`${kb(firstLoad)}  First load, target ${BUDGET / 1024} KB gzipped`)
for (const key of first) console.log(`  ${kb(gz(manifest[key].file))}  ${manifest[key].file}`)
for (const key of entries)
  for (const css of manifest[key].css ?? [])
    console.log(`  ${kb(gz(css))}  ${css}  (CSS, not counted)`)

// Each lazy group, then the chunks more than one group loads.
let lazyTotal = 0
for (const group of [...GROUPS, OTHER]) {
  const members = lazy.filter((l) => l.group === group)
  if (members.length === 0) continue
  const own = new Set(members.flatMap((m) => m.chunks).filter((c) => !sharedAcross(c)))
  const total = [...own].reduce((sum, c) => sum + gz(manifest[c].file), 0)
  lazyTotal += total
  console.log(`${kb(total)}  ${group.name}, lazy: ${group.when}`)
  for (const { key } of members) {
    const shared = [...own].filter((c) => c !== key && !members.some((m) => m.key === c))
    const label = manifest[key].src ?? key
    console.log(`  ${kb(gz(manifest[key].file))}  ${manifest[key].file}  ${label}`)
    for (const c of shared.filter((c) => closure(key).has(c))) {
      own.delete(c)
      console.log(`  ${kb(gz(manifest[c].file))}  ${manifest[c].file}  (shared in this group)`)
    }
  }
}
const shared = [...groupsOf.keys()].filter(sharedAcross)
if (shared.length > 0) {
  const total = shared.reduce((sum, c) => sum + gz(manifest[c].file), 0)
  lazyTotal += total
  console.log(`${kb(total)}  Shared by more than one lazy group`)
  for (const c of shared) {
    const by = [...groupsOf.get(c)].map((g) => g.name).join(', ')
    console.log(`  ${kb(gz(manifest[c].file))}  ${manifest[c].file}  (${by})`)
  }
}
console.log(`${kb(lazyTotal)}  All lazy chunks`)

if (firstLoad > BUDGET)
  console.error(
    `Warning: the first load is ${((firstLoad - BUDGET) / 1024).toFixed(1)} KB over its ${BUDGET / 1024} KB target (ADR 0014).`,
  )
