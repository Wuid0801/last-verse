// 사건이 끝난 뒤의 흐름: 구역(갈림길 둘, 쉼터, 문), 레벨업 화면, 귀환. (상점은 shop.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { startRun, beginDescent, viewOf, choose, resumeRun, useItem, drawEvent, descend } = require('../../src/engine/run');
const { createRng } = require('../../src/engine/rng');
const { XP_TO_NEXT, CHECK_XP_PER_ZONE, STAT_CAP } = require('../../src/engine/growth');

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
  assert.deepEqual(out.zonePaths, [pathId]); // 이번 구역에서 간 길로 적힌다
  assert.equal(out.floor, 1); // 갈림길은 층을 쓰지 않는다
});

test('events inside a path follow one another without a fork', () => {
  const out = choose(story, inEvent('f1-dripping-hall', { floor: 2, themeItemKept: false }), '2'); // 물러선다
  assert.equal(out.at.fork, undefined);
  assert.equal(out.floor, 3);
  assert.equal(out.path, 'f1-west');
  assert.equal(pathOf(out.at.event), 'f1-west');
  assert.notEqual(out.at.event, 'f1-dripping-hall');
});

test('a zone with one path enters it twice without a fork', () => {
  const first = descend(story, { ...picked(), floor: 10 }, createRng(3)); // 2구역 첫 층
  assert.deepEqual([first.floor, first.path, first.zonePaths, first.at.fork], [11, 'f2-way', ['f2-way'], undefined]);
  assert.ok(first.transcript.some(l => l.who === 'sys' && l.text === '— 둘째 길 —'));
  assert.ok(pathOf(first.at.event) === 'f2-way' || story.events.find(e => e.id === first.at.event).theme);
  const second = descend(story, { ...first, floor: 15 }, createRng(3)); // 남은 길이 없으면 구역의 모든 길
  assert.deepEqual([second.floor, second.path, second.zonePaths, second.at.fork], [16, 'f2-way', ['f2-way', 'f2-way'], undefined]);
});

test('the gate slot draws a gate event whatever the path', () => {
  for (const p of ['f5-way', null]) {
    const out = choose(story, { ...inEvent('f5-hollow-voice'), floor: 49, path: p }, '2'); // 물러선다
    assert.deepEqual([out.floor, out.at.event, out.path], [50, 'f5-last-stair', null]);
  }
});

// 길 셋짜리 1구역: 북쪽 굴은 동쪽 굴의 사건을 베낀 것
const threePaths = () => {
  const s = structuredClone(story);
  s.paths.push({ id: 'f1-north', name: '북쪽 굴', zones: [1], text: '찬 바람이 분다' });
  for (const e of s.events.filter(x => x.path === 'f1-east')) s.events.push({ ...structuredClone(e), id: `n-${e.id}`, path: 'f1-north' });
  return s;
};

test('the second fork never offers the path already taken', () => {
  const s = threePaths();
  for (let seed = 1; seed <= 20; seed++) {
    const r = descend(s, { ...picked(seed), floor: 5, path: null, zonePaths: ['f1-west'] }, createRng(seed));
    assert.equal(r.floor, 6);
    assert.deepEqual([...r.at.fork.paths].sort(), ['f1-east', 'f1-north'], `seed ${seed}`);
  }
});

// 구역 하나를 끝까지: 각 층에서 본 것을 적는다. 싸움은 센 캐릭터로 이기고, 레벨업은 첫 능력치를 고른다.
function walkZone(s, seed) {
  const seen = {};
  let r = { ...picked(seed), hp: 999, maxHp: 999, stats: { str: 40, agi: 40, per: 0, wil: 0 } };
  for (let step = 0; step < 400 && !r.at.gate && !r.ended; step++) {
    const v = viewOf(s, r);
    const kind = r.at.fork ? 'fork' : r.at.shop ? 'shop' : r.at.event ? 'event' : r.at.combat ? 'combat' : 'levelUp';
    (seen[r.floor] = seen[r.floor] || []).push(kind === 'event' ? `event:${r.at.event}:${r.path}` : kind);
    const ids = v.choices.filter(c => c.id !== '0');
    const pick = r.at.shop ? ids.find(c => c.label === '떠난다') : r.at.combat || r.at.levelUp ? ids[0] : ids.at(-1);
    r = choose(s, r, pick.id);
  }
  return { r, seen };
}

test('a zone runs 4 path events, a rest shop, 4 path events, then the gate', () => {
  const { r, seen } = walkZone(story, 8);
  assert.equal(r.floor, 10);
  assert.equal(r.at.event, undefined);
  assert.deepEqual([r.gate, r.at.gate], [10, true]); // 문 사건이 끝나 표석이 이 층으로
  assert.equal(r.transcript.filter(l => l.who === 'sys' && l.text.startsWith('— 지하')).length, 10); // 층마다 한 줄
  const eventsAt = f => (seen[f] || []).filter(k => k.startsWith('event:'));
  const pathAt = f => eventsAt(f)[0].split(':')[2];
  for (const f of [1, 2, 3, 4, 6, 7, 8, 9]) assert.ok(eventsAt(f).length >= 1, `floor ${f}`);
  assert.deepEqual(seen[5].filter(k => k !== 'shop'), []); // 쉼터에는 사건이 없다
  assert.ok(r.transcript.some(l => l.text === '— 쉼터 —'));
  assert.ok(seen[5].includes('shop'));
  assert.equal(seen[1][0], 'fork'); // 구역의 첫 층은 갈림길
  assert.equal(new Set([2, 3, 4].map(pathAt)).size, 1); // 2~4층은 같은 길
  assert.equal(new Set([7, 8, 9].map(pathAt)).size, 1);
  assert.notEqual(pathAt(4), pathAt(7)); // 6층에서 다른 길로 갈린다
  assert.deepEqual(r.zonePaths.length, 2);
  assert.equal(eventsAt(10)[0].split(':')[1], 'gate-1'); // 문 사건
});

test('the gate offers 내려간다 and 올라간다, and only 올라간다 at the bottom', () => {
  const gate = choose(story, inEvent('gate-1', { floor: 10 }), '1');
  assert.deepEqual([gate.at.gate, gate.gate, viewOf(story, gate).header.place], [true, 10, '문']);
  assert.deepEqual(viewOf(story, gate).choices.map(c => c.label), ['내려간다', '올라간다', '가방 보기']);
  assert.ok(story.lines.gate.includes(gate.transcript.at(-1).text));
  const bottom = choose(story, inEvent('f5-last-stair', { floor: 50 }), '1');
  assert.deepEqual(viewOf(story, bottom).choices.map(c => c.label), ['올라간다', '가방 보기']);
});

test('올라간다 ends the run as escape at that floor', () => {
  const gate = choose(story, inEvent('gate-1', { floor: 10 }), '1');
  const out = choose(story, gate, '2');
  assert.deepEqual([out.ended.end, out.floor, out.gate], ['escape', 10, 10]);
  assert.deepEqual(out.transcript.find(l => l.text === '올라간다'), { who: 'me', text: '올라간다' });
});

test('내려간다 opens 문 너머 and leaving goes to the next zone', () => {
  const gate = choose(story, inEvent('gate-1', { floor: 10 }), '1');
  const beyond = choose(story, gate, '1');
  assert.deepEqual([!!beyond.at.shop, viewOf(story, beyond).header.place, beyond.floor], [true, '문 너머', 10]);
  const out = choose(story, beyond, viewOf(story, beyond).choices.find(c => c.label === '떠난다').id);
  assert.deepEqual([out.floor, out.zonePaths, out.path], [11, ['f2-way'], 'f2-way']);
  assert.ok(out.transcript.some(l => l.text === '— 지하 11층 —'));
});

test('dying at the gate does not pass it', () => {
  const s = structuredClone(story);
  s.events.find(e => e.id === 'gate-1').steps.a.choices[0].outcome.next = { combat: 'cave-rat', then: null };
  let r = { ...inEvent('gate-1', { floor: 10, hp: 1, stats: { str: -20, agi: -20, per: 0, wil: 0 } }) };
  r = choose(s, r, '1'); // 문지기와의 싸움
  for (let i = 0; i < 200 && !r.ended; i++) r = choose(s, r, '1'); // 공격: 맞지 않고 맞는다
  assert.deepEqual([r.ended.end, r.gate, r.floor], ['death', 0, 10]);
});

test('the gate, the rest shop and the second fork survive a save round trip', () => {
  const s = threePaths();
  const gate = choose(story, inEvent('gate-1', { floor: 10 }), '1');
  const beyond = choose(story, gate, '1');
  const rest = descend(story, { ...picked(), floor: 4 }, createRng(2));
  const fork2 = descend(s, { ...picked(), floor: 5, path: null, zonePaths: ['f1-west'] }, createRng(2));
  assert.ok(rest.at.shop && fork2.at.fork);
  for (const [st, r] of [[story, gate], [story, beyond], [story, rest], [s, fork2]]) assert.deepEqual(resumeRun(st, roundTrip(r)), r);
  const bad = o => resumeRun(story, { ...roundTrip(gate), ...o });
  assert.equal(bad({ gate: 0 }), null); // 문을 지나지 않았는데 문 선택
  assert.equal(bad({ floor: 9, gate: 0 }), null); // 문 자리가 아니다
  assert.equal(bad({ gate: 5 }), null);
  assert.equal(bad({ gate: 20 }), null); // 층보다 깊은 표석
  assert.equal(bad({ start: 5 }), null);
  assert.equal(bad({ zonePaths: ['f2-way'] }), null); // 다른 구역의 길
  assert.equal(bad({ zonePaths: 'f1-west' }), null);
});

test('a version 4 save starts a new run', () => { // 엔진은 받지 않고, 저장소가 새 판을 시작한다
  assert.equal(resumeRun(story, { ...roundTrip(picked()), version: 4 }), null);
});

test('follow-up events appear on any path once their flag is set', () => {
  const s = structuredClone(story);
  s.paths.push({ id: 'f3-alt', name: '다른 길', zones: [3], text: '다른 길이다' });
  const base = { ...picked(), floor: 21, at: { event: 'f3-black-pool', step: 'a' }, themeItemKept: false, usedEvents: s.events.filter(e => e.path === 'f3-way').map(e => e.id) };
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
  const mid = choose(story, inEvent('f1-dripping-hall', { floor: 2 }), '2');
  assert.equal(mid.path, 'f1-west');
  for (const r of [fork, mid]) assert.deepEqual(resumeRun(story, roundTrip(r)), r);
  assert.equal(resumeRun(story, { ...roundTrip(fork), at: { fork: { paths: ['f1-west', 'gone'] } } }), null);
  assert.equal(resumeRun(story, { ...roundTrip(fork), at: { fork: { options: ['f1-rats', 'f1-bone-pile'] } } }), null); // v2 1단계 형식
  assert.equal(resumeRun(story, { ...roundTrip(mid), path: 'gone' }), null);
});

test('resumeRun refuses a path or fork that does not cover the current zone', () => { // 이야기가 바뀐 뒤의 저장 판
  const mid = choose(story, inEvent('f1-dripping-hall', { floor: 2 }), '2');
  assert.equal(resumeRun(story, { ...roundTrip(mid), path: 'f2-way' }), null);
  assert.equal(resumeRun(story, { ...roundTrip(picked()), at: { fork: { paths: ['f1-west', 'f2-way'] } } }), null);
});

test('resumeRun refuses a version 3 save', () => {
  assert.equal(resumeRun(story, { ...roundTrip(picked()), version: 3 }), null);
});

test('forks per full run are at most two per zone', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const pick = createRng(seed * 31);
    let r = picked(seed); let forks = 0;
    for (let steps = 0; !r.ended && steps < 3000; steps++) {
      if (r.at.fork) forks++;
      const ids = viewOf(story, r).choices.map(c => c.id).filter(id => id !== '0');
      r = choose(story, r, ids[Math.floor(pick.next() * ids.length)]);
    }
    assert.ok(r.ended, `seed ${seed} did not end`);
    assert.ok(forks >= 1 && forks <= 10, `seed ${seed}: ${forks} forks`);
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

test('a pending level-up is asked before the gate', () => {
  const r = { ...inEvent('f5-last-stair'), floor: 50, pendingLevels: 1 };
  const lv = choose(story, r, '1'); // 문 사건이 끝난다
  assert.deepEqual([!!lv.at.levelUp, lv.gate], [true, 0]);
  const gate = choose(story, lv, '1');
  assert.deepEqual([!!gate.at.gate, gate.gate, gate.level], [true, 50, 2]);
});

test('level-up state survives a save round trip', () => {
  const level = leaveHall({ pendingLevels: 1 });
  assert.deepEqual(resumeRun(story, roundTrip(level)), level);
  assert.equal(resumeRun(story, { ...roundTrip(level), pendingLevels: 0 }), null);
});

test('check success xp is 2 × zone', () => {
  const always = { str: 0, agi: 100, per: 0, wil: 0 };
  const r = { ...inEvent('f2-broken-bridge'), floor: 11, stats: always };
  const out = choose(story, r, '1');
  assert.equal(out.xp + XP_TO_NEXT[1] * out.pendingLevels, CHECK_XP_PER_ZONE * 2);
  assert.equal(CHECK_XP_PER_ZONE * 2, 4);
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

// 실제 데이터로 보는 구역 사이: 5구역 문은 6구역으로, 70층 문은 8구역으로 내려가고, 9구역이 지금은 맨 밑이다.
const real = loadStory(path.join(__dirname, '..', '..', 'data'));
const realAt = (eventId, over = {}) => {
  const run = beginDescent(real, startRun(real, { seed: 8, unlockedClassIds: ['exiled-knight'] }), 'exiled-knight');
  const ev = real.events.find(e => e.id === eventId);
  return { ...run, usedEvents: [eventId], at: { event: eventId, step: ev.start }, path: null, ...over };
};
const pick = (r, label) => choose(real, r, viewOf(real, r).choices.find(c => c.label.includes(label)).id);
const labelsOf = r => viewOf(real, r).choices.map(c => c.label);

test('floor 50 gate leads down to zone 6', () => {
  const stair = pick(realAt('exit-bottom-gate', { floor: 50 }), '피를 바치고'); // 싸우지 않고 지나는 선택지
  const gate = pick(stair, '');
  assert.deepEqual([gate.at.gate, gate.gate], [true, 50]);
  assert.deepEqual(labelsOf(gate), ['내려간다', '올라간다', '가방 보기']);
  const beyond = pick(gate, '내려간다');
  assert.equal(viewOf(real, beyond).header.place, '문 너머');
  assert.ok(beyond.at.shop.stock.length >= 3, 'the zone-6 shop is not empty');
  const out = pick(beyond, '떠난다');
  assert.equal(out.floor, 51);
  assert.ok(real.paths.filter(p => p.zones.includes(6)).some(p => p.id === out.path || viewOf(real, out).choices.some(c => c.label.includes(p.name))), 'the zone-6 fork or path');
});

test('floor 70 gate leads down to zone 8', () => {
  const after = pick(realAt('gate-hollow', { floor: 70, flags: ['shore-ferry-pass'] }), '나루 표');
  const gate = pick(after, '문을 넘는다');
  assert.deepEqual([gate.at.gate, gate.gate], [true, 70]);
  assert.deepEqual(labelsOf(gate), ['내려간다', '올라간다', '가방 보기']);
  const beyond = pick(gate, '내려간다');
  assert.equal(viewOf(real, beyond).header.place, '문 너머');
  assert.ok(beyond.at.shop.stock.length >= 3, 'the zone-8 shop is not empty');
  const out = pick(beyond, '떠난다');
  assert.equal(out.floor, 71);
  assert.ok(real.paths.filter(p => p.zones.includes(8)).some(p => p.id === out.path || viewOf(real, out).choices.some(c => c.label.includes(p.name))), 'the zone-8 fork or path');
});

test('floor 90 gate leads down to zone 10, and waypoint 80 starts at 81', () => {
  const after = pick(realAt('gate-throne-stair', { floor: 90, flags: ['names-true-name'] }), '이름을 읽어 준');
  const gate = pick(after, '문을 넘는다');
  assert.deepEqual([gate.at.gate, gate.gate], [true, 90]);
  assert.deepEqual(labelsOf(gate), ['내려간다', '올라간다', '가방 보기']);
  const start = beginDescent(real, startRun(real, { seed: 8, unlockedClassIds: ['exiled-knight'], waypoint: 80 }), 'exiled-knight');
  assert.deepEqual(start.at.start, [1, 71, 81]); // 표석 80에서 81층부터 시작할 수 있다
});

test('waypoint 90 starts at floor 91', () => {
  const start = beginDescent(real, startRun(real, { seed: 8, unlockedClassIds: ['exiled-knight'], waypoint: 90 }), 'exiled-knight');
  assert.deepEqual(start.at.start, [1, 81, 91]);
  let beyond = choose(real, start, '3');
  while (beyond.at.levelUp) beyond = choose(real, beyond, '1'); // 표석 레벨만큼 쌓인 레벨업을 먼저 넘긴다
  assert.deepEqual([beyond.start, beyond.gate, beyond.floor, viewOf(real, beyond).header.place], [91, 90, 90, '문 너머']);
  const out = pick(beyond, '떠난다');
  assert.equal(out.floor, 91);
  assert.ok(real.paths.filter(p => p.zones.includes(10)).some(p => p.id === out.path || viewOf(real, out).choices.some(c => c.label.includes(p.name))), 'the zone-10 fork or path');
});

test('floor 100 has no gate choice', () => {
  const boss = descend(real, { ...realAt('boss-ender'), floor: 99, usedEvents: [], at: {} }, createRng(1)); // 100층의 문 자리는 보스 사건이다
  assert.equal(boss.at.event, 'boss-ender');
  assert.ok(!labelsOf(boss).includes('올라간다') && !labelsOf(boss).includes('내려간다'));
  const ending = realAt('boss-ender', { floor: 100, at: { event: 'boss-ender', step: 'end' } });
  assert.ok(!labelsOf(ending).includes('올라간다') && !labelsOf(ending).includes('내려간다'));
  const out = pick(ending, '끝낸다');
  assert.equal(out.ended.end, 'victory'); // 문 선택 없이 승리로 끝난다
  assert.ok(!out.at || !out.at.gate);
});
