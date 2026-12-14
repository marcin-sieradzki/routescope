// web3.js 1.x and its dependencies reach for Node's global `Buffer`, which browsers lack
// (ADR 0014). Imported before web3.js, in the lazy chunk only.
import { Buffer } from 'buffer'

const scope = globalThis as { Buffer?: typeof Buffer }
scope.Buffer ??= Buffer
