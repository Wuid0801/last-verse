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
  assert.ok(out.transcript.some(l => /쓰러졌다/.test(l.text)));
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

test('enemy dodge line keeps the possessive particle, and a defended dodge counters for 2', () => {
  const r = inFight({ stats: dodge });
  const out = combatTurn(story, r, 'defend');
  assert.equal(out.transcript.at(-2).text, '굴쥐 떼의 공격을 피했다.');
  assert.equal(out.transcript.at(-1).text, '빈틈을 찌른다. 2 피해.');
  assert.equal(out.at.combat.hp, 5 - 2);
  assert.equal(out.hp, r.hp);
});

test('a dodge without defending does not counter', () => {
  const out = combatTurn(story, inFight({ stats: dodge }), 'attack'); // 힘 0: 맞히면 3 피해, 빗나가면 0
  assert.equal(out.transcript.at(-1).text, '굴쥐 떼의 공격을 피했다.');
  assert.ok([5, 2].includes(out.at.combat.hp), `enemy hp ${out.at.combat.hp}`);
});

test('a counter that drops the enemy ends the fight like a kill', () => {
  const r = inFight({ stats: dodge }, 'after');
  const weak = { ...r, at: { combat: { ...r.at.combat, hp: 2 } } };
  const out = combatTurn(story, weak, 'defend');
  assert.deepEqual(out.at, { event: 'f2-rats-again', step: 'after' });
  assert.ok(out.transcript.some(l => /쓰러졌다/.test(l.text)));
});

test('the view shows the enemy health in a fight, and the defend choice says what it does', () => {
  const r = inFight({ stats: always });
  assert.deepEqual(viewOf(story, r).foe, { name: '굴쥐 떼', hp: 5, maxHp: 5 });
  assert.deepEqual(viewOf(story, combatTurn(story, r, 'attack')).foe, { name: '굴쥐 떼', hp: 2, maxHp: 5 });
  assert.equal(viewOf(story, r).choices[1].note, '피하면 반격 2 피해');
  assert.equal(viewOf(story, beginDescent(story, startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword')).foe, null);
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

const sharp = { str: 0, agi: 0, per: 3, wil: 0 }; // 감지 +3

test('perception joins the first attack only, and not twice for a perception weapon', () => {
  const r = inFight({ stats: sharp });
  assert.deepEqual(combatChoices(story, r)[0].chance, { success: successChance(0 + 3, 10), failure: 100 - successChance(3, 10) });
  const s = structuredClone(story);
  s.items.bow = { id: 'bow', name: '뼈 활', kind: 'weapon', damage: 1, stat: 'per', price: 5 };
  const archer = startCombat(s, { ...inFight({ stats: sharp }), bag: ['bow'] }, 'cave-rat', null, 'f2-rats-again');
  assert.equal(combatChoices(s, archer)[0].chance.success, successChance(3, 10)); // 감지 무기: 감지 +3 한 번만
});

test('the first-turn bonus ends after one turn but not after opening the item menu', () => {
  const r = inFight({ stats: sharp, hp: 22 });
  const menu = combatTurn(story, r, 'item');
  assert.equal(menu.at.combat.firstTurn, true);
  const after = combatTurn(story, { ...r, stats: { ...sharp, agi: 100 } }, 'defend'); // 반드시 피한다
  assert.equal(after.at.combat.firstTurn, false);
  assert.equal(combatChoices(story, after)[0].chance.success, successChance(0, 10));
});

test('armor cuts enemy damage to a minimum of 1', () => {
  const s = structuredClone(story);
  s.items.vest = { id: 'vest', name: '가죽 덧옷', kind: 'armor', armor: 1, price: 5 };
  s.items.plate = { id: 'plate', name: '쇠 비늘옷', kind: 'armor', armor: 3, price: 9 };
  const hitBy = bag => {
    const r = startCombat(s, { ...inFight({ stats: hit }), bag: ['short-sword', ...bag] }, 'cave-rat', null, 'f2-rats-again');
    return r.hp - combatTurn(s, r, 'defend').hp; // 굴쥐 떼 피해 2, hit 능력치는 반드시 맞는다
  };
  assert.deepEqual([hitBy([]), hitBy(['vest']), hitBy(['vest', 'plate'])], [2, 1, 1]);
});

test('armor does not soften event damage or my counter', () => {
  const s = structuredClone(story);
  s.items.plate = { id: 'plate', name: '쇠 비늘옷', kind: 'armor', armor: 3, price: 9 };
  const counter = combatTurn(s, startCombat(s, { ...inFight({ stats: dodge }), bag: ['plate'] }, 'cave-rat', null, 'f2-rats-again'), 'defend');
  assert.equal(counter.at.combat.hp, 5 - 2); // 반격은 그대로 2
});

test('a kill by attack or by counter gives the enemy xp and gold once', () => {
  const byAttack = combatTurn(story, { ...inFight({ stats: always, gold: 1 }), at: { combat: { ...inFight().at.combat, hp: 1 } } }, 'attack');
  assert.deepEqual([byAttack.gold, byAttack.xp], [1 + rat.gold, rat.xp]); // 굴쥐 떼 경험치 3은 첫 레벨(10)에 못 미친다
  assert.ok(byAttack.transcript.some(l => l.who === 'sys' && l.text === `경험치 +${rat.xp} · 금화 +${rat.gold}`));
  const byCounter = combatTurn(story, { ...inFight({ stats: dodge, gold: 0 }), at: { combat: { ...inFight().at.combat, hp: 2 } } }, 'defend');
  assert.equal(byCounter.gold, rat.gold);
  assert.equal(byCounter.transcript.filter(l => l.who === 'sys' && l.text.startsWith('경험치')).length, 1);
});

test('the sheet marks the worn armor', () => {
  const s = structuredClone(story);
  s.items.vest = { id: 'vest', name: '가죽 덧옷', kind: 'armor', armor: 1, price: 5 };
  s.items.plate = { id: 'plate', name: '쇠 비늘옷', kind: 'armor', armor: 3, price: 9 };
  const bag = viewOf(s, { ...inFight(), bag: ['vest', 'plate'] }).sheet.bag;
  assert.deepEqual(bag.map(i => [i.name, i.note, i.using]), [['가죽 덧옷', '받는 피해 -1', false], ['쇠 비늘옷', '받는 피해 -3', true]]);
});
