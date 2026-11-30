const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory, validateStory } = require('../../src/engine/story');
const { startRun, beginDescent, resumeRun } = require('../../src/engine/run');
const { endOfRound } = require('../../src/engine/status');
const { startCombat, combatChoices, combatTurn } = require('../../src/engine/combat');

const dir = path.join(__dirname, '..', 'fixtures', 'story-min');
const base = loadStory(dir);
// 굴쥐 떼에 특징을 단 이야기 (실제 적 데이터는 건드리지 않는다)
const withTraits = (traits, over = {}) => ({ ...base, enemies: { ...base.enemies, 'cave-rat': { ...base.enemies['cave-rat'], traits, ...over } } });
const inFight = (story, over = {}, c = {}) => {
  const run = beginDescent(story, startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword');
  const r = startCombat(story, { ...run, ...over }, 'cave-rat', null, 'f2-rats-again');
  return { ...r, at: { combat: { ...r.at.combat, ...c } } };
};
const lines = (out, from) => out.transcript.slice(from.transcript.length);
const defend = (s, r) => combatTurn(s, r, 'defend');
const never = { str: 3, agi: -100, per: 0, wil: 0 }; // 적 공격은 (눈 20 말고) 안 피해진다
const dodges = { str: 3, agi: 100, per: 0, wil: 0 };  // 적 공격은 (눈 1 말고) 피해진다
const sturdy = { hp: 100, maxHp: 100 };

test('onHit: a landed hit inflicts the status inside the hit line, a dodge does not', () => {
  const s = withTraits(['venom-fang']);
  const r = inFight(s, { rng: 3, stats: never, ...sturdy });
  const out = defend(s, r);
  assert.equal(out.at.combat.meStatus.poison, 2); // 3턴 걸리고 라운드 끝에 1 줄었다
  const added = lines(out, r);
  assert.equal(added.filter(l => l.text.includes('독 3턴')).length, 1);
  assert.ok(added.find(l => l.text.includes('독 3턴')).text.includes('감소')); // 맞은 줄에 붙는다
  assert.deepEqual(defend(s, inFight(s, { rng: 5, stats: dodges, ...sturdy })).at.combat.meStatus, {});
});

test('onHit is resisted by will', () => {
  const s = withTraits(['venom-fang']);
  const count = wil => {
    let n = 0;
    for (let seed = 1; seed <= 40; seed++) if (defend(s, inFight(s, { rng: seed, stats: { ...never, wil }, ...sturdy })).at.combat.meStatus.poison) n++;
    return n;
  };
  assert.ok(count(0) >= 35); // 100%지만 눈 20은 언제나 피한다
  assert.ok(count(19) < count(0) - 10); // 의지 19면 최소 10%
});

test('hardened: my graze deals 0, shown as 0~b and in the line', () => {
  const s = withTraits(['hard-hide'], { hp: 50 });
  assert.match(combatChoices(s, inFight(s))[0].note, /피해 0~6$/);
  let seen = false;
  for (let seed = 1; seed <= 300 && !seen; seed++) {
    const r = inFight(s, { rng: seed, ...sturdy });
    const out = combatTurn(s, r, 'attack');
    if (lines(out, r).some(l => l.text.includes('스친다') && l.text.includes('흠집도 나지 않는다'))) { seen = true; assert.equal(out.at.combat.hp, 50); }
  }
  assert.ok(seen);
});

test('quick: my dodge, defend and flee drop by 2, and the shown chances match', () => {
  const chanceOf = (s, action) => combatChoices(s, inFight(s)).find(c => c.action === action).chance.success;
  for (const action of ['defend', 'flee']) assert.equal(chanceOf(withTraits([]), action) - chanceOf(withTraits(['swift']), action), 10);
});

test('regen: the foe heals at round end in the one end-of-round line, never above max', () => {
  const s = withTraits(['regrowth'], { hp: 10 });
  const r = inFight(s, { rng: 3, stats: dodges, ...sturdy }, { hp: 5, meStatus: { poison: 2 }, firstTurn: false });
  const out = defend(s, r);
  assert.equal(out.at.combat.hp, 5); // 피하며 반격 2, 재생 2
  const end = lines(out, r).filter(l => l.who === 'sys');
  assert.equal(end.length, 1);
  assert.match(end[0].text, /독 −\d · 적 재생 \+2/);
  const capped = endOfRound({ enemy: { hp: 10 }, hp: 9, meStatus: {}, foeStatus: {} }, 1, { me: false, foe: false }, 2); // 최대 체력을 넘지 않는다
  assert.equal(capped.combat.hp, 10);
  assert.deepEqual(capped.lines, ['적 재생 +1']);
});

test('heavy: a plain attack, a telegraph turn with no attack or roll, then a x2 strike', () => {
  const s = withTraits(['big-blow'], { hp: 50, attack: { dc: 11, damage: 4 } });
  let r = inFight(s, { rng: 9, stats: never, ...sturdy });
  assert.deepEqual(r.at.combat.heavy, { left: 1, tele: false });
  const turns = [];
  for (let i = 0; i < 4; i++) {
    const before = r;
    r = defend(s, r);
    const added = lines(r, before);
    turns.push({ tele: added.some(l => l.text.includes('숨을 고른다')), rolled: added.some(l => l.who === 'roll'), lost: before.hp - r.hp });
  }
  assert.deepEqual(turns.map(t => t.tele), [false, true, false, false]);
  assert.equal(turns[1].rolled, false);
  assert.equal(turns[1].lost, 0);
  assert.ok(turns[2].lost > turns[0].lost);
  assert.deepEqual(r.at.combat.heavy, { left: 0, tele: false });
});

test('heavy strike: dice only decide how much lands (graze half, else full), no deep/crit on top; plain attacks keep tiers', () => {
  const s = withTraits(['big-blow'], { hp: 50, attack: { dc: 11, damage: 4 } });
  const losses = heavy => {
    const out = new Set();
    for (let seed = 1; seed <= 300; seed++) {
      const r = inFight(s, { rng: seed, stats: { ...never, agi: -7 }, ...sturdy }, { heavy, firstTurn: false }); // 스침·보통·깊이가 다 나오는 회피
      out.add(r.hp - defend(s, r).hp);
    }
    return out;
  };
  assert.deepEqual([...losses({ left: 0, tele: true })].sort((a, b) => a - b), [0, 4, 8]); // 눈 20은 피함, 스침 ceil(4×2×½), 나머지 ceil(4×2) (픽스처의 배율은 2)
  const plain = losses(null);
  assert.ok(plain.has(8) && plain.has(6), [...plain].join()); // 일반 공격은 치명 ×2, 깊이 ×1.5 그대로
});

test('a stunned telegraphing foe delays the strike one turn, not cancels it', () => {
  const s = withTraits(['big-blow'], { hp: 50 });
  const r = inFight(s, { rng: 9, stats: never, ...sturdy }, { heavy: { left: 0, tele: false }, firstTurn: false });
  const t = defend(s, r);
  assert.deepEqual(t.at.combat.heavy, { left: 0, tele: true });
  const stunned = { ...t, at: { combat: { ...t.at.combat, foeStatus: { stun: 1 } } } };
  const w = defend(s, stunned);
  assert.deepEqual(w.at.combat.heavy, { left: 0, tele: true }); // 아직 예고 중
  assert.equal(w.hp, stunned.hp);
  const strike = defend(s, w);
  assert.deepEqual(strike.at.combat.heavy, { left: 1, tele: false });
  assert.ok(strike.hp < w.hp);
});

test('a telegraph turn is not an attack: bleed does not flow for the foe', () => {
  const s = withTraits(['big-blow'], { hp: 50 });
  const r = inFight(s, { rng: 9, stats: never, ...sturdy }, { heavy: { left: 0, tele: false }, foeStatus: { bleed: 3 }, firstTurn: false });
  assert.equal(defend(s, r).at.combat.hp, 50);
});

test('heavy telegraph survives a save round trip, and bad values are refused', () => {
  const s = withTraits(['big-blow']);
  const r = inFight(s, {}, { heavy: { left: 0, tele: true } });
  const saved = JSON.parse(JSON.stringify(r));
  assert.deepEqual(resumeRun(s, saved), r);
  const withH = h => ({ ...saved, at: { combat: { ...saved.at.combat, heavy: h } } });
  for (const bad of [{ left: -1, tele: false }, { left: 1.5, tele: false }, { left: 1, tele: 'y' }, { tele: true }, { left: 1, tele: true }, 3, 'x']) assert.equal(resumeRun(s, withH(bad)), null);
  assert.equal(resumeRun(s, withH(null)).at.combat.heavy, null);
  const { heavy, ...noKey } = saved.at.combat;
  assert.equal(resumeRun(s, { ...saved, at: { combat: noKey } }), null); // 키가 없는 저장은 거절
});

test('validation: traits are checked', () => {
  const errs = mutate => { const s = loadStory(dir); mutate(s); return validateStory(s).join('\n'); };
  assert.equal(errs(() => {}), '');
  assert.match(errs(s => { s.enemies['cave-rat'].traits = ['nope']; }), /없는 특징 'nope'/);
  assert.match(errs(s => { s.traits.swift.bogus = 1; }), /알 수 없는 키 'bogus'/);
  assert.match(errs(s => { s.traits['venom-fang'].onHit.status = 'burn'; }), /없는 상태 'burn'/);
  assert.match(errs(s => { s.traits['venom-fang'].onHit.turns = 0; }), /onHit.turns/);
  assert.match(errs(s => { s.traits['venom-fang'].onHit.chance = 101; }), /onHit.chance/);
  assert.match(errs(s => { s.traits.regrowth.regen = 0; }), /regen/);
  assert.match(errs(s => { s.traits['big-blow'].heavy.every = 1; }), /heavy.every/);
  assert.match(errs(s => { s.traits['big-blow'].heavy.mult = 1; }), /heavy.mult/);
  assert.match(errs(s => { s.traits.swift.name = ''; }), /이름/);
  assert.match(errs(s => { s.loadErrors.push('traits: 중복 id'); }), /중복/);
});
