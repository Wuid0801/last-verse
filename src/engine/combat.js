const { withJosa } = require('./korean');
const { successChance, rollCheck, formatRoll } = require('./check');
const { restoreRng } = require('./rng');
const { endRun } = require('./ending');

// run.js requires this file, so it is required lazily to avoid a circular-export hole.
const runModule = () => require('./run');

function startCombat(story, run, enemyId, then, eventId) {
  const enemy = story.enemies[enemyId];
  const r = {
    ...run, lastFoe: enemy.id, // id, not name: varsOf looks lastFoe up in story.enemies
    at: { combat: { enemy, hp: enemy.hp, then: then ?? null, event: eventId, itemMenu: false } },
  };
  return runModule().say(story, r, 'gm', `${withJosa(enemy.name, '이/가')} 앞을 막는다.`);
}

// No weapon: str, damage 2 + 0.
function attackOf(story, run) {
  const w = runModule().bestWeapon(story, run);
  return { mod: run.stats[(w && w.stat) || 'str'] || 0, damage: 2 + ((w && w.damage) || 0) };
}

const consumables = (story, run) => run.bag.filter(id => story.items[id].kind === 'consumable');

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
    { label: '방어', chance: pct(agi + 5, enemy.attack.dc), action: 'defend' },
    ...(consumables(story, run).length ? [{ label: '아이템', chance: null, action: 'item' }] : []),
    { label: '도망', chance: pct(agi, enemy.attack.dc), action: 'flee' },
  ];
}

function enemyTurn(story, run, rng, bonus) {
  const { say } = runModule();
  const { enemy } = run.at.combat;
  const roll = rollCheck(rng, (run.stats.agi || 0) + bonus, enemy.attack.dc);
  let r = say(story, run, 'roll', formatRoll(roll));
  if (roll.success) return say(story, r, 'gm', `${enemy.name}의 공격을 피했다.`);
  r = say(story, { ...r, hp: r.hp - enemy.attack.damage }, 'gm',
    `${withJosa(enemy.name, '이/가')} 덮친다. 체력 ${enemy.attack.damage} 감소.`);
  return r;
}

function combatTurn(story, run, action) {
  const { say, advance } = runModule();
  const rng = restoreRng(run.rng);
  const { enemy, then, event } = run.at.combat;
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
      if (hp <= 0) return done(advance(story, say(story, r, 'gm', `${withJosa(enemy.name, '이/가')} 쓰러졌다.`), rng, then, event));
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
  r = enemyTurn(story, r, rng, bonus);
  return done(r.hp <= 0 ? endRun(story, r, 'death') : r);
}

module.exports = { startCombat, combatChoices, combatTurn };
