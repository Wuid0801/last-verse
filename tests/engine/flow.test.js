// 사건이 끝난 뒤의 흐름: 갈림길, 레벨업 화면, 탈출. (상점은 shop.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { startRun, beginDescent, viewOf, choose, resumeRun, useItem, drawEvent } = require('../../src/engine/run');
const { createRng } = require('../../src/engine/rng');
const { XP_TO_NEXT, CHECK_XP_PER_FLOOR, STAT_CAP } = require('../../src/engine/growth');

const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
const fresh = (seed = 8) => startRun(story, { seed, unlockedClassIds: ['sellsword'] });
const picked = (seed = 8) => beginDescent(story, fresh(seed), 'sellsword');
const inEvent = (eventId, over = {}) => {
  const ev = story.events.find(e => e.id === eventId);
  return { ...picked(), usedEvents: [eventId], at: { event: eventId, step: ev.start }, path: ev.path ?? null, ...over };
};
const pathOf = id => story.events.find(e => e.id === id).path;
const eventsOf = pathId => story.events.filter(e => e.path === pathId).map(e => e.id);
const roundTrip = r => JSON.parse(JSON.stringify(r));
// f1-dripping-hall 'a'의 '물러선다'(2번)는 판정 없이 사건을 끝낸다
const leaveHall = over => choose(story, inEvent('f1-dripping-hall', over), '2');

test('class pick lands on a fork between the two floor-1 paths', () => {
  const r = picked();
  assert.deepEqual([...r.at.fork.paths].sort(), ['f1-east', 'f1-west']);
  assert.equal(r.path, null);
  const v = viewOf(story, r);
  assert.deepEqual(v.choices.map(c => c.id), ['1', '2', '0']);
  const paths = r.at.fork.paths.map(id => story.paths.find(p => p.id === id));
  assert.deepEqual(v.choices.slice(0, 2).map(c => c.label), paths.map(p => `${p.name} — ${p.text}`));
  assert.equal(v.header.place, '갈림길');
  assert.equal(r.transcript.at(-1).text, '길이 둘로 갈린다.');
});

test('choosing a path names it and starts one of its events', () => {
  const r = picked();
  const pathId = r.at.fork.paths[1];
  const out = choose(story, r, '2');
  const name = story.paths.find(p => p.id === pathId).name;
  assert.equal(out.path, pathId);
  assert.deepEqual(out.transcript.slice(-3, -1).map(l => [l.who, l.text]), [['me', name], ['sys', `— ${name} —`]]);
  const ev = story.events.find(e => e.id === out.at.event);
  assert.ok(ev.path === pathId || ev.theme, ev.id);
  assert.equal(out.eventsOnFloor, 0); // 갈림길은 사건으로 세지 않는다
});

test('events inside a path follow one another without a fork', () => {
  const out = choose(story, inEvent('f1-dripping-hall', { eventsOnFloor: 1, themeItemKept: false }), '2'); // 물러선다
  assert.equal(out.at.fork, undefined);
  assert.equal(out.eventsOnFloor, 2);
  assert.equal(out.path, 'f1-west');
  assert.equal(pathOf(out.at.event), 'f1-west');
  assert.notEqual(out.at.event, 'f1-dripping-hall');
});

test('a floor with one path enters it without a fork', () => {
  const shop = choose(story, inEvent('f1-dripping-hall', { eventsOnFloor: 3 }), '2'); // 층의 네 번째 사건이 끝나 계단참
  const leave = viewOf(story, shop).choices.find(c => c.label === '떠난다').id;
  const out = choose(story, shop, leave);
  assert.deepEqual([out.floor, out.eventsOnFloor, out.path, out.at.fork], [2, 0, 'f2-way', undefined]);
  assert.ok(out.transcript.some(l => l.who === 'sys' && l.text === '— 둘째 길 —'));
  assert.ok(pathOf(out.at.event) === 'f2-way' || story.events.find(e => e.id === out.at.event).theme);
});

test('floor 5 last slot draws an exit event whatever the path', () => {
  const exit = story.events.find(e => e.exit);
  for (const p of ['f5-way', null]) {
    const out = choose(story, { ...inEvent('f5-hollow-voice'), floor: 5, eventsOnFloor: 2, path: p }, '2'); // 물러선다
    assert.equal(out.at.event, exit.id);
  }
});

test('follow-up events appear on any path once their flag is set', () => {
  const s = structuredClone(story);
  s.paths.push({ id: 'f3-alt', name: '다른 길', floors: [3], text: '다른 길이다' });
  const base = { ...picked(), floor: 3, at: { event: 'f3-black-pool', step: 'a' }, themeItemKept: false, usedEvents: s.events.filter(e => e.path === 'f3-way').map(e => e.id) };
  for (const p of ['f3-way', 'f3-alt']) {
    assert.equal(drawEvent(s, { ...base, path: p, flags: ['prayed'] }, createRng(1)).id, 'f3-collapsed-hall', p);
    assert.notEqual(drawEvent(s, { ...base, path: p, flags: [] }, createRng(1))?.id, 'f3-collapsed-hall', p);
  }
});

test('theme events appear on any path while the theme item is kept', () => {
  const theme = story.events.find(e => e.theme);
  for (const p of ['f1-west', 'f1-east']) {
    const r = { ...picked(), at: { event: 'f1-rats', step: 'a' }, path: p, usedEvents: eventsOf(p) };
    assert.equal(drawEvent(story, r, createRng(1)).id, theme.id); // 길의 사건을 다 써서 안 나온 건 주제 사건뿐
    assert.notEqual(drawEvent(story, { ...r, themeItemKept: false }, createRng(1)).id, theme.id);
  }
});

test('a path with no fresh events reuses its events', () => {
  const r = { ...picked(), at: { event: 'f1-rats', step: 'a' }, path: 'f1-east', themeItemKept: false, usedEvents: story.events.map(e => e.id) };
  const seen = new Set(Array.from({ length: 50 }, (_, n) => drawEvent(story, r, createRng(n)).id));
  assert.deepEqual([...seen].sort(), eventsOf('f1-east').sort());
});

test('path fork and the current path survive a save round trip', () => {
  const fork = picked();
  const mid = choose(story, inEvent('f1-dripping-hall', { eventsOnFloor: 1 }), '2');
  assert.equal(mid.path, 'f1-west');
  for (const r of [fork, mid]) assert.deepEqual(resumeRun(story, roundTrip(r)), r);
  assert.equal(resumeRun(story, { ...roundTrip(fork), at: { fork: { paths: ['f1-west', 'gone'] } } }), null);
  assert.equal(resumeRun(story, { ...roundTrip(fork), at: { fork: { options: ['f1-rats', 'f1-bone-pile'] } } }), null); // v2 1단계 형식
  assert.equal(resumeRun(story, { ...roundTrip(mid), path: 'gone' }), null);
});

test('resumeRun refuses a path or fork that does not cover the current floor', () => { // 이야기가 바뀐 뒤의 저장 판
  const mid = choose(story, inEvent('f1-dripping-hall', { eventsOnFloor: 1 }), '2');
  assert.equal(resumeRun(story, { ...roundTrip(mid), path: 'f2-way' }), null);
  assert.equal(resumeRun(story, { ...roundTrip(picked()), at: { fork: { paths: ['f1-west', 'f2-way'] } } }), null);
});

test('resumeRun refuses a version 2 save', () => {
  assert.equal(resumeRun(story, { ...roundTrip(picked()), version: 2 }), null);
});

test('forks per full run are at most one per floor', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const pick = createRng(seed * 31);
    let r = picked(seed); let forks = 0;
    for (let steps = 0; !r.ended && steps < 3000; steps++) {
      if (r.at.fork) forks++;
      const ids = viewOf(story, r).choices.map(c => c.id).filter(id => id !== '0');
      r = choose(story, r, ids[Math.floor(pick.next() * ids.length)]);
    }
    assert.ok(r.ended, `seed ${seed} did not end`);
    assert.ok(forks >= 1 && forks <= 5, `seed ${seed}: ${forks} forks`);
  }
});

test('event end with enough xp opens the level-up screen before the next event', () => {
  const out = leaveHall({ xp: XP_TO_NEXT[1], pendingLevels: 1 });
  assert.equal(out.at.levelUp, true);
  assert.equal(viewOf(story, out).header.place, '');
  assert.deepEqual(out.transcript.slice(-2).map(l => [l.who, l.text]), [['sys', '— 레벨 2 —'], ['gm', '몸이 어둠에 익는다. 최대 체력 +3. 무엇을 기를까?']]);
  assert.deepEqual(viewOf(story, out).choices.map(c => [c.id, c.label, c.note]),
    [['1', '힘 +1', '지금 +3'], ['2', '민첩 +1', '지금 +1'], ['3', '감지 +1', '지금 +0'], ['4', '의지 +1', '지금 +0'], ['0', '가방 보기', undefined]]);
});

test('level-up choice applies and continues to the next event; two levels ask twice', () => {
  const two = leaveHall({ pendingLevels: 2, hp: 20 });
  const once = choose(story, two, '2'); // 민첩
  assert.deepEqual([once.level, once.pendingLevels, once.stats.agi, once.maxHp, once.hp, !!once.at.levelUp], [2, 1, 2, 25, 23, true]);
  const done = choose(story, once, '1'); // 힘
  assert.deepEqual([done.level, done.stats.str, !!done.at.event], [3, 4, true]);
});

test('capped stats are listed as locked with 상한 +20', () => {
  const out = leaveHall({ pendingLevels: 1, stats: { str: STAT_CAP, agi: 1, per: 0, wil: 0 } });
  const v = viewOf(story, out);
  assert.deepEqual(v.choices.map(c => c.label), ['민첩 +1', '감지 +1', '의지 +1', '가방 보기']);
  assert.deepEqual(v.locked, [{ label: '힘 +1', note: '상한 +20' }]);
  assert.equal(choose(story, out, '1').stats.agi, 2); // 번호는 고를 수 있는 것에만 붙는다
});

test('a level-up with nothing to choose continues on its own', () => {
  const capped = { str: STAT_CAP, agi: STAT_CAP, per: STAT_CAP, wil: STAT_CAP };
  const out = leaveHall({ pendingLevels: 1, stats: capped, maxHp: 22 });
  assert.deepEqual([out.level, out.maxHp, !!out.at.event], [2, 25, true]);
  assert.ok(out.transcript.some(l => l.text === '— 레벨 2 — 최대 체력 +3'));
});

test('escape at the end of floor 5 skips a pending level-up', () => {
  const r = { ...inEvent('f5-hollow-voice'), floor: 5, eventsOnFloor: 3, pendingLevels: 1 };
  const out = choose(story, r, '2'); // 물러선다: 5층 네 번째 사건이 끝난다
  assert.equal(out.ended.end, 'escape');
  assert.equal(out.level, 1);
});

test('level-up state survives a save round trip', () => {
  const level = leaveHall({ pendingLevels: 1 });
  assert.deepEqual(resumeRun(story, roundTrip(level)), level);
  assert.equal(resumeRun(story, { ...roundTrip(level), pendingLevels: 0 }), null);
});

test('a successful check gives xp by floor', () => {
  const always = { str: 0, agi: 100, per: 0, wil: 0 };
  const r = { ...inEvent('f2-broken-bridge'), floor: 2, stats: always };
  const out = choose(story, r, '1');
  assert.equal(out.xp + XP_TO_NEXT[1] * out.pendingLevels, CHECK_XP_PER_FLOOR * 2);
});

test('the bag popup can use a potion at a fork and at a level-up', () => {
  const fork = { ...picked(), hp: 10 };
  assert.equal(useItem(story, fork, 1).hp, 16);
  const level = leaveHall({ pendingLevels: 1, hp: 10 });
  assert.equal(useItem(story, level, 1).hp, 16);
});

// 배움 선택지의 능력치 보상과 얻은 것 한 줄(설계 2026-11-25-last-verse-stat-rewards).
const withLeaveEffects = effects => {
  const s = structuredClone(story);
  s.events.find(e => e.id === 'f1-dripping-hall').steps.a.choices[1].outcome.effects = effects;
  return s;
};
const leaveWith = (s, over = {}) => choose(s, { ...inEvent('f1-dripping-hall', over) }, '2'); // 물러선다
const gainLine = r => r.transcript.find(l => l.who === 'sys' && /\+\d|상한/.test(l.text) && !l.text.startsWith('—'));

test('a stat reward raises the stat and a system line names what was gained', () => {
  const s = withLeaveEffects([{ stat: 'agi' }, { stat: 'per' }, { xp: 5 }]);
  const before = inEvent('f1-dripping-hall');
  const out = leaveWith(s);
  assert.deepEqual([out.stats.agi, out.stats.per], [before.stats.agi + 1, before.stats.per + 1]);
  assert.equal(gainLine(out).text, '민첩 +1 · 감지 +1 · 경험치 +5');
});

test('a capped stat stays and the line says 상한', () => {
  const s = withLeaveEffects([{ stat: 'agi' }]);
  const out = leaveWith(s, { stats: { str: 3, agi: STAT_CAP, per: 0, wil: 0 } });
  assert.equal(out.stats.agi, STAT_CAP);
  assert.equal(gainLine(out).text, '민첩 상한');
});

test('wil from a reward raises max hp like a level-up', () => {
  const s = withLeaveEffects([{ stat: 'wil' }]);
  const out = leaveWith(s, { stats: { str: 3, agi: 1, per: 0, wil: 0 }, maxHp: 22, hp: 20 });
  assert.deepEqual([out.stats.wil, out.maxHp, out.hp], [1, 24, 22]);
});

test('no gain line when a result gives no stat or xp', () => {
  const out = leaveWith(withLeaveEffects([]));
  assert.equal(gainLine(out), undefined);
});
