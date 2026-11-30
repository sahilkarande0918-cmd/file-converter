// Smallest self-check for pure helpers: `node scripts/check.mjs`
import assert from 'node:assert/strict'
import { parseRanges, fmtSize, rename } from '../src/lib/util.js'

assert.deepEqual(parseRanges('1-3, 5', 10), [[0, 1, 2], [4]])
assert.deepEqual(parseRanges('8-', 9), [[7, 8]])
assert.deepEqual(parseRanges('-2', 9), [[0, 1]])
assert.throws(() => parseRanges('0-2', 5))
assert.throws(() => parseRanges('4-2', 5))
assert.throws(() => parseRanges('abc', 5))
assert.throws(() => parseRanges('', 5))
assert.equal(fmtSize(1536), '1.5 KB')
assert.equal(rename('a.b.mov', 'mp4'), 'a.b.mp4')
console.log('ok')
import { targetBytes } from '../src/lib/util.js'
assert.equal(targetBytes({ target: '' }), 0)
assert.equal(targetBytes({ target: '25' }), 24250000)
assert.equal(targetBytes({ target: 'custom', customMB: 2 }), 1940000)
assert.equal(targetBytes({ target: 'custom', customMB: 0 }), 0)
console.log('ok target')
import { fitNote } from '../src/lib/util.js'
assert.equal(fitNote(true, targetBytes({ target: '25' })), 'Fits the 25 MB target ✓')
assert.equal(fitNote(true, targetBytes({ target: 'custom', customMB: 0.2 })), 'Fits the 200 KB target ✓')
assert.match(fitNote(false, 1), /still above/)
console.log('ok fitNote')
