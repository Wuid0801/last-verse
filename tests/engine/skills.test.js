const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { startRun, beginDescent, viewOf, resumeRun, choose } = require('../../src/engine/run');
const { startCombat, combatChoices, combatTurn, attackOf, damageFor } = require('../../src/engine/combat');

const base = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
// 직업 기술만 바꿔 끼운 이야기: 픽스처의 sellsword가 그 기술을 쓴다.
const withSkill = id => ({ ...base, classes: { ...base.classes, sellsword: { ...base.classes.sellsword, skill: id } } });
const inFight = (story, over = {}, c = {}) => {
  const run = beginDescent(story, startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword');
  const r = startCombat(story, { ...run, ...over }, 'cave-rat', null, 'f2-rats-again');
  return { ...r, at: { combat: { ...r.at.combat, ...c } } };
};
const lines = (out, from) => out.transcript.slice(from.transcript.length);
const use = (story, r, id) => combatTurn(story, r, { skill: id });
const always = { str: 100, agi: 100, per: 0, wil: 0 }; // 내 공격은 (눈 1 말고) 맞고, 적 공격은 (눈 1 말고) 빗나간다
const sturdy = { hp: 100, maxHp: 100 };
const sword = { str: 3, agi: 1, per: 0, wil: 0 }; // 용병 그대로: 명중 3, 기본 피해 4

test('the choices run 공격, 강타, class skill, 방어, 아이템, 도망', () => {
  const s = withSkill('shield-bash');
  assert.deepEqual(combatChoices(s, inFight(s)).map(c => c.label), ['공격', '강타', '방패 밀치기', '방어', '아이템', '도망']);
  assert.deepEqual(viewOf(s, inFight(s)).choices.map(c => c.id), ['1', '2', '3', '4', '5', '6', '0']);
});

test('the shown damage range and hit chance match the tiers for 강타 and the skills', () => {
  const s = withSkill('shield-bash');
  const { base: b } = attackOf(s, inFight(s));
  assert.equal(b, 4);
  const [atk, strike, bash] = combatChoices(s, inFight(s));
  assert.equal(atk.note, `명중 70% · 피해 ${damageFor('graze', b)}~${damageFor('deep', b)}`);
  assert.equal(strike.note, `명중 50% · 피해 ${damageFor('graze', b, 1.5)}~${damageFor('deep', b, 1.5)}`);
  assert.equal(strike.note, '명중 50% · 피해 3~9');
  assert.equal(bash.note, '명중 80% · 피해 1~3');
  assert.deepEqual(strike.chance, { success: 50, failure: 50 });
});

test('weak halves the shown and the real skill damage, slow on the foe lowers its defense', () => {
  const s = withSkill('shield-bash');
  assert.equal(combatChoices(s, inFight(s, {}, { meStatus: { weak: 2 } }))[1].note, '명중 50% · 피해 2~5');
  assert.equal(combatChoices(s, inFight(s, {}, { foeStatus: { slow: 2 } }))[1].note.slice(0, 6), '명중 65%');
  const seen = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const r = inFight(s, { rng: seed, stats: { ...always, str: 100 }, ...sturdy }, { hp: 500, meStatus: { weak: 2 } });
    const out = use(s, r, 'strike');
    if (out.at.combat.hp < 500) seen.add(500 - out.at.combat.hp - (out.at.combat.foeStatus.bleed ? 2 : 0));
  }
  assert.ok(seen.size > 0 && [...seen].every(d => d > 10)); // str 100이면 기본 피해가 커서 반으로 줄어도 크다
});

test('강타 deals tier damage x1.5 and never touches the class skill cooldown', () => {
  const s = withSkill('shield-bash');
  const seen = new Set();
  for (let seed = 1; seed <= 80; seed++) {
    const out = use(s, inFight(s, { rng: seed, stats: sword, ...sturdy }, { hp: 500 }), 'strike');
    const dealt = 500 - out.at.combat.hp;
    if (dealt) seen.add(dealt);
    assert.equal(out.at.combat.cooldown, 0);
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), [3, 6, 9, 12]);
});

test('방패 밀치기: a hit stuns the foe so it skips its turn', () => {
  const s = withSkill('shield-bash');
  let hits = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const r = inFight(s, { rng: seed, stats: { str: 100, agi: -20, per: 0, wil: 0 }, ...sturdy }, { hp: 500 });
    const out = use(s, r, 'shield-bash');
    if (out.at.combat.hp === 500) continue; // 빗나감
    hits++;
    assert.equal(out.hp, 100); // 적은 때리지 못했다
    assert.deepEqual(out.at.combat.foeStatus, {}); // 건너뛰며 기절이 풀렸다
    assert.ok(lines(out, r).some(e => e.text.includes('굳어')));
    assert.ok(lines(out, r).some(e => e.text.includes('기절 1턴')));
    assert.equal(out.at.combat.cooldown, 2);
  }
  assert.ok(hits > 0);
});

test('급소 찌르기: a hit makes the foe bleed (it attacked, so 2 comes off at round end)', () => {
  const s = withSkill('vital-stab');
  let hits = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const out = use(s, inFight(s, { rng: seed, stats: always, ...sturdy }, { hp: 500 }), 'vital-stab');
    if (out.at.combat.hp === 500) continue;
    hits++;
    assert.equal(out.at.combat.foeStatus.bleed, 2);
    assert.equal(500 - out.at.combat.hp > 2, true);
  }
  assert.ok(hits > 0);
});

test('재의 기도: frees the first debuff in order and heals 3, with no roll of mine', () => {
  const s = withSkill('ash-prayer');
  const r = inFight(s, { stats: always, hp: 10, maxHp: 22 }, { hp: 500, meStatus: { slow: 2, bleed: 2 } });
  const out = use(s, r, 'ash-prayer');
  assert.deepEqual(out.at.combat.meStatus, { slow: 1 }); // 출혈이 먼저 풀리고 둔화는 한 턴 줄었다
  assert.equal(out.hp, 13); // 기도한 턴이라 출혈로 피가 흐르지 않는다
  assert.equal(out.at.combat.hp, 500);
  assert.deepEqual(lines(out, r).map(e => e.who), ['me', 'gm', 'roll', 'gm']);
  assert.equal(use(s, { ...r, hp: 21 }, 'ash-prayer').hp, 22); // 최대 체력을 넘지 않는다
  assert.equal(use(s, inFight(s, { stats: always, hp: 10, maxHp: 22 }), 'ash-prayer').hp, 13); // 풀 것이 없어도 회복
});

test('겨누기: no attack this turn (no bleed), then the next attack, 강타 or attack skill gets +3 crit once', () => {
  const s = withSkill('take-aim');
  const weak = { str: -10, agi: 100, per: 0, wil: 0 }; // 치명 눈에만 맞는다
  const r = inFight(s, { stats: weak, ...sturdy }, { hp: 500, meStatus: { bleed: 3 } });
  const out = use(s, r, 'take-aim');
  assert.equal(out.at.combat.aim, 3);
  assert.equal(out.hp, 100); // 공격하지 않은 턴: 출혈 없음
  assert.equal(combatTurn(s, r, 'attack').hp, 98); // 공격한 턴: 출혈 2
  assert.equal(combatChoices(s, inFight(s, { stats: weak }))[0].chance.success, 5);
  assert.equal(combatChoices(s, out)[0].chance.success, 20);
  assert.equal(combatChoices(s, out)[1].chance.success, 20); // 강타도
  assert.equal(combatTurn(s, out, 'defend').at.combat.aim, 3); // 공격이 아니면 남는다
  const after = combatTurn(s, out, 'attack');
  assert.equal(after.at.combat.aim, 0); // 맞든 빗나가든 한 번에 사라진다
  assert.equal(combatChoices(s, after)[0].chance.success, 5);
  const crits = aim => { let n = 0; for (let seed = 1; seed <= 300; seed++) n += combatTurn(s, { ...inFight(s, { rng: seed, stats: weak, ...sturdy }, { hp: 500, aim }) }, 'attack').at.combat.hp < 500 ? 1 : 0; return n; };
  assert.ok(crits(3) > crits(0) * 2);
});

test('되받아치기 태세: +3 dodge this turn, a dodge answers with the full base damage', () => {
  const s = withSkill('riposte-stance');
  const stats = { str: 0, agi: -3, per: 0, wil: 0 };
  let dodged = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const r = inFight(s, { rng: seed, stats, ...sturdy }, { hp: 500 });
    const out = use(s, r, 'riposte-stance');
    assert.match(lines(out, r).find(e => e.who === 'roll').text, / [+] 0 = /); // -3 + 3
    const l = lines(out, r).map(e => e.text);
    if (l.some(t => t.includes('피했다'))) { dodged++; assert.equal(out.at.combat.hp, 500 - attackOf(s, r).base); assert.ok(l.some(t => t.includes(`${attackOf(s, r).base} 피해`))); }
    else assert.equal(out.at.combat.hp, 500);
  }
  assert.ok(dodged > 0);
  const weakR = inFight(s, { rng: 1, stats: { ...stats, agi: 100 }, ...sturdy }, { hp: 500, meStatus: { weak: 2 } });
  assert.equal(500 - use(s, weakR, 'riposte-stance').at.combat.hp, 2); // 약화하면 반격도 반
});

test('a skill turn adds no more lines than an attack turn', () => {
  const s = withSkill('take-aim');
  const r = inFight(s, { stats: always, ...sturdy }, { hp: 500 });
  assert.ok(lines(use(s, r, 'take-aim'), r).length <= lines(combatTurn(s, r, 'attack'), r).length);
});

test('cooldown: locked row with N턴 뒤, counts down each round, free again on the 4th round', () => {
  const s = withSkill('vital-stab');
  let r = inFight(s, { stats: always, ...sturdy }, { hp: 500 });
  r = use(s, r, 'vital-stab');
  const lockedNote = run => viewOf(s, run).locked.map(l => [l.label, l.note]);
  assert.equal(r.at.combat.cooldown, 2);
  assert.deepEqual(lockedNote(r), [['급소 찌르기', '2턴 뒤']]);
  assert.equal(viewOf(s, r).lockedAt, 2); // 공격, 강타 바로 뒤
  assert.deepEqual(viewOf(s, r).choices.map(c => c.label), ['공격', '강타', '방어', '아이템', '도망', '가방 보기']);
  assert.equal(use(s, r, 'vital-stab'), r); // 잠긴 기술은 눌러도 안 먹는다
  const peek = combatTurn(s, r, 'item'); // 아이템 메뉴는 한 라운드가 아니다
  assert.equal(peek.at.combat.cooldown, 2);
  r = combatTurn(s, r, 'defend');
  assert.deepEqual(lockedNote(r), [['급소 찌르기', '1턴 뒤']]);
  r = combatTurn(s, r, 'defend');
  assert.equal(r.at.combat.cooldown, 0);
  assert.deepEqual(viewOf(s, r).locked, []);
  assert.deepEqual(combatChoices(s, r).map(c => c.label).slice(0, 3), ['공격', '강타', '급소 찌르기']);
  assert.notEqual(use(s, r, 'vital-stab'), r);
});

test('choose runs a skill by its number', () => {
  const s = withSkill('take-aim');
  const out = choose(s, inFight(s, { stats: always, ...sturdy }, { hp: 500 }), '3');
  assert.equal(out.at.combat.aim, 3);
  assert.equal(out.transcript.at(-4).text, '겨누기');
});

test('skills and aim survive a save round trip, and bad values are refused', () => {
  const s = withSkill('take-aim');
  const r = inFight(s, {}, { cooldown: 2, aim: 3 });
  const saved = JSON.parse(JSON.stringify(r));
  assert.deepEqual(resumeRun(s, saved), r);
  const withC = c => ({ ...saved, at: { combat: { ...saved.at.combat, ...c } } });
  for (const bad of [-1, 1.5, '2', undefined, null]) {
    assert.equal(resumeRun(s, withC({ cooldown: bad })), null);
    assert.equal(resumeRun(s, withC({ aim: bad })), null);
  }
});
