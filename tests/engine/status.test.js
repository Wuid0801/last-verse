const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { startRun, beginDescent, viewOf, resumeRun } = require('../../src/engine/run');
const { startCombat, combatChoices, combatTurn } = require('../../src/engine/combat');
const { STATUSES, applyStatus, resistChance, endOfRound } = require('../../src/engine/status');

const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
const inFight = (over = {}, c = {}) => {
  const base = beginDescent(story, startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword');
  const r = startCombat(story, { ...base, ...over }, 'cave-rat', null, 'f2-rats-again');
  return { ...r, at: { combat: { ...r.at.combat, ...c } } };
};
const lines = (out, from) => out.transcript.slice(from.transcript.length);
const dodge = { str: 0, agi: 100, per: 0, wil: 0 };
const plainStats = { str: 0, agi: 0, per: 0, wil: 0 };

test('status table, refill instead of stacking, and resist chance', () => {
  assert.deepEqual(Object.keys(STATUSES), ['poison', 'bleed', 'weak', 'slow', 'stun']);
  assert.deepEqual(applyStatus({ poison: 1, weak: 2 }, 'poison'), { poison: 3, weak: 2 });
  assert.deepEqual(applyStatus({}, 'stun'), { stun: 1 });
  assert.equal(resistChance(50, 3), 35);
  assert.equal(resistChance(50, 20), 10);
});

test('endOfRound: poison ignores acting, bleed needs an attack, durations drop, one combined line', () => {
  const c = { hp: 10, meStatus: { poison: 2 }, foeStatus: { bleed: 3, weak: 1 } };
  const a = endOfRound(c, 4, { me: false, foe: true });
  assert.deepEqual([a.combat.hp, a.meDamage, a.combat.meStatus, a.combat.foeStatus], [8, 2, { poison: 1 }, { bleed: 2 }]);
  assert.deepEqual(a.lines, ['독 −2 · 적 출혈 −2']);
  const b = endOfRound(c, 4, { me: false, foe: false });
  assert.deepEqual([b.combat.hp, b.lines], [10, ['독 −2']]);
  assert.deepEqual(endOfRound({ hp: 5, meStatus: {}, foeStatus: {} }, 1, { me: true, foe: true }).lines, []);
  assert.equal(endOfRound({ hp: 5, meStatus: { poison: 1 }, foeStatus: {} }, 9, { me: true, foe: true }).meDamage, 5); // 최대 5
});

test('poison by zone: 1, 3, 5 at zones 1, 5, 10', () => {
  const dmg = z => endOfRound({ hp: 50, meStatus: { poison: 1 }, foeStatus: {} }, z, { me: false, foe: false }).meDamage;
  assert.deepEqual([1, 5, 10].map(dmg), [1, 3, 5]);
});

test('poison hurts at round end through combatTurn and ticks down', () => {
  const r = inFight({ floor: 50, stats: dodge }, { hp: 50, meStatus: { poison: 3 } });
  const out = combatTurn(story, r, 'defend');
  assert.ok(lines(out, r).some(e => e.who === 'sys' && e.text === '독 −3'));
  assert.equal(out.at.combat.meStatus.poison, 2);
  assert.ok(out.hp <= r.hp - 3);
});

test('weak halves my damage, slow lowers my evasion and the enemy defense in the shown chances', () => {
  const r = inFight({ stats: { str: 100, agi: 0, per: 0, wil: 0 } }, { hp: 500, meStatus: { weak: 2 } });
  const dmg = 500 - combatTurn(story, r, 'attack').at.combat.hp;
  const strong = 500 - combatTurn(story, { ...r, at: { combat: { ...r.at.combat, meStatus: {} } } }, 'attack').at.combat.hp;
  assert.equal(dmg, Math.ceil(strong / 2));
  const pct = (run, label) => combatChoices(story, run).find(c => c.label === label).chance.success;
  const plain = inFight({ stats: plainStats });
  const slowMe = inFight({ stats: plainStats }, { meStatus: { slow: 2 } });
  const slowFoe = inFight({ stats: plainStats }, { foeStatus: { slow: 2 } });
  assert.equal(pct(slowMe, '도망'), pct(plain, '도망') - 15);
  assert.equal(pct(slowFoe, '공격'), pct(plain, '공격') + 15);
});

test('a stunned player gets one choice, then the enemy still acts and the stun is spent', () => {
  const r = inFight({ stats: dodge }, { hp: 50, meStatus: { stun: 1 } });
  assert.deepEqual(combatChoices(story, r).map(c => [c.label, c.action]), [['몸을 가누려 애쓴다', 'stunned']]);
  const out = combatTurn(story, r, 'stunned');
  assert.equal(out.at.combat.hp, 50);
  assert.deepEqual(out.at.combat.meStatus, {});
  assert.ok(lines(out, r).some(e => e.who === 'roll')); // 적의 차례는 돈다
});

test('a stunned enemy skips its turn once', () => {
  const r = inFight({ stats: { str: 0, agi: -20, per: 0, wil: 0 } }, { hp: 50, foeStatus: { stun: 1 } });
  const out = combatTurn(story, r, 'defend');
  assert.equal(out.hp, r.hp);
  assert.deepEqual(out.at.combat.foeStatus, {});
  assert.equal(lines(out, r).filter(e => e.who === 'roll').length, 0);
});

test('status damage at round end can end the fight either way', () => {
  const dying = inFight({ hp: 1, stats: dodge }, { hp: 50, meStatus: { poison: 2 } });
  assert.equal(combatTurn(story, dying, 'defend').ended.end, 'death');
  const foe = inFight({ stats: dodge, floor: 5 }, { hp: 3, foeStatus: { poison: 2 } });
  const won = combatTurn(story, foe, 'defend');
  assert.equal(won.at.combat, undefined);
  assert.ok(won.transcript.some(e => e.text.includes('쓰러졌다')));
});

test('statuses end with the fight', () => {
  const foe = inFight({ stats: dodge, floor: 5 }, { hp: 1, foeStatus: { poison: 2 }, meStatus: { slow: 2 } });
  assert.equal(combatTurn(story, foe, 'defend').at.combat, undefined);
  let fled = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const r = inFight({ rng: startRun(story, { seed, unlockedClassIds: ['sellsword'] }).rng, stats: dodge }, { meStatus: { weak: 2 } });
    if (!combatTurn(story, r, 'flee').at.combat) fled++;
  }
  assert.ok(fled > 0);
});

test('combat state with statuses survives a save round trip, and bad saves are refused', () => {
  const r = inFight({}, { meStatus: { poison: 2 }, foeStatus: { stun: 1 } });
  const saved = JSON.parse(JSON.stringify(r));
  assert.equal(saved.version, 5);
  assert.deepEqual(resumeRun(story, saved), r);
  assert.equal(resumeRun(story, { ...saved, version: 3 }), null);
  const withC = c => ({ ...saved, at: { combat: { ...saved.at.combat, ...c } } });
  assert.equal(resumeRun(story, withC({ meStatus: { frozen: 1 } })), null);
  assert.equal(resumeRun(story, withC({ foeStatus: { poison: 0 } })), null);
  assert.equal(resumeRun(story, withC({ foeStatus: undefined })), null);
});

test('the view lists statuses for the foe and for me', () => {
  const v = viewOf(story, inFight({}, { meStatus: { poison: 2 }, foeStatus: { bleed: 1, slow: 2 } }));
  assert.deepEqual(v.status, [{ name: '독', turns: 2 }]);
  assert.deepEqual(v.foe.statuses, [{ name: '출혈', turns: 1 }, { name: '둔화', turns: 2 }]);
  assert.deepEqual(viewOf(story, inFight()).status, []);
});

test('slow changes the real flee roll, not only the shown chance', () => {
  const stats = { str: 0, agi: 3, per: 0, wil: 0 }; // 목표 11: 눈 8부터 도망, 둔화하면 눈 11부터
  let onlyPlain = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const rng = startRun(story, { seed, unlockedClassIds: ['sellsword'] }).rng;
    const fled = c => !combatTurn(story, inFight({ rng, stats }, c), 'flee').at.combat;
    const [plain, slowed] = [fled({}), fled({ meStatus: { slow: 2 } })];
    assert.ok(!(slowed && !plain), `seed ${seed}`);
    if (plain && !slowed) onlyPlain++;
  }
  assert.ok(onlyPlain > 0);
});
