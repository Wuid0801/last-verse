const { withJosa } = require('./korean');
const { successChance, rollCheck, formatRoll } = require('./check');
const { restoreRng } = require('./rng');
const { endRun } = require('./ending');
const { gainXp } = require('./growth');

// run.js requires this file, so it is required lazily to avoid a circular-export hole.
const runModule = () => require('./run');

function startCombat(story, run, enemyId, then, eventId) {
  const enemy = story.enemies[enemyId];
  const r = {
    ...run, lastFoe: enemy.id, // id, not name: varsOf looks lastFoe up in story.enemies
    at: { combat: { enemy, hp: enemy.hp, then: then ?? null, event: eventId, itemMenu: false, firstTurn: true } },
  };
  return runModule().say(story, r, 'gm', `${withJosa(enemy.name, '이/가')} 앞을 막는다.`);
}

// No weapon: str, damage 2 + 0. 첫 턴에는 감지 보정을 더한다(감지 무기면 겹치지 않게 더하지 않는다).
function attackOf(story, run) {
  const w = runModule().bestWeapon(story, run);
  const stat = (w && w.stat) || 'str';
  const first = run.at.combat.firstTurn && stat !== 'per' ? run.stats.per || 0 : 0;
  return { mod: (run.stats[stat] || 0) + first, damage: 2 + ((w && w.damage) || 0) };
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

const consumables = (story, run) => run.bag.filter(id => story.items[id].kind === 'consumable');

// 방어하다가 적의 공격을 피하면 이만큼 되받아친다. 방어가 시간만 끄는 선택지가 되지 않게 한다.
const COUNTER = 2;

// Choice = { label, chance, action }; viewOf adds the ids.
function combatChoices(story, run) {
  const { enemy, itemMenu } = run.at.combat;
  const agi = run.stats.agi || 0;
  const pct = (mod, dc) => { const success = successChance(mod, dc); return { success, failure: 100 - success }; };
  if (itemMenu) {
    return [...consumables(story, run).map(id => ({ label: story.items[id].name, chance: null, action: { item: id } })),
      { label: '돌아간다', chance: null, action: 'back' }];
  }
  return [
    { label: '공격', chance: pct(attackOf(story, run).mod, enemy.defense), action: 'attack' },
    { label: '방어', chance: pct(agi + 5, enemy.attack.dc), action: 'defend', note: `피하면 반격 ${COUNTER} 피해` },
    ...(consumables(story, run).length ? [{ label: '아이템', chance: null, action: 'item' }] : []),
    { label: '도망', chance: pct(agi, enemy.attack.dc), action: 'flee' },
  ];
}

function enemyTurn(story, run, rng, bonus) {
  const { say } = runModule();
  const { enemy } = run.at.combat;
  const roll = rollCheck(rng, (run.stats.agi || 0) + bonus, enemy.attack.dc);
  let r = say(story, run, 'roll', formatRoll(roll));
  if (roll.success) {
    r = say(story, r, 'gm', `${enemy.name}의 공격을 피했다.`);
    if (!bonus) return r; // bonus가 있으면 방어 중이다
    return say(story, { ...r, at: { combat: { ...r.at.combat, hp: r.at.combat.hp - COUNTER } } }, 'gm', `빈틈을 찌른다. ${COUNTER} 피해.`);
  }
  const armor = runModule().bestArmor(story, r);
  const damage = Math.max(1, enemy.attack.damage - ((armor && armor.armor) || 0)); // 방어구가 있어도 1은 받는다
  return say(story, { ...r, hp: r.hp - damage }, 'gm', `${withJosa(enemy.name, '이/가')} 덮친다. 체력 ${damage} 감소.`);
}

function combatTurn(story, run, action) {
  const { say, advance } = runModule();
  const rng = restoreRng(run.rng);
  const { enemy, event } = run.at.combat;
  const done = r => ({ ...r, rng: rng.state() });
  const label = typeof action === 'object' ? story.items[action.item].name
    : { attack: '공격', defend: '방어', item: '아이템', flee: '도망', back: '돌아간다' }[action];
  let r = say(story, run, 'me', label);
  let bonus = 0;

  if (action === 'item' || action === 'back') {
    return done({ ...r, at: { combat: { ...run.at.combat, itemMenu: action === 'item' } } });
  }
  if (action === 'attack') {
    const { mod, damage } = attackOf(story, run);
    const roll = rollCheck(rng, mod, enemy.defense);
    r = say(story, r, 'roll', formatRoll(roll));
    if (roll.success) {
      const hp = run.at.combat.hp - damage;
      r = say(story, { ...r, at: { combat: { ...run.at.combat, hp } } }, 'gm', `${withJosa(enemy.name, '을/를')} 벤다. ${damage} 피해.`);
      if (hp <= 0) return done(win(story, r, rng));
    } else r = say(story, r, 'gm', '빗나갔다.');
  } else if (action === 'defend') {
    bonus = 5;
    r = say(story, r, 'gm', '몸을 낮추고 막을 자세를 잡는다.');
  } else if (action === 'flee') {
    const roll = rollCheck(rng, run.stats.agi || 0, enemy.attack.dc);
    r = say(story, r, 'roll', formatRoll(roll));
    if (roll.success) return done(advance(story, say(story, r, 'gm', '등을 돌려 달아났다.'), rng, null, event));
    r = say(story, r, 'gm', '달아나지 못했다.');
  } else { // { item: id }
    const item = story.items[action.item];
    const i = r.bag.indexOf(action.item);
    if (i < 0) return run;
    r = say(story, { ...r, hp: Math.min(r.maxHp, r.hp + item.heal), bag: r.bag.filter((_, j) => j !== i),
      at: { combat: { ...run.at.combat, itemMenu: false } } }, 'gm', `${withJosa(item.name, '을/를')} 쓴다. 체력 ${item.heal} 회복.`);
  }
  r = { ...r, at: { combat: { ...r.at.combat, firstTurn: false } } }; // 한 턴이 지났다
  r = enemyTurn(story, r, rng, bonus);
  if (r.at.combat.hp <= 0) return done(win(story, r, rng)); // 반격으로 쓰러뜨렸다
  return done(r.hp <= 0 ? endRun(story, r, 'death') : r);
}

module.exports = { startCombat, combatChoices, combatTurn };
