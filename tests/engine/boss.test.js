const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { startRun, beginDescent, resumeRun } = require('../../src/engine/run');
const { startCombat, combatTurn } = require('../../src/engine/combat');

const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
// 파수꾼: 체력 20, 0.7(14 미만)에 1단계, 0.35(7 미만)에 2단계
const boss = story.enemies['the-warden'];
const [P1, P2] = boss.phases.map(p => p.text);
const fight = (c = {}, over = {}) => {
  const run = beginDescent(story, startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword');
  const r = startCombat(story, { ...run, hp: 100, maxHp: 100, ...over }, 'the-warden', null, 'f1-rats');
  return { ...r, at: { combat: { ...r.at.combat, firstTurn: false, ...c } } };
};
const added = (out, from) => out.transcript.slice(from.transcript.length);
const rolled = lines => lines.some(l => l.who === 'roll');

test('the boss speaks instead of attacking on the round it changes phase', () => {
  const r = fight({ hp: 13 }); // 내 행동 직후 문턱(14) 미만
  const out = combatTurn(story, r, 'defend');
  const lines = added(out, r);
  assert.equal(out.at.combat.phase, 1);
  assert.deepEqual(out.at.combat.enemy.traits, boss.phases[0].traits);
  assert.equal(lines.filter(l => l.who === 'gm' && l.text === P1).length, 1);
  assert.equal(rolled(lines), false); // 보스는 공격하지 않았다
  assert.equal(out.hp, r.hp);
  assert.equal(out.at.combat.rest, false); // 줄을 말한 라운드는 쉼이 아니다
});

test('a phase crossed at round end makes the boss rest next round', () => {
  const r = fight({ hp: 14, foeStatus: { poison: 2 } }); // 라운드 끝 독으로 14 → 13
  const out = combatTurn(story, r, 'defend');
  assert.equal(out.at.combat.phase, 1);
  assert.equal(out.at.combat.rest, true);
  assert.ok(added(out, r).some(l => l.text === P1));
  const next = combatTurn(story, out, 'defend');
  const lines = added(next, out);
  assert.equal(rolled(lines), false); // 쉬는 차례: 공격 없음
  assert.equal(next.hp, out.hp);
  assert.equal(next.at.combat.rest, false);
  assert.equal(next.at.combat.phase, 1);
});

test('crossing two thresholds at once jumps to the last phase with one line', () => {
  const r = fight({ hp: 5 });
  const out = combatTurn(story, r, 'defend');
  const lines = added(out, r);
  assert.equal(out.at.combat.phase, 2);
  assert.deepEqual(out.at.combat.enemy.traits, boss.phases[1].traits);
  assert.equal(lines.filter(l => l.text === P1 || l.text === P2).length, 1);
  assert.ok(lines.some(l => l.text === P2));
});

test('a phase change restarts the heavy strike', () => {
  const mid = fight({ hp: 13 });
  const out = combatTurn(story, { ...mid, at: { combat: { ...mid.at.combat, heavy: { left: 0, tele: true } } } }, 'defend');
  assert.deepEqual(out.at.combat.heavy, { left: 1, tele: false }); // 새 특징 big-blow(every 3)로 다시 시작
});

test('a stunned boss keeps its stun through a rest', () => {
  const r = fight({ rest: true, foeStatus: { stun: 1 } });
  const out = combatTurn(story, r, 'defend');
  assert.equal(out.at.combat.rest, false);
  assert.equal(out.at.combat.foeStatus.stun, 1); // 쉬는 차례에는 기절을 쓰지 않는다
  assert.equal(rolled(added(out, r)), false);
  const next = combatTurn(story, out, 'defend'); // 기절은 그다음 차례에 쓰인다
  assert.equal(next.at.combat.foeStatus.stun, undefined);
});

test('boss phase and rest survive a save round trip', () => {
  const out = combatTurn(story, fight({ hp: 14, foeStatus: { poison: 2 }, heavy: null }), 'defend');
  assert.equal(out.at.combat.rest, true);
  const back = resumeRun(story, JSON.parse(JSON.stringify(out)));
  assert.deepEqual(back, out);
  assert.equal(back.at.combat.phase, 1);
  assert.equal(back.at.combat.rest, true);
  assert.equal(resumeRun(story, { ...out, at: { combat: { ...out.at.combat, phase: 3 } } }), null); // 단계 수(2)를 넘는다
  assert.equal(resumeRun(story, { ...out, at: { combat: { ...out.at.combat, rest: 'yes' } } }), null);
});

test('old combat saves without phase load as phase 0', () => {
  const r = fight();
  const { phase, rest, ...old } = r.at.combat;
  const back = resumeRun(story, JSON.parse(JSON.stringify({ ...r, at: { combat: old } })));
  assert.equal(back.at.combat.phase, 0);
  assert.equal(back.at.combat.rest, false);
});
