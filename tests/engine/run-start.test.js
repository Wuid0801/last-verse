const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { createRng, restoreRng } = require('../../src/engine/rng');
const { zoneOf } = require('../../src/engine/story');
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
  assert.equal(viewOf(story, r).choices[0].note, '힘 +3 · 민첩 +1 · 감지 +0 · 의지 +0 · 체력 22 · 짧은 검, 물약'); // 고르기 전에 무엇이 다른지 보인다
  assert.equal(viewOf(story, r).header.place, '계단 위');
});

test('startRun is a version 5 run with start, gate and zonePaths', () => {
  const r = start();
  assert.deepEqual([r.version, r.start, r.gate, r.zonePaths, r.waypoint, 'eventsOnFloor' in r], [5, 1, 0, [], 0, false]);
  assert.equal(startRun(story, { seed: 1, unlockedClassIds: ['sellsword'], waypoint: 30 }).waypoint, 30);
});

test('beginDescent applies class and offers a fork before the first event', () => {
  const run = descend();
  assert.deepEqual([run.hp, run.maxHp, run.floor, run.start, run.gate], [22, 22, 1, 1, 0]);
  assert.deepEqual(run.bag, ['short-sword', 'potion']);
  assert.equal(run.themeItemKept, true);
  assert.deepEqual(run.transcript.slice(2, 4).map(e => [e.who, e.text]), [['me', '용병'], ['sys', '— 지하 1층 —']]);
  assert.equal(run.transcript.at(-1).who, 'gm');
  assert.equal(run.at.fork.paths.length, 2);
  assert.deepEqual(run.usedEvents, []); // 갈래를 고르기 전에는 아무 사건도 쓰지 않았다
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

test('drawEvent respects zones, requires, theme and used', () => {
  const base = descend();
  const f3 = at(base, { floor: 21 }); // 3구역
  assert.ok([...ids(f3)].every(id => id.startsWith('f3-') || id === 'lantern-gust'));
  assert.ok(!ids(f3).has('f3-collapsed-hall'));
  assert.ok(ids(at(f3, { flags: ['prayed'] })).has('f3-collapsed-hall'));
  const f4 = at(base, { floor: 31 }); // 4구역
  assert.ok(ids(f4).has('f4-black-pool'));
  assert.ok(!ids(at(f4, { flags: ['prayed'] })).has('f4-black-pool'));
  assert.ok(ids(f4).has('lantern-gust'));
  assert.ok(!ids(at(f4, { themeItemKept: false })).has('lantern-gust'));
  const used = at(base, { floor: 1, usedEvents: ['f1-rusty-door'] });
  assert.ok(!ids(used).has('f1-rusty-door'));
  const allUsed = at(base, { floor: 1, usedEvents: story.events.map(e => e.id) });
  assert.ok(drawEvent(story, allUsed, createRng(1)));
  assert.equal(drawEvent(story, at(base, { floor: 91 }), createRng(1)), null);
});

test('the gate slot (last floor of a zone) draws only that zone\'s gate events', () => {
  const f50 = at(descend(), { floor: 50 });
  assert.deepEqual([...ids(f50)], ['f5-last-stair']);
  assert.deepEqual([...ids(at(f50, { floor: 10 }))], ['gate-1']);
  assert.ok(!ids(at(f50, { floor: 49 })).has('f5-last-stair'));
  assert.equal(zoneOf(50), 5);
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

test('a choice missing a stat, an item or gold is listed as locked with what it needs; flag-gated ones stay hidden', () => {
  const door = at(descend(), { at: { event: 'f1-rusty-door', step: 'door' } });
  assert.deepEqual(viewOf(story, door).locked, [{ label: '자물쇠를 딴다', note: '자물쇠 따개 필요' }]);
  assert.deepEqual(viewOf(story, at(door, { bag: ['lockpick'] })).locked, []);
  const s = structuredClone(story);
  s.events.find(e => e.id === 'f1-rusty-door').steps.door.choices[0].requires = { stats: { per: 2, str: 3 }, items: ['lockpick'], gold: 5 };
  assert.deepEqual(viewOf(s, door).locked, [{ label: '자물쇠를 딴다', note: '감지 2 · 자물쇠 따개 · 금화 5 필요' }]); // 힘 3은 이미 갖췄다
  const candle = at(descend(), { at: { event: 'f2-candle-room', step: 'a' } });
  assert.deepEqual(viewOf(story, candle).locked, []); // 표시(flag)로 열리는 선택지는 드러내지 않는다
  assert.deepEqual(viewOf(story, door).choices.map(c => c.id), ['1', '0']); // 잠긴 선택지에는 번호가 없다
});

test('varsOf picks best weapon and leaves it empty without one', () => {
  const run = descend();
  assert.equal(varsOf(story, run)['무기'], '짧은 검');
  assert.equal(varsOf(story, at(run, { bag: [] }))['무기'], '');
});

test('beginDescent persists the advanced rng state', () => {
  const rng = restoreRng(start().rng);
  rng.next(); rng.next(); rng.next(); // 갈림길: 후보 두 개 뽑기(2) + 갈림길 문장 고르기(1)
  const run = descend();
  assert.notEqual(run.rng, start().rng);
  assert.equal(run.rng, rng.state());
});

test('the class pick shows starting hp including the wil bonus', () => {
  const s = structuredClone(story);
  s.classes.sellsword.stats.wil = 2; // 용병 체력 22 + 의지 2 × 2
  const note = viewOf(s, startRun(s, { seed: 1, unlockedClassIds: ['sellsword'] })).choices[0].note;
  assert.equal(note, '힘 +3 · 민첩 +1 · 감지 +0 · 의지 +2 · 체력 26 · 짧은 검, 물약');
});

const { choose, giveUp, resumeRun } = require('../../src/engine/run');
const withWaypoint = waypoint => beginDescent(story, startRun(story, { seed: 1, unlockedClassIds: ['sellsword'], waypoint }), 'sellsword');
const viaJson = r => JSON.parse(JSON.stringify(r));

test('no waypoint means no start question', () => {
  assert.ok(withWaypoint(0).at.fork);
});

test('waypoint 30 offers 1층부터, 21층부터, 31층부터', () => {
  const r = withWaypoint(30);
  assert.deepEqual(r.at, { start: [1, 21, 31] });
  assert.equal(r.floor, 0);
  assert.equal(r.transcript.at(-1).text, '어디서부터 내려갈까?');
  assert.deepEqual(viewOf(story, r).choices.map(c => c.label), ['1층부터', '21층부터', '31층부터', '가방 보기']);
  assert.deepEqual(withWaypoint(10).at, { start: [1, 11] });
});

test('start options never point below the data', () => {
  assert.deepEqual(withWaypoint(50).at, { start: [1, 31, 41] });
});

test('starting at 1 goes to the first fork', () => {
  const r = choose(story, withWaypoint(30), '1');
  assert.deepEqual([r.floor, r.start, r.gate], [1, 1, 0]);
  assert.ok(r.at.fork);
});

test("starting at 21 gives the table's level-ups and gold, then 문 너머, then floor 21's fork", () => {
  let r = choose(story, withWaypoint(30), '2');
  assert.deepEqual([r.floor, r.gate, r.start, r.level, r.pendingLevels, r.gold, r.themeItemKept, r.flags], [20, 20, 21, 1, 2, 20, true, []]);
  assert.ok(r.at.levelUp);
  r = choose(story, r, '1');
  assert.ok(r.at.levelUp);
  r = choose(story, r, '1');
  assert.deepEqual([r.level, r.pendingLevels], [3, 0]);
  assert.ok(r.at.shop);
  assert.equal(viewOf(story, r).header.place, '문 너머');
  r = choose(story, r, viewOf(story, r).choices.find(c => c.label === '떠난다').id);
  assert.equal(r.floor, 21);
  assert.ok(r.at.fork || r.at.event); // 3구역은 길이 하나뿐이라 바로 들어간다
});

test('the start question survives a save round trip', () => {
  const r = withWaypoint(30);
  assert.deepEqual(resumeRun(story, viaJson(r)), r);
  assert.equal(resumeRun(story, { ...viaJson(r), at: { start: [1, 11, 21] } }), null);
  assert.equal(resumeRun(story, { ...viaJson(r), waypoint: 25 }), null);
  const deep = choose(story, r, '2');
  assert.deepEqual(resumeRun(story, viaJson(deep)), deep);
  assert.equal(resumeRun(story, { ...viaJson(deep), start: 41 }), null); // 층보다 두 층 아래
});

test('giving up at the start question changes nothing', () => {
  const r = withWaypoint(30);
  assert.equal(giveUp(story, r), r);
});
