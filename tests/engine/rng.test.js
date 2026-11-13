const test = require('node:test');
const assert = require('node:assert/strict');
const { createRng, restoreRng } = require('../../src/engine/rng');

test('same seed gives same sequence', () => {
  const a = createRng(42), b = createRng(42);
  assert.deepEqual([a.next(), a.next(), a.next()], [b.next(), b.next(), b.next()]);
});
test('restoreRng continues where state left off', () => {
  const a = createRng(7); a.next(); const s = a.state();
  const want = a.next();
  assert.equal(restoreRng(s).next(), want);
});
