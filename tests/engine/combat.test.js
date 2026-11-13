const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { successChance } = require('../../src/engine/check');
const { startRun, beginDescent, viewOf, choose } = require('../../src/engine/run');
const { startCombat, combatChoices, combatTurn } = require('../../src/engine/combat');

const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
const rat = story.enemies['cave-rat']; // hp 5, defense 10, attack dc 11 dmg 2
const inFight = (over = {}, then = null) => {
  const base = beginDescent(story, startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword');
  return { ...startCombat(story, { ...base, ...over }, 'cave-rat', then, 'f2-rats-again') };
};
const always = { str: 100, agi: 0, per: 0, wil: 0 }; // attack always hits
const hit = { str: 0, agi: -20, per: 0, wil: 0 }; // enemy always hits
const dodge = { str: 0, agi: 100, per: 0, wil: 0 }; // enemy always misses
const whos = (r, from) => r.transcript.slice(from).map(e => e.who);

test('combat choices show chances', () => {
  const r = inFight();
  assert.equal(viewOf(story, r).header.place, story.events.find(e => e.id === 'f2-rats-again').title);
  const out = viewOf(story, r).choices;
  assert.deepEqual(out.map(c => [c.id, c.label]), [['1', '공격'], ['2', '방어'], ['3', '아이템'], ['4', '도망'], ['0', '가방 보기']]);
  const pct = (m, dc) => ({ success: successChance(m, dc), failure: 100 - successChance(m, dc) });
  assert.deepEqual(out[0].chance, pct(3, 10));
  assert.deepEqual(out[1].chance, pct(6, 11));
  assert.equal(out[2].chance, null);
  assert.deepEqual(out[3].chance, pct(1, 11));
  assert.deepEqual(combatChoices(story, { ...r, bag: ['short-sword'] }).map(c => c.label), ['공격', '방어', '도망']);
});

test('attack hit reduces enemy hp by 2 + weapon damage', () => {
  const r = inFight({ stats: always });
  const out = combatTurn(story, r, 'attack');
  assert.equal(out.at.combat.hp, 5 - 3);
  assert.deepEqual(whos(out, r.transcript.length).slice(0, 3), ['me', 'roll', 'gm']);
  assert.notEqual(out.rng, r.rng);
});

test('defend adds 5 to dodge', () => {
  const r = inFight({ stats: { str: 0, agi: -5, per: 0, wil: 0 } }); // dodge dc 11
  const rollOf = out => out.transcript.slice(r.transcript.length).find(e => e.who === 'roll').text;
  for (let s = 1; s <= 30; s++) {
    const x = { ...r, rng: s };
    assert.match(rollOf(combatTurn(story, x, 'defend')), / [+] 0 = /); // -5 + 5
    assert.match(rollOf(combatTurn(story, x, 'flee')), / - 5 = /);
  }
});

test('item menu is free, item heals up to maxHp and removes item', () => {
  const r = inFight({ hp: 20, stats: dodge });
  const menu = choose(story, r, '3');
  assert.equal(menu.at.combat.itemMenu, true);
  assert.equal(menu.hp, 20);
  assert.deepEqual(viewOf(story, menu).choices.map(c => c.label), ['물약', '돌아간다', '가방 보기']);
  const back = choose(story, menu, '2');
  assert.equal(back.at.combat.itemMenu, false);
  assert.equal(whos(back, menu.transcript.length).join(), 'me');
  const out = choose(story, menu, '1');
  assert.equal(out.hp, 22);
  assert.ok(!out.bag.includes('potion'));
  assert.equal(out.at.combat.itemMenu, false);
  assert.match(out.transcript.at(-1).text, /피했다/);
});

test('flee success ends event', () => {
  const r = inFight({ stats: dodge });
  const out = combatTurn(story, r, 'flee');
  assert.ok(!out.at.combat);
  assert.equal(out.transcript.at(-1).who, 'gm');
  assert.equal(out.eventsOnFloor, r.eventsOnFloor + 1);
  assert.notDeepEqual(out.at, { event: 'f2-rats-again', step: 'a' });
});

test('flee failure lets the enemy act', () => {
  const r = inFight({ stats: hit });
  const out = combatTurn(story, r, 'flee');
  assert.ok(out.at.combat);
  assert.equal(out.hp, r.hp - 2);
});

test('enemy defeat moves to then', () => {
  const r = inFight({ stats: always }, 'after');
  const weak = { ...r, at: { combat: { ...r.at.combat, hp: 1 } } };
  const out = combatTurn(story, weak, 'attack');
  assert.deepEqual(out.at, { event: 'f2-rats-again', step: 'after' });
  assert.equal(out.hp, r.hp);
  assert.match(out.transcript.at(-2).text, /쓰러졌다/);
  const done = combatTurn(story, { ...weak, at: { combat: { ...weak.at.combat, then: null } } }, 'attack');
  assert.equal(done.eventsOnFloor, 1);
});

test('death in combat ends run', () => {
  const out = combatTurn(story, inFight({ stats: hit, hp: 2 }), 'defend');
  assert.equal(out.ended.end, 'death');
  assert.equal(out.at.done, true);
});

test('combat does not mutate input and ignores unknown choice', () => {
  const r = inFight({ stats: always }); const copy = JSON.stringify(r);
  choose(story, r, '1'); assert.equal(JSON.stringify(r), copy);
  assert.equal(choose(story, r, '9'), r);
  assert.equal(choose(story, r, '0').at, r.at);
});

test('a combat link without then resumes after a mid-combat save', () => {
  const { resumeRun } = require('../../src/engine/run');
  const r = startCombat(story, beginDescent(story, startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword'), 'cave-rat', undefined, 'f1-rats');
  assert.equal(r.at.combat.then, null);
  assert.deepEqual(resumeRun(story, JSON.parse(JSON.stringify(r))), r);
});

test('enemy dodge line keeps the possessive particle', () => {
  const r = inFight({ stats: dodge });
  const out = combatTurn(story, r, 'defend');
  assert.equal(out.transcript.at(-1).text, '굴쥐 떼의 공격을 피했다.');
});

test('bestWeapon weighs the stat modifier, not damage alone', () => {
  const { bestWeapon } = require('../../src/engine/run');
  const s = structuredClone(story);
  s.items.maul = { id: 'maul', name: '대형 망치', kind: 'weapon', damage: 2, stat: 'str' };
  const run = { bag: ['maul', 'dagger'], stats: { str: -1, agi: 3, per: 0, wil: 0 } };
  assert.equal(bestWeapon(s, run).id, 'dagger');
  assert.equal(bestWeapon(s, { ...run, stats: { str: 3, agi: 0, per: 0, wil: 0 } }).id, 'maul');
  // tie on total: the higher damage wins
  assert.equal(bestWeapon(s, { ...run, stats: { str: 0, agi: 1, per: 0, wil: 0 } }).id, 'maul');
});
