const test = require('node:test');
const assert = require('node:assert/strict');
const { successChance, rollCheck, formatRoll } = require('../../src/engine/check');

test('successChance', () => {
  assert.equal(successChance(2, 12), 55);
  assert.equal(successChance(0, 20), 5);
  assert.equal(successChance(0, 21), 0);
  assert.equal(successChance(0, 25), 0);
  assert.equal(successChance(3, 2), 100);
});
test('rollCheck success when total >= dc', () => {
  const rng = { next: () => 0.6 }; // roll 13
  assert.deepEqual(rollCheck(rng, 2, 15), { roll: 13, mod: 2, total: 15, dc: 15, success: true });
});
test('formatRoll', () => {
  assert.equal(formatRoll({ roll: 13, mod: 2, total: 15, dc: 12, success: true }), '⬢ 13 + 2 = 15 · 목표 12 · 성공');
  assert.equal(formatRoll({ roll: 13, mod: -1, total: 12, dc: 14, success: false }), '⬢ 13 - 1 = 12 · 목표 14 · 실패');
});
