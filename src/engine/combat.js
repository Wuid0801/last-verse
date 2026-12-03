const { withJosa } = require('./korean');
const { rollCheck, formatRoll } = require('./check');
const { restoreRng } = require('./rng');
const { endRun } = require('./ending');
const { gainXp } = require('./growth');
const { STATUSES, applyStatus, resistChance, weakened, endOfRound } = require('./status');
const { zoneOf } = require('./story');
const { skillsOf, turnsLeft, cleanse, selfNote } = require('./skills');
const { traitsOf, hasTrait, regenOf, heavyOf, startHeavy } = require('./traits');

// run.js requires this file, so it is required lazily to avoid a circular-export hole.
const runModule = () => require('./run');

function startCombat(story, run, enemyId, then, eventId) {
  const enemy = story.enemies[enemyId];
  const r = {
    ...run, lastFoe: enemy.id, // id, not name: varsOf looks lastFoe up in story.enemies
    at: { combat: { enemy, hp: enemy.hp, then: then ?? null, event: eventId, itemMenu: false, firstTurn: true, foeStatus: {}, meStatus: {}, cooldown: 0, aim: 0, heavy: startHeavy(story, enemy), phase: 0, rest: false } },
  };
  return runModule().say(story, r, 'gm', `${withJosa(enemy.name, '이/가')} 앞을 막는다.`);
}

// 보스 단계: 체력이 `below × 최대 체력` 미만이면 그 단계다(내림차순이라 넘은 문턱 수 = 단계 번호).
// 문턱을 둘 넘으면 마지막 단계로 바로 가고 줄은 하나다. 새 특징으로 스냅샷을 덮고 큰 일격을 다시 시작한다(예고는 사라진다).
function phaseCheck(story, combat) {
  const phases = story.enemies[combat.enemy.id].phases || [];
  const to = phases.filter(p => combat.hp < p.below * combat.enemy.hp).length;
  if (to <= (combat.phase || 0)) return { combat, line: null, crossed: false };
  const enemy = { ...combat.enemy, traits: phases[to - 1].traits };
  return { combat: { ...combat, enemy, phase: to, heavy: startHeavy(story, enemy) }, line: phases[to - 1].text, crossed: true };
}

// 맞힌 정도(차이)에 따른 피해 배율. 치명타는 방어와 상관없이 ×2.
const TIER_MULT = { graze: 0.5, normal: 1, deep: 1.5, crit: 2 };
const damageFor = (tier, base, mult = 1) => (tier in TIER_MULT ? Math.max(1, Math.ceil(base * TIER_MULT[tier] * mult)) : 0); // mult: 기술의 피해 배율

// 내 공격 판정: 눈 1은 언제나 빗나가고, 치명 범위의 눈은 방어와 상관없이 맞는다.
function tierOf({ roll, total, dc }, critMin = 20) {
  if (roll === 1) return 'miss';
  if (roll >= critMin) return 'crit';
  if (total < dc) return 'miss';
  const margin = total - dc;
  return margin <= 2 ? 'graze' : margin <= 7 ? 'normal' : 'deep';
}

// 적 공격을 피하는 판정: 눈 20은 언제나 피하고, 눈 1은 적의 치명타. 못 피한 정도는 목표 − 합계 − 1.
function dodgeTierOf({ roll, total, dc }) {
  if (roll === 20) return 'dodge';
  if (roll === 1) return 'crit';
  if (total >= dc) return 'dodge';
  const margin = dc - total - 1;
  return margin <= 2 ? 'graze' : margin <= 7 ? 'normal' : 'deep';
}

// 보이는 확률은 20면을 실제 규칙(눈 1·20·치명 범위)으로 세어 맞춘다.
const faces = Array.from({ length: 20 }, (_, i) => i + 1);
const share = (n) => Math.round((n / 20) * 100);
const hitChance = (mod, dc, critMin = 20) => share(faces.filter(roll => tierOf({ roll, total: roll + mod, dc }, critMin) !== 'miss').length);
const dodgeChance = (mod, dc) => share(faces.filter(roll => dodgeTierOf({ roll, total: roll + mod, dc }) === 'dodge').length);

// 명중은 무기 능력치(맨손은 힘), 기본 피해 = 2 + 무기 피해 + ⌊힘 ÷ 2⌋, 치명 범위 = 20 − ⌊감지 ÷ 4⌋ 이상.
// 첫 턴에는 명중에 감지 보정을 더한다(감지 무기면 겹치지 않게 더하지 않는다).
function attackOf(story, run) {
  const w = runModule().bestWeapon(story, run);
  const stat = (w && w.stat) || 'str';
  const first = run.at.combat && run.at.combat.firstTurn && stat !== 'per' ? run.stats.per || 0 : 0;
  return {
    mod: (run.stats[stat] || 0) + first,
    base: 2 + ((w && w.damage) || 0) + Math.floor((run.stats.str || 0) / 2),
    critMin: 20 - Math.floor(Math.max(0, run.stats.per || 0) / 4),
  };
}

// 적을 쓰러뜨리면 경험치와 금화를 얻고 사건의 다음 단계(또는 사건 끝)로 간다. 공격과 반격이 같이 쓴다.
function win(story, run, rng) {
  const { say, advance } = runModule();
  const { enemy, then, event } = run.at.combat;
  const xp = enemy.xp || 0;
  const gold = enemy.gold || 0;
  let r = say(story, run, 'gm', `${withJosa(enemy.name, '이/가')} 쓰러졌다.`);
  r = say(story, { ...gainXp(r, xp), gold: r.gold + gold }, 'sys', `경험치 +${xp} · 금화 +${gold}`);
  return advance(story, r, rng, then, event);
}

const omitStun = ({ stun, ...rest }) => rest;
// 걸리지 않은 상태의 약(체력 회복도 없는)은 내놓지 않는다
// 회복량: 고정(heal) 또는 최대 체력의 비율(healPct, 올림). 비율은 깊은 층에서도 쓸모가 줄지 않게 한다
const healOf = (item, maxHp) => (item.healPct ? Math.max(1, Math.ceil(maxHp * item.healPct / 100)) : item.heal || 0);
const consumables = (story, run) => run.bag.filter(id => { const i = story.items[id]; return i.kind === 'consumable' && !(i.cure && !i.heal && !i.healPct && !run.at.combat.meStatus[i.cure]); });

// 방어하다가 적의 공격을 피하면 이만큼 되받아친다. 방어가 시간만 끄는 선택지가 되지 않게 한다.
const COUNTER = 2;
// 둔화: 내 회피, 적의 방어가 이만큼 줄어든다.
const SLOW = 3;
// 빠른 적: 내 회피와 도망이 이만큼 줄어든다(주사위 줄은 늘지 않는다).
const QUICK = 2;
const meAgi = (story, run) => (run.stats.agi || 0) - (run.at.combat.meStatus.slow ? SLOW : 0) - (hasTrait(story, run.at.combat.enemy, 'quick') ? QUICK : 0); // 보이는 확률과 실제 굴림이 같이 쓴다

// 쿨타임 중인 기술은 번호 없는 잠긴 줄이다(combatLocked). 선택지에는 들어가지 않는다.
const isLocked = (combat, skill) => turnsLeft(skill, combat) > 0;

// Choice = { label, chance, action }; viewOf adds the ids.
function combatChoices(story, run) {
  const { enemy, itemMenu, foeStatus, meStatus, aim } = run.at.combat;
  const agi = meAgi(story, run);
  const defense = enemy.defense - (foeStatus.slow ? SLOW : 0);
  const dc = enemy.attack.dc;
  const hardened = hasTrait(story, enemy, 'hardened'); // 단단함: 스침은 흠집도 못 낸다
  const pct = success => ({ success, failure: 100 - success });
  if (meStatus.stun) return [{ label: '몸을 가누려 애쓴다', chance: null, action: 'stunned' }]; // 기절: 고를 것이 없다
  if (itemMenu) {
    return [...consumables(story, run).map(id => ({ label: story.items[id].name, chance: null, action: { item: id } })),
      { label: '돌아간다', chance: null, action: 'back' }];
  }
  const atk = attackOf(story, run);
  // 공격과 공격 기술의 행: 겨누기(치명 범위)와 약화(피해)까지 넣어 실제 굴림과 맞춘다
  const swingRow = (label, action, { hit, mult }) => {
    const chance = hitChance(atk.mod + hit, defense, atk.critMin - aim);
    const range = tier => (tier === 'graze' && hardened ? 0 : weakened(meStatus, damageFor(tier, atk.base, mult)));
    return { label, chance: pct(chance), action, note: `명중 ${chance}% · 피해 ${range('graze')}~${range('deep')}` };
  };
  const skillRow = s => (s.attack ? swingRow(s.name, { skill: s.id }, s.attack)
    : { label: s.name, chance: null, action: { skill: s.id }, note: selfNote(s.self) });
  return [
    swingRow('공격', 'attack', { hit: 0, mult: 1 }),
    ...skillsOf(story, run).filter(s => !isLocked(run.at.combat, s)).map(skillRow),
    { label: '방어', chance: pct(dodgeChance(agi + 5, dc)), action: 'defend', note: `피하면 반격 ${COUNTER} 피해` },
    ...(consumables(story, run).length ? [{ label: '아이템', chance: null, action: 'item' }] : []),
    ...(run.at.combat.enemy.noFlee || story.events.find(e => e.id === run.at.combat.event)?.gate ? [] : [{ label: '도망', chance: pct(dodgeChance(agi, dc)), action: 'flee' }]), // 문지기와 문 사건의 싸움에서는 도망칠 수 없다(도망이 문 통과가 되면 안 된다)
  ];
}

// 잠긴 기술 줄과 그 자리(선택지 몇 개 뒤). 기절하거나 아이템 메뉴를 열었을 때는 없다.
function combatLocked(story, run) {
  const c = run.at.combat;
  const skills = skillsOf(story, run);
  const i = skills.findIndex(s => isLocked(c, s));
  if (c.meStatus.stun || c.itemMenu || i < 0) return { locked: [], lockedAt: null };
  return { locked: skills.filter(s => isLocked(c, s)).map(s => ({ label: s.name, note: `${turnsLeft(s, c)}턴 뒤` })), lockedAt: 1 + i }; // 공격 다음에 기술이 순서대로
}

// bonus: 이번 턴 회피 보정, counter: 피하면 되받아칠 피해(0이면 반격 없음).
function enemyTurn(story, run, rng, bonus, counter) {
  const { say } = runModule();
  const { enemy, heavy } = run.at.combat;
  const hv = heavy && heavyOf(story, enemy);
  if (hv && !heavy.tele && heavy.left <= 0) { // 큰 일격 예고: 이 차례는 공격도 주사위도 없다
    return say(story, { ...run, at: { combat: { ...run.at.combat, heavy: { left: 0, tele: true } } } }, 'gm', `${withJosa(enemy.name, '이/가')} 숨을 고른다.`);
  }
  const strike = !!hv && heavy.tele; // 예고한 일격이 떨어진다
  if (hv) run = { ...run, at: { combat: { ...run.at.combat, heavy: strike ? { left: hv.every - 2, tele: false } : { left: heavy.left - 1, tele: false } } } };
  const roll = rollCheck(rng, meAgi(story, run) + bonus, enemy.attack.dc);
  const tier = dodgeTierOf(roll);
  let r = say(story, run, 'roll', formatRoll({ ...roll, success: tier === 'dodge' })); // 눈 20·1은 합계와 따로 정해진다
  if (tier === 'dodge') {
    r = say(story, r, 'gm', `${enemy.name}의 공격을 피했다.`);
    if (!counter) return r;
    const dealt = weakened(r.at.combat.meStatus, counter);
    return say(story, { ...r, at: { combat: { ...r.at.combat, hp: r.at.combat.hp - dealt } } }, 'gm', `빈틈을 찌른다. ${dealt} 피해.`);
  }
  const armor = runModule().bestArmor(story, r); // 큰 일격: 주사위는 얼마나 박히는지만 정한다(스침 ½, 나머지 ×1). 깊이·치명 배율은 얹지 않는다
  const damage = Math.max(1, weakened(r.at.combat.foeStatus, damageFor(strike && tier !== 'graze' ? 'normal' : tier, enemy.attack.damage, strike ? hv.mult : 1)) - ((armor && armor.armor) || 0)); // 단계 배율 뒤 방어력, 1은 받는다
  const who = withJosa(enemy.name, '이/가');
  const what = { graze: `${who} 스친다.`, normal: `${who} 덮친다.`, deep: `${who} 크게 덮친다.`, crit: `치명타! ${enemy.name}의 일격.` }[tier];
  let meStatus = r.at.combat.meStatus;
  let hurt = '';
  for (const t of traitsOf(story, enemy)) { // 맞으면 특징의 상태. 의지가 막는다
    const on = t.onHit;
    if (on && rng.next() * 100 < resistChance(on.chance, run.stats.wil || 0)) {
      meStatus = applyStatus(meStatus, on.status, on.turns);
      hurt += ` ${STATUSES[on.status].name} ${on.turns}턴.`;
    }
  }
  return say(story, { ...r, hp: r.hp - damage, at: { combat: { ...r.at.combat, meStatus } } }, 'gm', `${strike ? '벼르던 일격. ' : ''}${what} 체력 ${damage} 감소.${hurt}`);
}

// 보스 차례 중이나 라운드 끝에 넘은 문턱: 특징과 줄은 바로 바뀌고 다음 보스 차례는 쉰다.
function breathe(story, r) {
  const p = phaseCheck(story, r.at.combat);
  return p.crossed ? runModule().say(story, { ...r, at: { combat: { ...p.combat, rest: true } } }, 'gm', p.line) : r;
}

function combatTurn(story, run, action) {
  const { say, advance } = runModule();
  const rng = restoreRng(run.rng);
  const { enemy, event } = run.at.combat;
  const done = r => ({ ...r, rng: rng.state() });
  const skill = action.skill === undefined ? null : story.skills[action.skill];
  if (action.skill !== undefined && !(skill && skillsOf(story, run).includes(skill) && !isLocked(run.at.combat, skill))) return run; // 없거나 잠긴 기술
  const label = skill ? skill.name : typeof action === 'object' ? story.items[action.item].name
    : { attack: '공격', defend: '방어', item: '아이템', flee: '도망', stunned: '몸을 가누려 애쓴다', back: '돌아간다' }[action];
  let r = say(story, run, 'me', label);
  let bonus = 0; // 이번 턴 회피 보정
  let counter = 0; // 피했을 때 되받아칠 피해
  let { aim, cooldown } = run.at.combat;
  const swing = action === 'attack' ? { hit: 0, mult: 1 } : skill && skill.attack; // 판정하는 공격이면 { hit, mult }

  if (action === 'item' || action === 'back') {
    return done({ ...r, at: { combat: { ...run.at.combat, itemMenu: action === 'item' } } });
  }
  if (skill && skill.cooldown > 0) cooldown = skill.cooldown; // 이 라운드 끝에 한 번 줄어든다
  if (swing) {
    const { mod, base, critMin } = attackOf(story, run);
    const roll = rollCheck(rng, mod + swing.hit, enemy.defense - (run.at.combat.foeStatus.slow ? SLOW : 0));
    const tier = tierOf(roll, critMin - aim);
    aim = 0; // 겨눈 것은 다음 공격 한 번에 쓰이고, 맞든 빗나가든 사라진다
    r = say(story, r, 'roll', formatRoll({ ...roll, success: tier !== 'miss' }));
    if (tier !== 'miss') {
      const damage = tier === 'graze' && hasTrait(story, enemy, 'hardened') ? 0 : weakened(run.at.combat.meStatus, damageFor(tier, base, swing.mult));
      const hp = run.at.combat.hp - damage;
      const verb = (runModule().bestWeapon(story, run) || {}).verb || '벤다'; // 무기 동사는 선택
      const obj = withJosa(enemy.name, '을/를');
      const text = { graze: `${obj} 스친다.`, normal: `${obj} ${verb}.`, deep: `${obj} 깊이 ${verb}.`, crit: `치명타! ${enemy.name}에게` }[tier];
      let foeStatus = run.at.combat.foeStatus;
      let inflicted = '';
      const weapon = runModule().bestWeapon(story, run);
      // 기술의 상태, 무기의 상태 순. 무기는 흠집도 못 낸 스침에는 묻지 않는다. 적은 막지 못한다: 확률은 적힌 그대로
      for (const on of [skill && skill.onHit, damage > 0 && weapon && weapon.onHit]) {
        if (hp > 0 && on && (on.chance >= 100 || rng.next() * 100 < on.chance)) {
          foeStatus = applyStatus(foeStatus, on.status, on.turns);
          inflicted += ` ${STATUSES[on.status].name} ${on.turns}턴.`;
        }
      }
      r = say(story, { ...r, at: { combat: { ...run.at.combat, hp, foeStatus } } }, 'gm',
        `${text} ${damage ? `${damage} 피해.` : '흠집도 나지 않는다.'}${inflicted}`);
      if (hp <= 0) return done(win(story, r, rng));
    } else r = say(story, r, 'gm', '빗나갔다.');
  } else if (skill) { // 판정 없는 기술
    const s = skill.self;
    const freed = s.cleanse ? cleanse(r.at.combat.meStatus) : { id: null, statuses: r.at.combat.meStatus };
    if (s.aim) aim = s.aim;
    if (s.guard) { bonus = s.guard; counter = s.counterFull ? attackOf(story, run).base : 0; }
    const text = [s.guard && '몸을 낮추고 받아칠 틈을 노린다.', s.aim && '숨을 죽이고 겨눈다.',
      freed.id && `${withJosa(STATUSES[freed.id].name, '이/가')} 풀린다.`, s.heal && `체력 ${s.heal} 회복.`].filter(Boolean).join(' ');
    r = say(story, { ...r, hp: Math.min(r.maxHp, r.hp + (s.heal || 0)), at: { combat: { ...r.at.combat, meStatus: freed.statuses } } }, 'gm', text);
  } else if (action === 'stunned') {
    r = say(story, { ...r, at: { combat: { ...r.at.combat, meStatus: omitStun(r.at.combat.meStatus) } } }, 'gm', '몸이 굳어 움직이지 못한다.');
  } else if (action === 'defend') {
    bonus = 5;
    counter = COUNTER;
    r = say(story, r, 'gm', '몸을 낮추고 막을 자세를 잡는다.');
  } else if (action === 'flee') {
    const roll = rollCheck(rng, meAgi(story, run), enemy.attack.dc);
    const fled = dodgeTierOf(roll) === 'dodge'; // 도망도 회피와 같은 규칙: 눈 20은 언제나, 눈 1은 절대
    r = say(story, r, 'roll', formatRoll({ ...roll, success: fled }));
    if (fled) return done(advance(story, say(story, r, 'gm', '등을 돌려 달아났다.'), rng, null, event));
    r = say(story, r, 'gm', '달아나지 못했다.');
  } else { // { item: id }
    const item = story.items[action.item];
    const i = r.bag.indexOf(action.item);
    if (i < 0) return run;
    const cured = item.cure && r.at.combat.meStatus[item.cure] ? item.cure : null; // 걸리지 않은 상태의 약은 헛수고
    const { [cured]: _gone, ...left } = r.at.combat.meStatus;
    const heal = healOf(item, r.maxHp);
    const text = [`${withJosa(item.name, '을/를')} 쓴다.`, cured && `${withJosa(STATUSES[cured].name, '이/가')} 풀린다.`,
      heal && `체력 ${heal} 회복.`].filter(Boolean).join(' ');
    r = say(story, { ...r, hp: Math.min(r.maxHp, r.hp + heal), bag: r.bag.filter((_, j) => j !== i),
      at: { combat: { ...run.at.combat, itemMenu: false, meStatus: cured ? left : r.at.combat.meStatus } } }, 'gm', text);
  }
  r = { ...r, at: { combat: { ...r.at.combat, firstTurn: false, aim, cooldown } } }; // 한 턴이 지났다
  const spoke = phaseCheck(story, r.at.combat); // 내 행동으로 문턱을 넘으면 보스는 공격 대신 줄을 말한다(기절은 남는다)
  const resting = !spoke.crossed && !!r.at.combat.rest; // 숨 고르는 차례: 기절을 쓰지 않는다
  const foeActs = !spoke.crossed && !resting && !r.at.combat.foeStatus.stun; // 기절한 적은 차례를 건너뛰고 기절이 풀린다
  const wasTele = !!(r.at.combat.heavy && r.at.combat.heavy.tele);
  if (spoke.crossed) r = say(story, { ...r, at: { combat: { ...spoke.combat, rest: false } } }, 'gm', spoke.line);
  else if (resting) r = say(story, { ...r, at: { combat: { ...r.at.combat, rest: false } } }, 'gm', `${withJosa(enemy.name, '이/가')} 숨을 고르며 지켜본다.`);
  else if (foeActs) r = enemyTurn(story, r, rng, bonus, counter);
  else r = say(story, { ...r, at: { combat: { ...r.at.combat, foeStatus: omitStun(r.at.combat.foeStatus) } } }, 'gm', `${withJosa(enemy.name, '이/가')} 몸이 굳어 움직이지 못한다.`);
  const telegraphed = foeActs && !wasTele && !!(r.at.combat.heavy && r.at.combat.heavy.tele); // 예고 차례는 공격이 아니다
  if (r.at.combat.hp <= 0) return done(win(story, r, rng)); // 반격으로 쓰러뜨렸다
  if (r.hp <= 0) return done(endRun(story, r, 'death'));
  r = breathe(story, r); // 반격으로 넘은 문턱
  const end = endOfRound(r.at.combat, zoneOf(r.floor), { me: !!swing, foe: foeActs && !telegraphed }, regenOf(story, r.at.combat.enemy)); // 출혈은 공격한 쪽만 아프다. 판정 없는 기술은 공격이 아니다
  r = { ...r, hp: r.hp - end.meDamage, at: { combat: { ...end.combat, cooldown: Math.max(0, end.combat.cooldown - 1) } } }; // 쿨타임은 라운드 끝마다 1씩
  for (const line of end.lines) r = say(story, r, 'sys', line);
  if (r.hp <= 0) return done(endRun(story, r, 'death'));
  return done(r.at.combat.hp <= 0 ? win(story, r, rng) : breathe(story, r)); // 라운드 끝 피해로 넘은 문턱
}

module.exports = { startCombat, phaseCheck, combatChoices, combatLocked, combatTurn, tierOf, dodgeTierOf, damageFor, attackOf, meAgi, TIER_MULT };
