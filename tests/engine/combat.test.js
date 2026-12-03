const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { successChance } = require('../../src/engine/check');
const { startRun, beginDescent, viewOf, choose } = require('../../src/engine/run');
const { startCombat, combatChoices, combatTurn, tierOf, dodgeTierOf, damageFor, attackOf } = require('../../src/engine/combat');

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
  assert.deepEqual(out.map(c => [c.id, c.label]), [['1', '공격'], ['2', '강타'], ['3', '방패 밀치기'], ['4', '방어'], ['5', '아이템'], ['6', '도망'], ['0', '가방 보기']]);
  const pct = (m, dc) => ({ success: successChance(m, dc), failure: 100 - successChance(m, dc) });
  assert.deepEqual(out[0].chance, pct(3, 10));
  assert.deepEqual(out[1].chance, pct(-1, 10)); // 강타: 명중 -4
  assert.deepEqual(out[2].chance, pct(5, 10)); // 방패 밀치기: 명중 +2
  assert.deepEqual(out[3].chance, pct(6, 11));
  assert.equal(out[4].chance, null);
  assert.deepEqual(out[5].chance, pct(1, 11));
  assert.deepEqual(combatChoices(story, { ...r, bag: ['short-sword'] }).map(c => c.label), ['공격', '강타', '방패 밀치기', '방어', '도망']);
});

test('a noFlee foe offers no 도망', () => {
  const r = inFight();
  const keeper = { ...r, at: { combat: { ...r.at.combat, enemy: { ...rat, noFlee: true } } } };
  assert.ok(combatChoices(story, keeper).every(c => c.action !== 'flee'));
  assert.ok(combatChoices(story, r).some(c => c.action === 'flee'));
});

test('a fight started from a gate event offers no 도망, even against an ordinary foe', () => {
  const gateId = story.events.find(e => e.gate).id;
  const r = inFight();
  const inGate = { ...r, at: { combat: { ...r.at.combat, event: gateId } } };
  assert.ok(!rat.noFlee);
  assert.ok(combatChoices(story, inGate).every(c => c.action !== 'flee'));
  assert.ok(combatChoices(story, r).some(c => c.action === 'flee')); // 일반 사건에서는 그대로
});

test('an attack that hits reduces enemy hp and logs me, roll, result', () => {
  const r = inFight({ stats: always });
  const out = combatTurn(story, r, 'attack');
  assert.ok(!out.at.combat || out.at.combat.hp < 5); // 힘 100: 기본 피해가 커서 쓰러뜨린다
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
  const menu = choose(story, r, '5');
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
  assert.equal(out.floor, r.floor + 1); // 사건이 끝나 다음 층으로
  assert.notDeepEqual(out.at, { event: 'f2-rats-again', step: 'a' });
});

test('flee failure lets the enemy act', () => {
  const r = inFight({ stats: hit, rng: 5 }); // 시드 5: 도망 눈 14(실패), 적 눈 16 → 크게 못 피함 ×1.5
  const out = combatTurn(story, r, 'flee');
  assert.ok(out.at.combat);
  assert.equal(out.hp, r.hp - damageFor('deep', 2));
});

test('enemy defeat moves to then', () => {
  const r = inFight({ stats: always }, 'after');
  const weak = { ...r, at: { combat: { ...r.at.combat, hp: 1 } } };
  const out = combatTurn(story, weak, 'attack');
  assert.deepEqual(out.at, { event: 'f2-rats-again', step: 'after' });
  assert.equal(out.hp, r.hp);
  assert.ok(out.transcript.some(l => /쓰러졌다/.test(l.text)));
  const done = combatTurn(story, { ...weak, at: { combat: { ...weak.at.combat, then: null } } }, 'attack');
  assert.equal(done.floor, 2);
});

test('death in combat ends run', () => {
  const out = combatTurn(story, inFight({ stats: hit, hp: 2, rng: 5 }), 'defend');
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
  const out = combatTurn(story, inFight({ stats: dodge, rng: 5 }), 'attack'); // 힘 0, 짧은 검: 맞히면 스침~치명타 2~6 피해, 빗나가면 0
  assert.equal(out.transcript.at(-1).text, '굴쥐 떼의 공격을 피했다.');
  assert.ok(out.at.combat.hp <= 5, `enemy hp ${out.at.combat.hp}`);
});

test('a counter that drops the enemy ends the fight like a kill', () => {
  const r = inFight({ stats: dodge }, 'after');
  const weak = { ...r, at: { combat: { ...r.at.combat, hp: 2 } } };
  const out = combatTurn(story, weak, 'defend');
  assert.deepEqual(out.at, { event: 'f2-rats-again', step: 'after' });
  assert.ok(out.transcript.some(l => /쓰러졌다/.test(l.text)));
});

test('the view shows the enemy health in a fight, and the defend choice says what it does', () => {
  const r = inFight();
  assert.deepEqual(viewOf(story, r).foe, { name: '굴쥐 떼', hp: 5, maxHp: 5, statuses: [] });
  const hurt = { ...r, at: { combat: { ...r.at.combat, hp: 1000 } } };
  const after = viewOf(story, combatTurn(story, { ...hurt, stats: always }, 'attack')).foe;
  assert.ok(after.hp < 1000 && after.maxHp === 5); // 힘 100: 눈 1이 아니면 반드시 깎인다
  assert.equal(viewOf(story, r).choices[0].note, '명중 70% · 피해 2~6'); // 기본 피해 4: 스침 2, 깊이 6
  assert.equal(viewOf(story, r).choices[3].note, '피하면 반격 2 피해');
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
    const r = startCombat(s, { ...inFight({ stats: hit, rng: 5 }), bag: ['short-sword', ...bag] }, 'cave-rat', null, 'f2-rats-again');
    return r.hp - combatTurn(s, r, 'defend').hp; // 굴쥐 떼 피해 2, 시드 5의 적 눈 14: 크게 못 피해 ×1.5 = 3
  };
  assert.deepEqual([hitBy([]), hitBy(['vest']), hitBy(['vest', 'plate'])], [3, 2, 1]);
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

const rollOf = (out, from) => out.transcript.slice(from).find(e => e.who === 'roll').text;
const parsed = text => { const m = text.match(/⬢ (\d+) [+-] \d+ = (-?\d+) · 목표 (\d+)/); return { roll: +m[1], total: +m[2], dc: +m[3] }; };

test('tierOf: by margin, natural 1 misses, the crit range always hits', () => {
  const t = (roll, total, dc, critMin) => tierOf({ roll, total, dc }, critMin);
  assert.deepEqual([0, 2, 3, 7, 8].map(d => t(10, 10 + d, 10, 20)), ['graze', 'graze', 'normal', 'normal', 'deep']);
  assert.equal(t(10, 9, 10, 20), 'miss');
  assert.equal(t(1, 99, 10, 20), 'miss');
  assert.equal(t(20, 0, 10, 20), 'crit');
  assert.equal(t(19, 0, 10, 20), 'miss');
  assert.equal(t(19, 0, 10, 19), 'crit');
  assert.equal(t(18, 0, 10, 18), 'crit');
});

test('critMin widens with perception: 4 -> 19, 8 -> 18', () => {
  const crit = per => attackOf(story, inFight({ stats: { str: 0, agi: 0, per, wil: 0 } })).critMin;
  assert.deepEqual([0, 3, 4, 8].map(crit), [20, 20, 19, 18]);
});

test('dodgeTierOf: dodge at or above the target, miss margin sets the tier, 20 dodges, 1 is a crit', () => {
  const t = (roll, total, dc) => dodgeTierOf({ roll, total, dc });
  assert.equal(t(10, 11, 11), 'dodge');
  assert.deepEqual([10, 8, 7, 3, 2].map(total => t(10, total, 11)), ['graze', 'graze', 'normal', 'normal', 'deep']); // 목표 − 합계 − 1 = 0, 2, 3, 7, 8
  assert.equal(t(20, -50, 11), 'dodge');
  assert.equal(t(1, 99, 11), 'crit');
});

test('damageFor rounds up, is at least 1, and is 0 for a miss or dodge', () => {
  assert.deepEqual(['graze', 'normal', 'deep', 'crit'].map(x => damageFor(x, 5)), [3, 5, 8, 10]);
  assert.deepEqual(['graze', 'deep'].map(x => damageFor(x, 1)), [1, 2]);
  assert.deepEqual(['graze', 'normal'].map(x => damageFor(x, 0)), [1, 1]);
  assert.deepEqual([damageFor('miss', 5), damageFor('dodge', 5)], [0, 0]);
});

test('strength raises the base damage of any weapon', () => {
  const base = (str, bag) => attackOf(story, inFight({ stats: { str, agi: 5, per: 0, wil: 0 }, bag })).base;
  assert.equal(base(0, ['short-sword']), 3);
  assert.equal(base(3, ['short-sword']), 4);
  assert.equal(base(5, ['dagger']), 2 + 1 + 2); // 민첩 무기도 힘이 키운다(명중은 민첩)
});

test('the shown damage range matches the tiers', () => {
  const r = inFight();
  const { base } = attackOf(story, r);
  assert.equal(combatChoices(story, r)[0].note, `명중 70% · 피해 ${damageFor('graze', base)}~${damageFor('deep', base)}`);
});

test('every attack roll maps to the tier rule, damage and wording', () => {
  const seen = new Set();
  for (let s = 1; s <= 200; s++) {
    const r0 = inFight();
    const r = { ...r0, rng: s, at: { combat: { ...r0.at.combat, hp: 100 } } };
    const out = combatTurn(story, r, 'attack');
    const tier = tierOf(parsed(rollOf(out, r.transcript.length)), attackOf(story, r).critMin);
    seen.add(tier);
    assert.equal(100 - out.at.combat.hp, damageFor(tier, 4), `seed ${s} ${tier}`);
    const line = out.transcript[r.transcript.length + 2].text;
    const word = { miss: '빗나갔다.', graze: '스친다', normal: '벤다', deep: '깊이 벤다', crit: '치명타!' }[tier];
    assert.ok(line.includes(word), `${line} / ${tier}`);
  }
  assert.deepEqual([...seen].sort(), ['crit', 'deep', 'graze', 'miss', 'normal']);
});

test('enemy damage scales by tier, then armor is subtracted (min 1)', () => {
  const s = structuredClone(story);
  s.items.plate = { id: 'plate', name: '쇠 비늘옷', kind: 'armor', armor: 1, price: 9 };
  s.enemies['cave-rat'] = { ...rat, attack: { dc: 11, damage: 6 } };
  const seen = new Set();
  for (let seed = 1; seed <= 300; seed++) {
    const b = inFight({ stats: { str: 0, agi: 0, per: 0, wil: 0 }, bag: ['plate'], rng: seed });
    const r = startCombat(s, b, 'cave-rat', null, 'f2-rats-again');
    const out = combatTurn(s, r, 'flee');
    const rolls = out.transcript.slice(r.transcript.length).filter(e => e.who === 'roll');
    if (rolls.length < 2) continue; // 도망에 성공해 적이 움직이지 않았다
    const tier = dodgeTierOf(parsed(rolls[1].text));
    seen.add(tier);
    assert.equal(r.hp - out.hp, tier === 'dodge' ? 0 : Math.max(1, damageFor(tier, 6) - 1), `seed ${seed} ${tier}`);
  }
  assert.deepEqual([...seen].sort(), ['crit', 'deep', 'dodge', 'graze', 'normal']);
});

test('shown chances follow the real faces: nat 1 and crit range count, dodge is never 0 or 100', () => {
  const chanceOf = (stats, label) => combatChoices(story, inFight({ stats, bag: ['short-sword'] })).find(c => c.label === label).chance.success;
  assert.equal(chanceOf(always, '공격'), 95); // 눈 1은 빗나간다
  assert.ok(chanceOf({ str: -30, agi: 0, per: 8, wil: 0 }, '공격') >= 15); // 치명 범위 18~20은 맞는다
  for (const agi of [-50, 0, 100]) for (const label of ['방어', '도망']) {
    const p = chanceOf({ str: 0, agi, per: 0, wil: 0 }, label);
    assert.ok(p >= 5 && p <= 95, `${label} agi ${agi}: ${p}`);
  }
});

// 해독약·붕대, 무기 효과(설계 5.6)
const withItems = items => { const s = structuredClone(story); Object.assign(s.items, items); return s; };
const cures = withItems({
  antidote: { id: 'antidote', name: '해독약', kind: 'consumable', cure: 'poison', price: 4 },
  bandage: { id: 'bandage', name: '붕대', kind: 'consumable', cure: 'bleed', healPct: 25, price: 8 },
});
const sick = bag => { const r = inFight({ stats: dodge, bag, hp: 10 }); return { ...r, at: { combat: { ...r.at.combat, meStatus: { poison: 3, bleed: 3 } } } }; };

test('the antidote cures poison only; the bandage cures bleeding and heals a quarter of max hp', () => {
  const a = combatTurn(cures, sick(['antidote']), { item: 'antidote' });
  assert.equal(a.at.combat.meStatus.poison, undefined);
  assert.ok(a.at.combat.meStatus.bleed);
  assert.ok(a.transcript.some(e => e.text.includes('독이 풀린다')));
  const b = combatTurn(cures, sick(['bandage']), { item: 'bandage' });
  assert.equal(b.at.combat.meStatus.bleed, undefined);
  assert.ok(b.at.combat.meStatus.poison);
  assert.ok(b.transcript.some(e => e.text.includes(`체력 ${Math.ceil(b.maxHp / 4)} 회복`))); // 최대 체력의 25%, 올림
  assert.deepEqual(b.bag, []);
});

test('a cure with nothing to cure is not offered; the bandage (heals) always is', () => {
  const menu = r => combatChoices(cures, { ...r, at: { combat: { ...r.at.combat, itemMenu: true } } }).map(c => c.label);
  const clean = inFight({ stats: dodge, bag: ['antidote', 'bandage'], hp: 10 });
  assert.deepEqual(menu(clean), ['붕대', '돌아간다']);
  const poisoned = { ...clean, at: { combat: { ...clean.at.combat, meStatus: { poison: 2 } } } };
  assert.deepEqual(menu(poisoned), ['해독약', '붕대', '돌아간다']);
  const only = inFight({ stats: dodge, bag: ['antidote'], hp: 10 });
  assert.ok(!combatChoices(cures, only).some(c => c.label === '아이템')); // 쓸 약이 없으면 아이템 줄도 없다
});

test('bag popup evade matches the fight roll (slow -3), raw agi outside a fight', () => {
  const { viewOf: v } = require('../../src/engine/run');
  const r = inFight({ stats: { str: 0, agi: 5, per: 0, wil: 0 } });
  assert.equal(v(story, r).sheet.combat.evade, 5);
  const slowed = { ...r, at: { combat: { ...r.at.combat, meStatus: { slow: 2 } } } };
  assert.equal(v(story, slowed).sheet.combat.evade, 2);
});

test('cure items are combat-only outside a fight', () => {
  const { viewOf: v, useItem } = require('../../src/engine/run');
  const base = beginDescent(cures, startRun(cures, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword');
  const r = { ...base, hp: 5, bag: ['bandage'] };
  const bag = v(cures, r).sheet.bag[0];
  assert.deepEqual([bag.usable, bag.blocked, bag.note], [false, '싸움 중에만 쓴다', '출혈 멈춤 · 최대 체력의 25% 회복']);
  assert.equal(useItem(cures, r, 0), r);
});

test('a weapon onHit applies its status when the attack lands', () => {
  const s = withItems({ fang: { id: 'fang', name: '송곳니', kind: 'weapon', damage: 0, stat: 'str', price: 5, onHit: { status: 'bleed', turns: 3, chance: 100 } } });
  const r = { ...startCombat(s, { ...inFight({ stats: { str: 0, agi: 0, per: 0, wil: 0 }, bag: ['fang'] }) }, 'cave-rat', null, 'f2-rats-again') };
  let seen = null;
  for (let seed = 1; seed < 40 && !seen; seed++) {
    const out = combatTurn(s, { ...r, rng: seed }, 'attack');
    if (out.at.combat && out.at.combat.foeStatus.bleed) seen = out;
  }
  assert.ok(seen && seen.transcript.some(e => e.text.includes('출혈 3턴')));
});
