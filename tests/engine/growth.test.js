const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { startRun, beginDescent, choose } = require('../../src/engine/run');
const { XP_TO_NEXT, STAT_CAP, gainXp, canRaise, levelUp, wilBonus } = require('../../src/engine/growth');

const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));

test('gainXp carries over and counts every level reached', () => {
  const r = gainXp({ level: 1, xp: 0, pendingLevels: 0 }, XP_TO_NEXT[1] + XP_TO_NEXT[2] + 1);
  assert.deepEqual([r.pendingLevels, r.xp], [2, 1]);
  assert.deepEqual(gainXp({ level: 1, xp: 0, pendingLevels: 0 }, XP_TO_NEXT[1] - 1).pendingLevels, 0);
});

test('levelUp raises hp by 3 and the chosen stat by 1', () => {
  const r = levelUp({ level: 1, pendingLevels: 1, hp: 10, maxHp: 20, stats: { str: 3, agi: 0, per: 0, wil: 0 } }, 'str');
  assert.deepEqual([r.level, r.pendingLevels, r.hp, r.maxHp, r.stats.str], [2, 0, 13, 23, 4]);
});

test('raising wil to 1 or more adds 2 more max hp; from -1 to 0 adds none', () => {
  const at = wil => levelUp({ level: 1, pendingLevels: 1, hp: 10, maxHp: 20, stats: { str: 0, agi: 0, per: 0, wil } }, 'wil');
  assert.deepEqual([at(0).maxHp, at(0).hp, at(-1).maxHp], [25, 15, 23]);
  assert.deepEqual([wilBonus(-1), wilBonus(0), wilBonus(3)], [0, 0, 6]);
});

test('level-up with every stat capped raises hp only', () => {
  const capped = { str: STAT_CAP, agi: STAT_CAP, per: STAT_CAP, wil: STAT_CAP };
  assert.ok(['str', 'agi', 'per', 'wil'].every(s => !canRaise({ stats: capped }, s)));
  const r = levelUp({ level: 9, pendingLevels: 1, hp: 30, maxHp: 40, stats: capped }, null);
  assert.deepEqual([r.stats, r.maxHp, r.level], [capped, 43, 10]);
});

test('class pick adds the starting wil bonus', () => {
  const s = structuredClone(story);
  s.classes.sellsword.stats.wil = 2; // 용병 체력 22
  const r = beginDescent(s, startRun(s, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword');
  assert.deepEqual([r.hp, r.maxHp], [26, 26]);
});

test('xp effect feeds gainXp, and a new run starts at level 1 with version 3', () => {
  const r = startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] });
  assert.deepEqual([r.version, r.level, r.xp, r.pendingLevels, r.variant, r.path], [3, 1, 0, 0, null, null]);
  const s = structuredClone(story);
  const ev = s.events.find(e => e.id === 'f1-dripping-hall');
  const open = ev.steps.a.choices.find(c => !c.requires && c.outcome);
  open.outcome.effects = [{ xp: XP_TO_NEXT[1] }];
  const at = { ...beginDescent(s, startRun(s, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword'), at: { event: ev.id, step: 'a' } };
  const n = ev.steps.a.choices.filter(c => !c.requires).indexOf(open) + 1;
  assert.equal(choose(s, at, String(n)).level + choose(s, at, String(n)).pendingLevels, 2);
});

test('stat cap is +20 (raised from +6, 2026-11-25)', () => {
  assert.equal(STAT_CAP, 20);
});
