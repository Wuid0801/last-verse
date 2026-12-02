const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { createRng } = require('../../src/engine/rng');
const { startRun, beginDescent, viewOf, drawEvent, choose, useItem } = require('../../src/engine/run');

const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
const fresh = (seed = 1) => startRun(story, { seed, unlockedClassIds: ['sellsword'] });
const afterPick = (seed = 1) => choose(story, fresh(seed), '1');
const inEvent = (eventId, over = {}) => {
  const ev = story.events.find(e => e.id === eventId);
  return { ...beginDescent(story, fresh(), 'sellsword'), at: { event: eventId, step: ev.start }, ...over };
};
const whos = (run, from) => run.transcript.slice(from).map(e => e.who);
const hopeless = { str: 0, agi: -20, per: 0, wil: 0 }; // every check fails

test('class pick starts the descent', () => {
  const r = afterPick();
  assert.deepEqual([r.classId, r.floor, r.themeItemKept], ['sellsword', 1, true]);
  assert.equal(r.transcript.at(-1).who, 'gm');
});

test('ignores unknown choice id', () => {
  const r = afterPick(); assert.equal(choose(story, r, '9'), r);
  assert.equal(choose(story, r, 'x'), r);
});

test('does not mutate its input', () => {
  const r = inEvent('f1-bone-pile'); const copy = JSON.stringify(r);
  choose(story, r, '1'); assert.equal(JSON.stringify(r), copy);
});

test('check writes me, roll, gm lines in order', () => {
  const r = inEvent('f2-broken-bridge', { floor: 12 });
  const n = r.transcript.length;
  const out = choose(story, r, '1');
  assert.deepEqual(whos(out, n).slice(0, 3), ['me', 'roll', 'gm']);
  assert.notEqual(out.rng, r.rng);
});

test('same seed and same choices reproduce the same transcript', () => {
  const play = () => { let r = afterPick(5); for (let i = 0; i < 6; i++) {
    const ids = viewOf(story, r).choices.map(c => c.id).filter(id => id !== '0');
    const n = choose(story, r, ids.at(-1)); // last choice is a retreat, so no combat (Task 6) is entered
    assert.notEqual(n, r); r = n;
  } return r; };
  const a = play();
  assert.deepEqual(a, play());
  assert.ok(a.floor > 1);
});

test('effects clamp hp to max, keep gold >= 0, track flags', () => {
  const r = choose(story, inEvent('f2-shrine', { floor: 12, hp: 21 }), '1');
  assert.equal(r.hp, 22);
  assert.ok(r.flags.includes('prayed'));
  assert.equal(choose(story, inEvent('f1-rusty-door', { gold: 0, stats: hopeless }), '1').gold, 0);
});

test('flags gate later events', () => {
  const pool = r => { const rng = createRng(3); return new Set(Array.from({ length: 100 }, () => drawEvent(story, { ...r, floor: 21 }, rng).id)); };
  const run = inEvent('f2-shrine', { floor: 12 });
  assert.ok(!pool(run).has('f3-collapsed-hall'));
  assert.ok(pool(choose(story, run, '1')).has('f3-collapsed-hall'));
});

test('removeItem removes the held item', () => {
  const r = inEvent('f1-rusty-door', { bag: ['lockpick'], stats: hopeless });
  assert.deepEqual(choose(story, r, '1').bag, []);
});

test('bag full asks what to drop, then continues to stored next', () => {
  const bag = ['short-sword', 'dagger', 'potion', 'potion', 'lockpick', 'potion'];
  const r = choose(story, inEvent('f1-bone-pile', { bag }), '1');
  assert.equal(r.at.drop.item, 'potion');
  assert.equal(r.transcript.at(-1).text, '가방이 가득 찼다. 무엇을 버릴까?');
  const labels = viewOf(story, r).choices.map(c => c.label);
  assert.equal(labels[0], '버린다: 짧은 검');
  assert.equal(labels[6], '물약을 두고 간다');
  const dropped = choose(story, r, '1');
  assert.equal(dropped.bag.length, 6); assert.ok(!dropped.bag.includes('short-sword'));
  assert.ok(dropped.at.event && !dropped.at.drop); // 사건이 끝나 길의 다음 사건으로 간다
  assert.deepEqual(choose(story, r, '7').bag, bag);
});

test('each event ends one floor; the rest shop sits on floor 5', () => {
  const shop = choose(story, inEvent('f1-dripping-hall', { floor: 4 }), '2');
  assert.ok(shop.at.shop);
  assert.equal(shop.floor, 5);
  const leave = viewOf(story, shop).choices.find(c => c.label === '떠난다').id;
  const out = choose(story, shop, leave);
  assert.equal(out.floor, 6);
  assert.ok(out.transcript.some(e => e.who === 'sys' && e.text === '— 지하 6층 —'));
  assert.equal(out.transcript.at(-1).who, 'gm');
  const mid = choose(story, inEvent('f1-dripping-hall', { floor: 2 }), '1');
  assert.equal(mid.floor, 3);
});

test('hp <= 0 ends run with death', () => {
  const out = choose(story, inEvent('f2-broken-bridge', { floor: 12, hp: 1, stats: hopeless }), '1');
  assert.equal(out.ended.end, 'death');
  assert.deepEqual(out.at, { done: true });
});

// 맨 밑 구역의 문: 사건이 끝나면 올라가는 길뿐이고, 고르면 판이 귀환으로 끝난다.
const endedRun = () => choose(story, choose(story, inEvent('f5-last-stair', { floor: 50 }), '1'), '1');

test('the deepest gate ends the run with escape, only by going up', () => {
  const gate = choose(story, inEvent('f5-last-stair', { floor: 50 }), '1');
  assert.deepEqual([gate.ended, !!gate.at.gate, gate.gate], [null, true, 50]);
  assert.equal(endedRun().ended.end, 'escape');
  const next = choose(story, inEvent('f5-hollow-voice', { floor: 49 }), '2'); // 물러선다
  assert.equal(next.at.event, 'f5-last-stair'); // 49층 다음은 문
});

test('bag key adds nothing to the chat', () => {
  const r = inEvent('f1-dripping-hall');
  assert.equal(choose(story, r, '0'), r);
});

test('sheet lists class, stats, hp, gold, theme object and bag', () => {
  const r = inEvent('f1-dripping-hall', { gold: 12, hp: 18 });
  assert.deepEqual(viewOf(story, r).sheet, {
    className: '용병', level: 1, xp: 0, xpToNext: require('../../src/engine/growth').XP_TO_NEXT[1],
    stats: [{ name: '힘', value: 3 }, { name: '민첩', value: 1 }, { name: '감지', value: 0 }, { name: '의지', value: 0 }],
    combat: { hit: 3, damage: [2, 6], evade: 1, crit: 20, resist: 0, armor: 0 }, // 기본 피해 2 + 1 + ⌊3÷2⌋ = 4
    hp: 18, maxHp: 22, gold: 12, theme: '등불', bagSize: 6,
    bag: [
      { name: '짧은 검', note: '피해 3 · 힘', using: true, usable: false, blocked: '' },
      { name: '물약', note: '체력 +6', using: false, usable: true, blocked: '' },
    ],
  });
  assert.equal(viewOf(story, { ...r, themeItemKept: false }).sheet.theme, null);
});

test('a healing item is used from the bag outside a fight, up to max hp, without a turn passing', () => {
  const r = inEvent('f1-dripping-hall', { hp: 18 }); // 가방: 짧은 검, 물약(+6)
  const out = useItem(story, r, 1);
  assert.deepEqual([out.hp, out.bag, out.at, out.rng], [22, ['short-sword'], r.at, r.rng]);
  assert.deepEqual(out.transcript.slice(r.transcript.length), [{ who: 'sys', text: '물약을 썼다. 체력 +4' }]);
  assert.deepEqual(r.bag, ['short-sword', 'potion']); // 입력은 그대로
  assert.equal(viewOf(story, out).sheet.bag.some(i => i.usable), false);
});

test('an item cannot be used at full health, from a weapon or empty slot, in a fight or after the end', () => {
  const r = inEvent('f1-dripping-hall', { hp: 18 });
  const full = { ...r, hp: 22 };
  const fight = { ...r, at: { combat: { enemy: story.enemies['cave-rat'], hp: 5, then: null, event: 'f1-dripping-hall', itemMenu: false, foeStatus: {}, meStatus: {} } } };
  const over = { ...r, ended: { end: 'giveup', first: 'a', last: 'b' }, at: { done: true } };
  assert.equal(useItem(story, full, 1), full);
  assert.equal(useItem(story, r, 0), r); // 무기
  for (const n of [5, -1, 1.5, NaN]) assert.equal(useItem(story, r, n), r);
  assert.equal(useItem(story, fight, 1), fight);
  assert.equal(useItem(story, over, 1), over);
  assert.equal(viewOf(story, fight).sheet.bag[1].usable, false);
  // 못 쓰는 이유는 팝업에 보여 준다
  assert.equal(viewOf(story, full).sheet.bag[1].blocked, '체력이 가득하다');
  assert.equal(viewOf(story, fight).sheet.bag[1].blocked, '싸움 중에는 전투의 아이템으로 쓴다');
  assert.equal(viewOf(story, full).sheet.bag[0].blocked, ''); // 무기에는 아무 말도 없다
});

test('no sheet before the class pick or after the run ends', () => {
  assert.equal(viewOf(story, fresh()).sheet, null);
  assert.equal(viewOf(story, endedRun()).sheet, null);
});

test('combat next enters combat with lastFoe set', () => {
  const out = choose(story, inEvent('f1-rats'), '1');
  assert.deepEqual(out.at.combat, { enemy: story.enemies['cave-rat'], hp: 5, then: null, event: 'f1-rats', itemMenu: false, firstTurn: true, foeStatus: {}, meStatus: {}, cooldown: 0, aim: 0, heavy: null, phase: 0, rest: false });
  assert.equal(out.lastFoe, 'cave-rat');
  assert.equal(out.transcript.at(-1).text, '굴쥐 떼가 앞을 막는다.');
});

test('ended run is returned as is', () => {
  const r = endedRun();
  assert.equal(choose(story, r, '1'), r);
});

test('requires.gold hides a choice until the run holds that much gold', () => {
  const s = structuredClone(story);
  s.events.find(e => e.id === 'f1-dripping-hall').steps.a.choices[0].requires = { gold: 3 };
  const labelsAt = gold => viewOf(s, { ...inEvent('f1-dripping-hall'), gold }).choices.map(c => c.label);
  assert.ok(!labelsAt(2).includes('벽을 짚고 걷는다'));
  assert.ok(labelsAt(3).includes('벽을 짚고 걷는다'));
});

test('requires.stats hides a choice at modifier N-1 and shows it at N', () => {
  const s = structuredClone(story);
  s.events.find(e => e.id === 'f1-dripping-hall').steps.a.choices[0].requires = { stats: { per: 2 } };
  const labelsAt = per => viewOf(s, { ...inEvent('f1-dripping-hall'), stats: { str: 0, agi: 0, per, wil: 0 } }).choices.map(c => c.label);
  assert.ok(!labelsAt(1).includes('벽을 짚고 걷는다'));
  assert.ok(labelsAt(2).includes('벽을 짚고 걷는다'));
});

test('header: ended run has no place and hp never below 0; drop state names its event', () => {
  const dead = choose(story, inEvent('f2-broken-bridge', { floor: 12, hp: 1, stats: hopeless }), '1');
  assert.equal(dead.ended.end, 'death');
  const h = viewOf(story, { ...dead, hp: -3 }).header;
  assert.deepEqual([h.place, h.hp], ['', 0]);
  const bag = ['short-sword', 'dagger', 'potion', 'potion', 'lockpick', 'potion'];
  const drop = choose(story, inEvent('f1-bone-pile', { bag }), '1');
  assert.equal(viewOf(story, drop).header.place, story.events.find(e => e.id === 'f1-bone-pile').title);
});

test('fromTop choices are hidden for a deep start and open for a run from floor 1', () => {
  const s = structuredClone(story);
  const ev = s.events.find(e => e.id === 'f1-dripping-hall');
  ev.steps[ev.start].choices.push({ label: '처음부터 온 자의 길', requires: { fromTop: true }, outcome: { text: 'x', next: null } });
  const at = over => ({ ...beginDescent(s, fresh(), 'sellsword'), usedEvents: [ev.id], path: ev.path, at: { event: ev.id, step: ev.start }, ...over });
  const labels = r => viewOf(s, r).choices.map(c => c.label);
  assert.ok(labels(at({ start: 1 })).includes('처음부터 온 자의 길'));
  assert.ok(!labels(at({ start: 21 })).includes('처음부터 온 자의 길'));
  assert.ok(!viewOf(s, at({ start: 21 })).locked.some(c => c.label === '처음부터 온 자의 길'));
});

test('victory ends the run with a victory ending and record', () => {
  const r = choose(story, inEvent('f10-boss-test', { floor: 100 }), '1');
  assert.deepEqual([r.ended.end, r.at, r.flags.includes('boss-ended')], ['victory', { done: true }, true]);
  assert.equal(r.ended.last, '등불이 끝까지 타올랐다. 어둠은 더 없었다.');
  assert.ok(r.ended.epilogue.includes('그날 끝은 끝났다.'));
  const { records } = require('../../src/engine/records').finalizeRecord([], r, new Date(0));
  assert.equal(records[0].end, 'victory');
});

test('anyFlags and themeKept choices are hidden when unmet', () => {
  const boss = over => inEvent('f10-boss-test', { floor: 100, ...over });
  const labels = r => viewOf(story, r).choices.map(c => c.label);
  assert.deepEqual(labels(boss()), ['끝낸다', '지켜 온 것을 내민다', '가방 보기']);
  assert.ok(labels(boss({ flags: ['prayed'] })).includes('봉인한다'));
  assert.ok(!labels(boss({ flags: ['prayed'], start: 11 })).includes('봉인한다')); // fromTop도 같이 요구한다
  assert.ok(!labels(boss({ themeItemKept: false })).includes('지켜 온 것을 내민다'));
  assert.deepEqual(viewOf(story, boss({ themeItemKept: false, start: 11 })).locked, []);
});
