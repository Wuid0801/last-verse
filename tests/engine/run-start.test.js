const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { createRng, restoreRng } = require('../../src/engine/rng');
const { startRun, beginDescent, viewOf, drawEvent, varsOf } = require('../../src/engine/run');

const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
const start = (seed = 1) => startRun(story, { seed, unlockedClassIds: ['sellsword'] });
const descend = (seed = 1) => beginDescent(story, start(seed), 'sellsword');
const at = (run, over) => ({ ...run, ...over });
const ids = (run, n = 200) => { const rng = createRng(7); return new Set(Array.from({ length: n }, () => drawEvent(story, run, rng).id)); };

test('startRun shows opening and class pick', () => {
  const r = start();
  assert.equal(r.transcript[0].who, 'gm');
  assert.equal(r.transcript[1].text, '누구로 내려갈까?');
  assert.deepEqual(viewOf(story, r).choices.map(c => c.label), ['용병']);
  assert.equal(viewOf(story, r).header.place, '계단 위');
});

test('beginDescent applies class and draws first event', () => {
  const run = descend();
  assert.deepEqual([run.hp, run.maxHp, run.floor, run.eventsOnFloor], [22, 22, 1, 0]);
  assert.deepEqual(run.bag, ['short-sword', 'potion']);
  assert.equal(run.themeItemKept, true);
  assert.deepEqual(run.transcript.slice(2, 4).map(e => [e.who, e.text]), [['me', '용병'], ['sys', '— 지하 1층 —']]);
  assert.equal(run.transcript.at(-1).who, 'gm');
  assert.ok(run.usedEvents.includes(run.at.event));
});

test('same seed, same opening and same first event', () => {
  assert.deepEqual(descend(5), descend(5));
});

test('does not mutate input', () => {
  const r = start();
  const copy = JSON.parse(JSON.stringify(r));
  beginDescent(story, r, 'sellsword');
  assert.deepEqual(r, copy);
});

test('drawEvent respects floors, requires, theme and used', () => {
  const base = descend();
  const f3 = at(base, { floor: 3, eventsOnFloor: 0 });
  assert.ok([...ids(f3)].every(id => id.startsWith('f3-') || id === 'lantern-gust'));
  assert.ok(!ids(f3).has('f3-collapsed-hall'));
  assert.ok(ids(at(f3, { flags: ['prayed'] })).has('f3-collapsed-hall'));
  const f4 = at(base, { floor: 4 });
  assert.ok(ids(f4).has('f4-black-pool'));
  assert.ok(!ids(at(f4, { flags: ['prayed'] })).has('f4-black-pool'));
  assert.ok(ids(f4).has('lantern-gust'));
  assert.ok(!ids(at(f4, { themeItemKept: false })).has('lantern-gust'));
  const used = at(base, { floor: 1, usedEvents: ['f1-rusty-door'] });
  assert.ok(!ids(used).has('f1-rusty-door'));
  const allUsed = at(base, { floor: 1, usedEvents: story.events.map(e => e.id) });
  assert.ok(drawEvent(story, allUsed, createRng(1)));
  assert.equal(drawEvent(story, at(base, { floor: 9 }), createRng(1)), null);
});

test('floor 5 last slot draws only exit events', () => {
  const f5 = at(descend(), { floor: 5, eventsOnFloor: 3 });
  assert.deepEqual([...ids(f5)], ['f5-last-stair']);
  assert.ok(!ids(at(f5, { eventsOnFloor: 2 })).has('f5-last-stair'));
});

test('bag choice is always last with id 0', () => {
  const c = viewOf(story, descend()).choices;
  assert.deepEqual(c.at(-1), { id: '0', label: '가방 보기', chance: null });
  assert.deepEqual(c.map(x => x.id), c.map((_, i) => (i === c.length - 1 ? '0' : String(i + 1))));
});

test('choice chance uses stat modifier; unmet choices hidden and ids renumbered', () => {
  const door = at(descend(), { at: { event: 'f1-rusty-door', step: 'door' } });
  assert.deepEqual(viewOf(story, door).choices.map(c => c.label), ['물러선다', '가방 보기']);
  const picked = at(door, { bag: ['lockpick'] });
  const [lock, back] = viewOf(story, picked).choices;
  assert.deepEqual(lock, { id: '1', label: '자물쇠를 딴다', chance: { success: 50, failure: 50 } });
  assert.equal(back.label, '물러선다');
  assert.equal(viewOf(story, picked).header.place, '녹슨 철문');
});

test('varsOf picks best weapon and leaves it empty without one', () => {
  const run = descend();
  assert.equal(varsOf(story, run)['무기'], '짧은 검');
  assert.equal(varsOf(story, at(run, { bag: [] }))['무기'], '');
});

test('beginDescent persists the advanced rng state', () => {
  const rng = restoreRng(start().rng);
  rng.next(); // the first event draw consumes exactly one value
  const run = descend();
  assert.notEqual(run.rng, start().rng);
  assert.equal(run.rng, rng.state());
});
