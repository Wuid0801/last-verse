const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { startRun, beginDescent, viewOf, choose, giveUp, resumeRun } = require('../../src/engine/run');
const { finalizeRecord, unlockedClassIds } = require('../../src/engine/records');

const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
const fresh = () => startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] });
// 직업을 고르면 길을 고르는 갈림길이 나온다. 이 파일의 테스트는 사건 안에 있는 판이 필요해 첫 길의 사건으로 들어간다.
const run = () => {
  const r = beginDescent(story, fresh(), 'sellsword');
  const ev = story.events.find(e => e.path === r.at.fork.paths[0]);
  return { ...r, path: ev.path, usedEvents: [ev.id], at: { event: ev.id, step: ev.start } };
};
const roundTrip = r => JSON.parse(JSON.stringify(r));

test('giveUp ends with giveup', () => {
  const r = giveUp(story, run());
  assert.equal(r.ended.end, 'giveup');
  assert.deepEqual(r.at, { done: true });
});

test('giveUp on ended run changes nothing', () => {
  const ended = giveUp(story, run());
  assert.equal(giveUp(story, ended), ended);
  const pick = fresh();
  assert.equal(giveUp(story, pick), pick);
});

test('finalizeRecord adds once', () => {
  const ended = giveUp(story, run());
  const old = [{ first: 'a', last: 'b', end: 'death', floor: 2, date: 'x' }];
  const now = new Date('2026-11-11T00:00:00Z');
  const a = finalizeRecord(old, ended, now);
  assert.equal(a.records.length, 2);
  assert.deepEqual(a.records[0], { first: ended.ended.first, last: ended.ended.last, end: 'giveup', floor: ended.floor, date: now.toISOString(), start: 1, gate: 0, epilogue: ended.ended.epilogue });
  assert.equal(a.run.recorded, true);
  assert.equal(old.length, 1);
  assert.equal(ended.recorded, false);
  const b = finalizeRecord(a.records, a.run, now);
  assert.equal(b.records.length, 2);
  assert.equal(finalizeRecord(old, run(), now).records.length, 1);
});

test('unlocks after N runs', () => {
  assert.deepEqual(unlockedClassIds(story, []), ['sellsword']);
  assert.deepEqual(unlockedClassIds(story, [{}]), ['sellsword', 'scout']);
});

test('resumeRun returns run for valid save', () => {
  const r = run();
  const back = resumeRun(story, roundTrip(r));
  assert.deepEqual(back, r);
  assert.ok(viewOf(story, back).choices.length > 0);
  assert.doesNotThrow(() => choose(story, back, '1'));
  const p = fresh();
  assert.deepEqual(resumeRun(story, roundTrip(p)), p);
  const e = giveUp(story, r);
  assert.deepEqual(resumeRun(story, roundTrip(e)), e);
});

test('resumeRun returns null for missing event', () => {
  const r = run();
  assert.equal(resumeRun(story, { ...roundTrip(r), at: { event: 'gone', step: 'x' } }), null);
  assert.equal(resumeRun(story, { ...roundTrip(r), at: { event: r.at.event, step: 'gone' } }), null);
});

test('resumeRun returns null for wrong version', () => {
  assert.equal(resumeRun(story, { ...roundTrip(run()), version: 4 }), null);
});

test('resumeRun refuses a version 3 save', () => { // 업데이트 전 저장: 새 판으로 시작하고 기록은 다른 파일이라 남는다
  assert.equal(resumeRun(story, { ...roundTrip(run()), version: 3 }), null);
});

test('resumeRun returns null for malformed or dangling refs', () => {
  const r = roundTrip(run());
  for (const bad of [null, undefined, 'x', 5, [], {},
    { ...r, classId: 'nope' }, { ...r, openingId: 'nope' }, { ...r, bag: ['nope'] }, { ...r, themeItem: 'nope' },
    { ...r, lastFoe: 'nope' }, { ...r, unlocked: ['nope'] }, { ...r, at: null }, { ...r, at: {} },
    { ...r, at: { drop: { item: 'nope', then: null, event: r.at.event } } },
    { ...r, at: { combat: { enemy: { id: 'nope' }, hp: 1, then: null, event: r.at.event, itemMenu: false } } },
    { ...r, at: { combat: { enemy: story.enemies['cave-rat'], hp: 1, then: 'gone', event: r.at.event, itemMenu: false } } },
  ]) assert.equal(resumeRun(story, bad), null, JSON.stringify(bad));
});

test('a record keeps start and gate', () => {
  const r = { ...giveUp(story, run()), start: 21, gate: 30 };
  const rec = finalizeRecord([], r, new Date('2026-11-11T00:00:00Z')).records[0];
  assert.deepEqual([rec.start, rec.gate], [21, 30]);
});

test('old records count as gate 0', () => {
  const { deepestGate } = require('../../src/engine/records');
  assert.equal(deepestGate([]), 0);
  assert.equal(deepestGate([{ floor: 3 }]), 0);
  assert.equal(deepestGate([{ floor: 3 }, { floor: 9, gate: 20 }, { floor: 4, gate: 10 }]), 20);
});
