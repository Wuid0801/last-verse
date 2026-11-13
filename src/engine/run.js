const { createRng, restoreRng } = require('./rng');
const { successChance, rollCheck, formatRoll } = require('./check');
const { fillTemplate, withJosa, TEMPLATE_FALLBACKS } = require('./korean');
const { FLOORS, EVENTS_PER_FLOOR, BAG_SIZE } = require('./story');
const { endRun } = require('./ending');
const { startCombat, combatChoices, combatTurn } = require('./combat');

const pickWeighted = (rng, list, weightOf) => {
  let r = rng.next() * list.reduce((n, x) => n + weightOf(x), 0);
  return list.find(x => (r -= weightOf(x)) < 0) || list[list.length - 1];
};

const score = (run, w) => (w.damage || 0) + (run.stats[w.stat || 'str'] || 0);
const bestWeapon = (story, run) => run.bag.map(id => story.items[id]).filter(i => i && i.kind === 'weapon')
  .reduce((a, b) => (!a || score(run, b) > score(run, a) || (score(run, b) === score(run, a) && (b.damage || 0) > (a.damage || 0)) ? b : a), null);

function varsOf(story, run) {
  const best = bestWeapon(story, run);
  const foe = run.lastFoe && story.enemies[run.lastFoe];
  const theme = run.themeItemKept && story.items[run.themeItem];
  return {
    '층': String(run.floor), '무기': best ? best.name : '', '마지막 적': foe ? foe.name : '',
    '주제 물건': theme ? theme.name : '', '금화': String(run.gold),
  };
}

const say = (story, run, who, text) => ({
  ...run, transcript: [...run.transcript, { who, text: fillTemplate(text, varsOf(story, run), TEMPLATE_FALLBACKS) }],
});

function meets(run, requires) {
  const r = requires || {};
  const has = id => run.bag.includes(id) || (run.themeItemKept && run.themeItem === id);
  return (r.flags || []).every(f => run.flags.includes(f))
    && !(r.notFlags || []).some(f => run.flags.includes(f))
    && (r.items || []).every(has)
    && Object.entries(r.stats || {}).every(([k, v]) => (run.stats[k] || 0) >= v)
    && run.gold >= (r.gold || 0);
}

function drawEvent(story, run, rng) {
  const lastSlot = run.floor === FLOORS && run.eventsOnFloor === EVENTS_PER_FLOOR - 1;
  const base = story.events.filter(e => e.floors.includes(run.floor) && meets(run, e.requires)
    && (!e.theme || (e.theme === run.theme && run.themeItemKept)) && !!e.exit === lastSlot);
  const fresh = base.filter(e => !run.usedEvents.includes(e.id));
  const pool = fresh.length ? fresh : base;
  return pool.length ? pickWeighted(rng, pool, e => e.weight || 1) : null;
}

function startRun(story, { seed, unlockedClassIds }) {
  const rng = createRng(seed);
  const opening = pickWeighted(rng, story.openings, () => 1);
  let run = {
    version: 1, rng: rng.state(), theme: opening.theme, openingId: opening.id, themeItem: opening.themeItem,
    themeItemKept: false, classId: null, stats: { str: 0, agi: 0, per: 0, wil: 0 }, hp: 0, maxHp: 0, gold: 0,
    bag: [], flags: [], floor: 0, eventsOnFloor: 0, usedEvents: [], at: { pick: 'class' }, lastFoe: null,
    transcript: [], ended: null, recorded: false,
    unlocked: unlockedClassIds, // not in the brief's Run shape; viewOf needs it to list the class choices
  };
  run = say(story, run, 'gm', opening.text);
  return say(story, run, 'gm', '누구로 내려갈까?');
}

function beginDescent(story, run, classId) {
  const cls = story.classes[classId];
  const rng = restoreRng(run.rng);
  let r = {
    ...run, classId, stats: { ...cls.stats }, hp: cls.hp, maxHp: cls.hp, bag: [...cls.items],
    themeItemKept: true, floor: 1, eventsOnFloor: 0,
  };
  r = say(story, r, 'me', cls.name);
  r = say(story, r, 'sys', '— 지하 1층 —');
  const ev = drawEvent(story, r, rng);
  r = { ...r, usedEvents: [...r.usedEvents, ev.id], at: { event: ev.id, step: ev.start }, rng: rng.state() };
  return say(story, r, 'gm', ev.steps[ev.start].text);
}

const chanceOf = (run, check) => {
  const success = successChance(run.stats[check.stat] || 0, check.dc);
  return { success, failure: 100 - success };
};

function viewOf(story, run) {
  let place = '계단 위';
  let choices = [];
  if (run.ended) {
    place = '';
    choices = [{ label: '새 판' }];
  } else if (run.at.pick) {
    choices = run.unlocked.map(id => ({ label: story.classes[id].name }));
  } else if (run.at.drop) {
    place = story.events.find(e => e.id === run.at.drop.event).title;
    choices = [...run.bag.map(id => ({ label: `버린다: ${story.items[id].name}` })),
      { label: `${withJosa(story.items[run.at.drop.item].name, '을/를')} 두고 간다` }];
  } else if (run.at.combat) {
    place = story.events.find(e => e.id === run.at.combat.event).title;
    choices = combatChoices(story, run).map(({ action, ...c }) => c);
  } else if (run.at.event) {
    const ev = story.events.find(e => e.id === run.at.event);
    place = ev.title;
    choices = ev.steps[run.at.step].choices.filter(c => meets(run, c.requires))
      .map(c => ({ label: c.label, chance: c.check ? chanceOf(run, c.check) : null }));
  }
  choices = choices.map((c, i) => ({ id: String(i + 1), chance: null, ...c }));
  if (!run.ended && !run.at.pick) choices.push({ id: '0', label: '가방 보기', chance: null });
  return { header: { floor: run.floor, place, hp: Math.max(0, run.hp), maxHp: run.maxHp }, transcript: run.transcript, choices, ended: run.ended, sheet: sheetOf(story, run) };
}

const STAT_NAMES = [['str', '힘'], ['agi', '민첩'], ['per', '감지'], ['wil', '의지']];

// 가방·상태 팝업에 그릴 내용. 직업을 고르기 전과 판이 끝난 뒤에는 없다.
function sheetOf(story, run) {
  if (run.ended || run.at.pick) return null;
  const using = bestWeapon(story, run);
  const statName = Object.fromEntries(STAT_NAMES);
  const note = i => (i.kind === 'weapon' ? `피해 ${2 + (i.damage || 0)} · ${statName[i.stat || 'str']}` : i.heal ? `체력 +${i.heal}` : '');
  return {
    className: story.classes[run.classId].name,
    stats: STAT_NAMES.map(([k, name]) => ({ name, value: run.stats[k] })),
    hp: run.hp, maxHp: run.maxHp, gold: run.gold, bagSize: BAG_SIZE,
    theme: run.themeItemKept ? story.items[run.themeItem].name : null,
    bag: run.bag.map(id => story.items[id]).map((i, n) => {
      const blocked = useBlock(story, run, n);
      return { name: i.name, note: note(i), using: i === using, usable: blocked === '', blocked: blocked || '' };
    }),
  };
}

// 가방의 n번째 회복 아이템을 지금 쓸 수 있는가: 쓸 수 있으면 '', 못 쓰면 그 이유, 회복 아이템이 아니면 null.
function useBlock(story, run, n) {
  const item = story.items[run.bag[n]];
  if (run.ended || !item || item.kind !== 'consumable' || !(item.heal > 0)) return null;
  if (run.at.combat) return '싸움 중에는 전투의 아이템으로 쓴다'; // 한 턴이 든다
  if (!run.at.event) return null; // 가방이 가득 차 버릴 것을 고르는 중
  return run.hp < run.maxHp ? '' : '체력이 가득하다';
}
const canUse = (story, run, n) => useBlock(story, run, n) === '';

// 싸움 밖에서 가방 팝업으로 회복 아이템을 쓴다. 턴이 지나지 않는다. 쓸 수 없으면 run을 그대로 돌려준다.
function useItem(story, run, n) {
  if (!canUse(story, run, n)) return run;
  const item = story.items[run.bag[n]];
  const hp = Math.min(run.maxHp, run.hp + item.heal);
  return say(story, { ...run, hp, bag: run.bag.filter((_, j) => j !== n) }, 'sys', `${withJosa(item.name, '을/를')} 썼다. 체력 +${hp - run.hp}`);
}

// Applies one outcome's effects; with a full bag the first extra item comes back as `pendingDrop`.
function applyEffects(run, effects) {
  const r = { ...run, bag: [...run.bag], flags: [...run.flags] };
  let pendingDrop = null;
  for (const e of effects) {
    if ('hp' in e) r.hp = Math.min(r.maxHp, r.hp + e.hp);
    else if ('maxHp' in e) { r.maxHp += e.maxHp; r.hp = Math.min(r.hp, r.maxHp); }
    else if ('gold' in e) r.gold = Math.max(0, r.gold + e.gold);
    else if ('addItem' in e) {
      if (r.bag.length < BAG_SIZE) r.bag.push(e.addItem);
      else pendingDrop = pendingDrop || e.addItem;
    } else if ('removeItem' in e) { const i = r.bag.indexOf(e.removeItem); if (i >= 0) r.bag.splice(i, 1); }
    else if ('setFlag' in e) { if (!r.flags.includes(e.setFlag)) r.flags.push(e.setFlag); }
    else if ('clearFlag' in e) r.flags = r.flags.filter(f => f !== e.clearFlag);
    else if (e.loseThemeItem) r.themeItemKept = false;
  }
  return { run: r, pendingDrop };
}

// Moves on after an outcome: next step, event end (-> next event / next floor), combat or escape.
function advance(story, run, rng, next, eventId) {
  if (typeof next === 'string') {
    const text = story.events.find(e => e.id === eventId).steps[next].text;
    return say(story, { ...run, at: { event: eventId, step: next } }, 'gm', text);
  }
  if (next && next.end) return endRun(story, run, next.end);
  if (next && next.combat) return startCombat(story, run, next.combat, next.then, eventId);
  let r = { ...run, eventsOnFloor: run.eventsOnFloor + 1 };
  if (r.eventsOnFloor === EVENTS_PER_FLOOR) {
    if (r.floor === FLOORS) return endRun(story, r, 'escape');
    r = say(story, { ...r, floor: r.floor + 1, eventsOnFloor: 0 }, 'sys', `— 지하 ${r.floor + 1}층 —`);
  }
  const ev = drawEvent(story, r, rng);
  r = { ...r, usedEvents: [...r.usedEvents, ev.id], at: { event: ev.id, step: ev.start } };
  return say(story, r, 'gm', ev.steps[ev.start].text);
}

function choose(story, run, choiceId) {
  if (run.ended || !viewOf(story, run).choices.some(c => c.id === choiceId)) return run;
  if (choiceId === '0') return run; // 가방·상태는 대화에 쌓지 않는다. 화면이 view.sheet를 팝업으로 보여 준다
  const n = Number(choiceId) - 1;
  if (run.at.pick) return beginDescent(story, run, run.unlocked[n]);

  if (run.at.combat) return combatTurn(story, run, combatChoices(story, run)[n].action);

  const rng = restoreRng(run.rng);
  const done = r => ({ ...r, rng: rng.state() });

  if (run.at.drop) {
    const { item, then, event } = run.at.drop;
    let r = say(story, run, 'me', viewOf(story, run).choices[n].label);
    if (n < run.bag.length) r = { ...r, bag: [...r.bag.filter((_, i) => i !== n), item] };
    return done(advance(story, r, rng, then, event));
  }

  const ev = story.events.find(e => e.id === run.at.event);
  const choice = ev.steps[run.at.step].choices.filter(c => meets(run, c.requires))[n];
  let r = say(story, run, 'me', choice.label);
  let outcome = choice.outcome;
  if (choice.check) {
    const roll = rollCheck(rng, r.stats[choice.check.stat] || 0, choice.check.dc);
    r = say(story, r, 'roll', formatRoll(roll));
    outcome = roll.success ? choice.success : choice.failure;
  }
  r = say(story, r, 'gm', outcome.text);
  const applied = applyEffects(r, outcome.effects || []);
  r = applied.run;
  if (r.hp <= 0) return done(endRun(story, r, 'death'));
  if (applied.pendingDrop) {
    r = { ...r, at: { drop: { item: applied.pendingDrop, then: outcome.next, event: ev.id } } };
    return done(say(story, r, 'gm', '가방이 가득 찼다. 무엇을 버릴까?'));
  }
  return done(advance(story, r, rng, outcome.next, ev.id));
}

// Only an in-progress run (past the class pick) can be given up; anything else comes back unchanged.
const giveUp = (story, run) => (run.ended || run.at.pick ? run : endRun(story, run, 'giveup'));

// Guards against a save written by an older story: null unless every reference still exists.
function resumeRun(story, saved) {
  const r = saved;
  if (!r || typeof r !== 'object' || r.version !== 1 || !r.at || typeof r.at !== 'object') return null;
  const has = (map, id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(map, id);
  const eventOf = id => story.events.find(e => e.id === id);
  const stepOk = (ev, step) => !!ev && has(ev.steps, step);
  if (!Array.isArray(r.bag) || !Array.isArray(r.unlocked) || !r.unlocked.every(id => has(story.classes, id))) return null;
  if (!story.openings.some(o => o.id === r.openingId) || !has(story.items, r.themeItem)) return null;
  if (!r.bag.every(id => has(story.items, id)) || (r.lastFoe !== null && !has(story.enemies, r.lastFoe))) return null;
  const { at } = r;
  if (at.pick) return r.classId === null ? r : null;
  if (!has(story.classes, r.classId)) return null;
  if (at.done) return r.ended ? r : null;
  if (at.event) return stepOk(eventOf(at.event), at.step) ? r : null;
  if (at.drop) return has(story.items, at.drop.item) && eventOf(at.drop.event) ? r : null;
  if (at.combat) {
    const c = at.combat;
    const ev = eventOf(c.event);
    return c.enemy && has(story.enemies, c.enemy.id) && ev && (c.then === null || stepOk(ev, c.then)) ? r : null;
  }
  return null;
}

module.exports = { giveUp, resumeRun, startRun, beginDescent, viewOf, drawEvent, varsOf, say, choose, advance, bestWeapon, useItem };
