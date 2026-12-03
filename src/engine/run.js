const { createRng, restoreRng } = require('./rng');
const { successChance, rollCheck, formatRoll } = require('./check');
const { fillTemplate, withJosa, TEMPLATE_FALLBACKS } = require('./korean');
const { ZONE_SIZE, REST_POS, GATE_POS, zoneOf, posOf, bottomZone, BAG_SIZE } = require('./story');
const { endRun } = require('./ending');
const { startCombat, combatChoices, combatLocked, combatTurn, attackOf, damageFor, meAgi } = require('./combat');
const { gainXp, wilBonus, canRaise, levelUp, need, STAT_CAP, LEVEL_HP, WIL_HP, CHECK_XP_PER_ZONE } = require('./growth');
const shopModule = () => require('./shop'); // shop.js도 이 파일을 쓰므로 늦게 부른다
const { STATUSES } = require('./status');
const statusList = m => Object.entries(m).map(([id, turns]) => ({ name: STATUSES[id].name, turns }));
const { pickVariant, variantOf, resolve, resolveEffect } = require('./variant');

const pickWeighted = (rng, list, weightOf) => {
  let r = rng.next() * list.reduce((n, x) => n + weightOf(x), 0);
  return list.find(x => (r -= weightOf(x)) < 0) || list[list.length - 1];
};

const bestArmor = (story, run) => run.bag.map(id => story.items[id]).filter(i => i && i.kind === 'armor')
  .reduce((a, b) => (!a || b.armor > a.armor ? b : a), null);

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
    '변주': (variantOf(story, run) || {}).phrase || '',
  };
}

const say = (story, run, who, text) => ({
  ...run, transcript: [...run.transcript, { who, text: fillTemplate(text, varsOf(story, run), TEMPLATE_FALLBACKS) }],
});

const holds = (run, id) => run.bag.includes(id) || (run.themeItemKept && run.themeItem === id);
// 표지 조건: flags 모두, notFlags 하나도 없음, anyFlags 하나라도, themeKept면 주제 물건을 아직 지님
const flagsOk = (run, r) => (r.flags || []).every(f => run.flags.includes(f)) && !(r.notFlags || []).some(f => run.flags.includes(f))
  && (!(r.anyFlags || []).length || r.anyFlags.some(f => run.flags.includes(f))) && (!r.themeKept || run.themeItemKept);

function meets(run, requires) {
  const r = requires || {};
  return flagsOk(run, r)
    && (r.items || []).every(id => holds(run, id))
    && Object.entries(r.stats || {}).every(([k, v]) => (run.stats[k] || 0) >= v)
    && run.gold >= (r.gold || 0)
    && (!r.fromTop || run.start === 1); // 처음부터 내려온 판만
}

// 다음 자리에 올 사건 후보를 서로 다르게 최대 n개 뽑는다. 이번 판에 안 나온 사건이 먼저, 모자라면 나왔던 사건으로 채운다.
// 길에 들어서 있으면 그 길의 사건만 본다. 길이 없는 사건(주제·문·후속)은 어느 길에서나 나온다. 문 사건은 구역의 마지막 층에만 나온다.
function drawEvents(story, run, rng, n) {
  const gateSlot = posOf(run.floor) === GATE_POS;
  const onPath = e => !run.path || !e.path || e.path === run.path;
  const base = story.events.filter(e => e.zones.includes(zoneOf(run.floor)) && meets(run, e.requires) && onPath(e)
    && (!e.theme || (e.theme === run.theme && run.themeItemKept)) && !!e.gate === gateSlot);
  const out = [];
  for (let i = 0; i < n; i++) {
    const left = base.filter(e => !out.includes(e));
    const fresh = left.filter(e => !run.usedEvents.includes(e.id));
    const pool = fresh.length ? fresh : left;
    if (!pool.length) break;
    out.push(pickWeighted(rng, pool, e => e.weight || 1));
  }
  return out;
}
const drawEvent = (story, run, rng) => drawEvents(story, run, rng, 1)[0] ?? null;

const lineOf = (rng, list) => list[Math.floor(rng.next() * list.length)];

function startEvent(story, run, rng, eventId) {
  const ev = story.events.find(e => e.id === eventId);
  const id = pickVariant(ev, rng); // 변주는 사건이 시작될 때 정해 이름으로 저장한다
  const r = { ...run, usedEvents: [...run.usedEvents, ev.id], at: { event: ev.id, step: ev.start }, variant: id ? { event: ev.id, id } : null };
  return say(story, r, 'gm', ev.steps[ev.start].text);
}

const pathsFor = (story, zone) => story.paths.filter(p => p.zones.includes(zone));

// 같은 길에서 다음 사건을 뽑아 시작한다.
const nextInPath = (story, run, rng) => startEvent(story, run, rng, drawEvents(story, run, rng, 1)[0].id);

// 구역의 첫 층과 쉼터 다음 층에서 길 두 개 중 하나를 고르게 한다. 이번 구역에서 안 간 길이 먼저이고, 없으면 구역의 모든 길을 쓴다.
// 후보가 하나뿐이면 갈림길 없이 그 길로 들어간다.
function offerFork(story, run, rng) {
  const all = pathsFor(story, zoneOf(run.floor));
  const left = all.filter(p => !run.zonePaths.includes(p.id));
  const pool = left.length ? left : all;
  if (pool.length < 2) return enterPath(story, run, rng, pool[0].id);
  const first = pool[Math.floor(rng.next() * pool.length)];
  const rest = pool.filter(p => p !== first);
  const second = rest[Math.floor(rng.next() * rest.length)];
  return say(story, { ...run, at: { fork: { paths: [first.id, second.id] } } }, 'gm', lineOf(rng, story.lines.fork));
}

function enterPath(story, run, rng, pathId) {
  const path = story.paths.find(p => p.id === pathId);
  return nextInPath(story, say(story, { ...run, path: pathId, zonePaths: [...run.zonePaths, pathId] }, 'sys', `— ${path.name} —`), rng);
}

// 한 층 내려간다. 구역의 1·6번째 층은 갈림길, 5번째는 쉼터, 10번째는 문 사건, 나머지는 같은 길의 사건이다.
function descend(story, run, rng) {
  const floor = run.floor + 1;
  const pos = posOf(floor);
  const resets = [1, REST_POS, REST_POS + 1, GATE_POS].includes(pos); // 길을 벗어나는 자리
  const r = say(story, { ...run, floor, zonePaths: pos === 1 ? [] : run.zonePaths, path: resets ? null : run.path }, 'sys', `— 지하 ${floor}층 —`);
  if (pos === 1 || pos === REST_POS + 1) return offerFork(story, r, rng);
  if (pos === REST_POS) return shopModule().openShop(story, r, rng);
  if (pos === GATE_POS) return startEvent(story, r, rng, drawEvents(story, r, rng, 1)[0].id);
  return nextInPath(story, r, rng);
}

const atBottom = (story, run) => zoneOf(run.floor) >= bottomZone(story);

// 문 사건이 끝나면 표석(gate)이 이 층으로 바뀐다. 올라갈지 내려갈지 묻는다. 맨 밑 구역에서는 올라가는 길뿐이다.
function offerGate(story, run, rng) {
  return say(story, { ...run, gate: run.floor, at: { gate: true } }, 'gm', lineOf(rng, story.lines.gate));
}
const gateLabels = (story, run) => [...(atBottom(story, run) ? [] : ['내려간다']), '올라간다'];

function offerLevelUp(story, run, rng) {
  const next = run.level + 1;
  if (!STAT_NAMES.some(([k]) => canRaise(run, k))) { // 모든 능력치가 상한이면 체력만 오르고 넘어간다
    return proceed(story, say(story, levelUp(run, null), 'sys', `— 레벨 ${next} — 최대 체력 +${LEVEL_HP}`), rng);
  }
  const r = say(story, { ...run, at: { levelUp: true } }, 'sys', `— 레벨 ${next} —`);
  return say(story, r, 'gm', `${lineOf(rng, story.lines.levelUp)} 최대 체력 +${LEVEL_HP}. 무엇을 기를까?`);
}

// 사건이 끝난 뒤: ① 레벨업 ② 문 사건이었으면 올라갈지 내려갈지(이미 물었으면 문 너머 상점) ③ 다음 층.
function proceed(story, run, rng) {
  if (run.pendingLevels > 0) return offerLevelUp(story, run, rng);
  if (posOf(run.floor) === GATE_POS) return run.gate < run.floor ? offerGate(story, run, rng) : shopModule().openShop(story, run, rng);
  return descend(story, run, rng);
}

const endEvent = proceed;

function startRun(story, { seed, unlockedClassIds, waypoint = 0 }) {
  const rng = createRng(seed);
  const opening = pickWeighted(rng, story.openings, () => 1);
  let run = {
    version: 5, rng: rng.state(), theme: opening.theme, openingId: opening.id, themeItem: opening.themeItem,
    themeItemKept: false, classId: null, stats: { str: 0, agi: 0, per: 0, wil: 0 }, hp: 0, maxHp: 0, gold: 0,
    level: 1, xp: 0, pendingLevels: 0, variant: null, merchantsMet: [], path: null, zonePaths: [],
    start: 1, gate: 0, waypoint, // 시작한 층, 지난 가장 깊은 문의 층, 고른 표석(없으면 0)
    bag: [], flags: [], floor: 0, usedEvents: [], at: { pick: 'class' }, lastFoe: null,
    transcript: [], ended: null, recorded: false,
    unlocked: unlockedClassIds, // not in the brief's Run shape; viewOf needs it to list the class choices
  };
  run = say(story, run, 'gm', opening.text);
  return say(story, run, 'gm', '누구로 내려갈까?');
}

function beginDescent(story, run, classId) {
  const cls = story.classes[classId];
  const rng = restoreRng(run.rng);
  const hp = cls.hp + wilBonus(cls.stats.wil || 0);
  let r = {
    ...run, classId, stats: { str: 0, agi: 0, per: 0, wil: 0, ...cls.stats }, hp, maxHp: hp, bag: [...cls.items],
    themeItemKept: true,
  };
  r = say(story, r, 'me', cls.name);
  const options = startOptions(story, r);
  if (options.length < 2) return beginAt(story, r, 1);
  return say(story, { ...r, at: { start: options } }, 'gm', '어디서부터 내려갈까?');
}

// 시작할 수 있는 층: 1층, 고른 표석의 문 바로 위 구역 첫 층(eff-9), 그 문 너머 첫 층(eff+1). 데이터가 있는 가장 깊은 표석까지만.
function startOptions(story, run) {
  const eff = Math.min(run.waypoint, (bottomZone(story) - 1) * ZONE_SIZE);
  return [1, ...(eff >= 2 * ZONE_SIZE ? [eff - ZONE_SIZE + 1] : []), ...(eff >= ZONE_SIZE ? [eff + 1] : [])];
}

// 1층이면 첫 갈림길. 아니면 표석의 문 g에 선 채로(이미 넘은 문) 표의 레벨업을 쌓고 문 너머 상점으로 간다.
function beginAt(story, run, startFloor) {
  const rng = restoreRng(run.rng);
  if (startFloor === 1) {
    const r = say(story, { ...run, floor: 1 }, 'sys', '— 지하 1층 —');
    return { ...offerFork(story, r, rng), rng: rng.state() };
  }
  const g = startFloor - 1;
  const row = story.waypoints.find(w => w.gate === g);
  let r = { ...run, floor: g, gate: g, start: startFloor, pendingLevels: row.level - 1, gold: row.gold };
  r = say(story, r, 'sys', `— 지하 ${g}층, 문 너머 —`);
  return { ...proceed(story, r, rng), rng: rng.state() };
}

const chanceOf = (run, check) => {
  const success = successChance(run.stats[check.stat] || 0, check.dc);
  return { success, failure: 100 - success };
};

const signed = n => `${n < 0 ? '-' : '+'}${Math.abs(n)}`;

// 직업을 고를 때 이름 아래에 보여 줄 한 줄: 능력치, 체력, 시작 아이템.
const classNote = (story, c) => [
  ...STAT_NAMES.map(([k, name]) => `${name} ${signed(c.stats[k] || 0)}`),
  `체력 ${c.hp + wilBonus(c.stats.wil || 0)}`, // 시작 체력(의지 보너스 포함)
  c.items.map(id => story.items[id].name).join(', '),
].join(' · ');

// 조건이 안 맞아 못 고르는 선택지에 붙일 말: 모자란 능력치·아이템·금화. 다 갖췄으면 null.
// 표시(flag)로 열리는 선택지는 이름을 댈 수 없으니 끝까지 숨긴다(null).
function lockNote(story, run, requires) {
  const r = requires || {};
  if (!flagsOk(run, r) || (r.fromTop && run.start !== 1)) return null; // 못 채울 조건은 이름 없이 숨긴다
  const statName = Object.fromEntries(STAT_NAMES);
  const need = [
    ...Object.entries(r.stats || {}).filter(([k, v]) => (run.stats[k] || 0) < v).map(([k, v]) => `${statName[k]} ${v}`),
    ...(r.items || []).filter(id => !holds(run, id)).map(id => story.items[id].name),
    ...(run.gold < (r.gold || 0) ? [`금화 ${r.gold}`] : []),
  ];
  return need.length ? `${need.join(' · ')} 필요` : null;
}

function viewOf(story, run) {
  let place = '계단 위';
  let choices = [];
  let locked = []; // 조건이 모자라 못 고르는 선택지와 그 이유. 번호가 없고 고를 수 없다
  let lockedAt = null; // 잠긴 선택지를 끼울 자리(선택지 몇 개 뒤). null이면 '가방 보기' 바로 앞
  let status = []; // 내 상태 이상
  let foe = null;  // 싸우는 중인 적의 이름과 체력
  if (run.ended) {
    place = '';
    choices = [{ label: '새 판' }];
  } else if (run.at.pick) {
    choices = run.unlocked.map(id => ({ label: story.classes[id].name, note: classNote(story, story.classes[id]) }));
  } else if (run.at.start) {
    choices = run.at.start.map(f => ({ label: `${f}층부터` }));
  } else if (run.at.drop) {
    place = story.events.find(e => e.id === run.at.drop.event).title;
    choices = [...run.bag.map(id => ({ label: `버린다: ${story.items[id].name}` })),
      { label: `${withJosa(story.items[run.at.drop.item].name, '을/를')} 두고 간다` }];
  } else if (run.at.combat) {
    const c = run.at.combat;
    place = story.events.find(e => e.id === c.event).title;
    choices = combatChoices(story, run).map(({ action, ...choice }) => choice);
    ({ locked, lockedAt } = combatLocked(story, run)); // 쿨타임 중인 기술
    foe = { name: c.enemy.name, hp: Math.max(0, c.hp), maxHp: c.enemy.hp, statuses: statusList(c.foeStatus), ...(c.heavy && c.heavy.tele && { telegraph: true }) };
    status = statusList(c.meStatus);
  } else if (run.at.shop) {
    place = posOf(run.floor) === REST_POS ? '쉼터' : '문 너머';
    const v = shopModule().shopView(story, run);
    choices = v.choices.map(({ action, ...c }) => c);
    locked = v.locked;
    lockedAt = v.lockedAt ?? null;
  } else if (run.at.gate) {
    place = '문';
    choices = gateLabels(story, run).map(label => ({ label }));
  } else if (run.at.fork) {
    place = '갈림길';
    choices = run.at.fork.paths.map(id => story.paths.find(p => p.id === id)).map(p => ({ label: `${p.name} — ${p.text}` }));
  } else if (run.at.levelUp) {
    place = '';
    const row = ([k, name]) => ({ label: `${name} +1`, note: `지금 ${signed(run.stats[k] || 0)}` });
    choices = STAT_NAMES.filter(([k]) => canRaise(run, k)).map(row);
    locked = STAT_NAMES.filter(([k]) => !canRaise(run, k)).map(s => ({ ...row(s), note: `상한 +${STAT_CAP}` }));
  } else if (run.at.event) {
    const ev = story.events.find(e => e.id === run.at.event);
    const all = ev.steps[run.at.step].choices;
    place = ev.title;
    choices = all.filter(c => meets(run, c.requires))
      .map(c => ({ label: c.label, chance: c.check ? chanceOf(run, c.check) : null }));
    locked = all.filter(c => !meets(run, c.requires))
      .map(c => ({ label: c.label, note: lockNote(story, run, c.requires) })).filter(c => c.note);
  }
  choices = choices.map((c, i) => ({ id: String(i + 1), chance: null, ...c }));
  if (!run.ended && !run.at.pick) choices.push({ id: '0', label: '가방 보기', chance: null });
  return {
    header: { floor: run.floor, place, hp: Math.max(0, run.hp), maxHp: run.maxHp },
    transcript: run.transcript, choices, locked, lockedAt, foe, status, ended: run.ended, sheet: sheetOf(story, run),
    gold: run.at.shop && !run.ended ? run.gold : null, // 상점에서만 보인다
  };
}

const STAT_NAMES = [['str', '힘'], ['agi', '민첩'], ['per', '감지'], ['wil', '의지']];

// 아이템의 효과를 짧게: 가방 팝업과 상점이 같이 쓴다.
function itemNote(i) {
  const statName = Object.fromEntries(STAT_NAMES);
  if (i.kind === 'weapon') return `피해 ${2 + (i.damage || 0)} · ${statName[i.stat || 'str']}`;
  if (i.kind === 'armor') return `받는 피해 -${i.armor}`;
  if (i.cure) return [i.cure === 'bleed' ? '출혈 멈춤' : `${STATUSES[i.cure].name} 풀기`, i.heal && `체력 +${i.heal}`, i.healPct && `최대 체력의 ${i.healPct}% 회복`].filter(Boolean).join(' · ');
  return i.heal ? `체력 +${i.heal}` : '';
}

// 가방·상태 팝업에 그릴 내용. 직업을 고르기 전과 판이 끝난 뒤에는 없다.
function sheetOf(story, run) {
  if (run.ended || run.at.pick) return null;
  const weapon = bestWeapon(story, run);
  const armor = bestArmor(story, run);
  const note = i => itemNote(i);
  const atk = attackOf(story, run);
  return {
    className: story.classes[run.classId].name,
    level: run.level, xp: run.xp, xpToNext: need(run.level + run.pendingLevels),
    stats: STAT_NAMES.map(([k, name]) => ({ name, value: run.stats[k] })),
    combat: { hit: atk.mod, damage: [damageFor('graze', atk.base), damageFor('deep', atk.base)], evade: run.at.combat ? meAgi(story, run) : run.stats.agi || 0,
      crit: atk.critMin, resist: run.stats.wil || 0, armor: (armor && armor.armor) || 0 },
    hp: run.hp, maxHp: run.maxHp, gold: run.gold, bagSize: BAG_SIZE,
    theme: run.themeItemKept ? story.items[run.themeItem].name : null,
    bag: run.bag.map(id => story.items[id]).map((i, n) => {
      const blocked = useBlock(story, run, n);
      return { name: i.name, note: note(i), using: i === weapon || i === armor, usable: blocked === '', blocked: blocked || '' };
    }),
  };
}

// 가방의 n번째 회복 아이템을 지금 쓸 수 있는가: 쓸 수 있으면 '', 못 쓰면 그 이유, 회복 아이템이 아니면 null.
function useBlock(story, run, n) {
  const item = story.items[run.bag[n]];
  if (run.ended || !item || item.kind !== 'consumable' || !(item.heal > 0 || item.cure)) return null;
  if (run.at.combat) return '싸움 중에는 전투의 아이템으로 쓴다'; // 한 턴이 든다
  if (item.cure) return '싸움 중에만 쓴다'; // 상태를 푸는 약은 싸움에서만
  if (!(run.at.event || run.at.fork || run.at.gate || run.at.levelUp || run.at.shop)) return null; // 가방이 가득 차 버릴 것을 고르는 중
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

// 결과로 얻은 능력치·경험치를 한 줄로("민첩 +1 · 경험치 +5"). 없으면 빈 글.
function gainText(before, after, effects) {
  const name = Object.fromEntries(STAT_NAMES);
  const parts = effects.filter(e => 'stat' in e)
    .map(e => (after.stats[e.stat] > before.stats[e.stat] ? `${name[e.stat]} +1` : `${name[e.stat]} 상한`));
  const xp = effects.filter(e => 'xp' in e).reduce((n, e) => n + e.xp, 0);
  if (xp) parts.push(`경험치 +${xp}`);
  return parts.join(' · ');
}

// Applies one outcome's effects; with a full bag the first extra item comes back as `pendingDrop`.
function applyEffects(run, effects) {
  let r = { ...run, bag: [...run.bag], flags: [...run.flags] };
  let pendingDrop = null;
  for (const e of effects) {
    if ('xp' in e) r = gainXp(r, e.xp);
    else if ('stat' in e) { // 배움 보상: 능력치 +1(상한이면 그대로), 의지는 레벨업처럼 체력도
      if (!canRaise(r, e.stat)) continue;
      const value = (r.stats[e.stat] || 0) + 1;
      r.stats = { ...r.stats, [e.stat]: value };
      if (e.stat === 'wil' && value >= 1) { r.maxHp += WIL_HP; r.hp += WIL_HP; }
    } else if ('hp' in e) r.hp = Math.min(r.maxHp, r.hp + e.hp);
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

// Moves on after an outcome: next step, event end (-> next floor), combat.
function advance(story, run, rng, next, eventId) {
  if (typeof next === 'string') {
    const text = story.events.find(e => e.id === eventId).steps[next].text;
    return say(story, { ...run, at: { event: eventId, step: next } }, 'gm', text);
  }
  if (next && next.end) return endRun(story, run, next.end); // 보스 사건의 승리
  if (next && next.combat) return startCombat(story, run, resolve(story, run, next.combat), next.then, eventId);
  return endEvent(story, run, rng);
}

function choose(story, run, choiceId) {
  if (run.ended || !viewOf(story, run).choices.some(c => c.id === choiceId)) return run;
  if (choiceId === '0') return run; // 가방·상태는 대화에 쌓지 않는다. 화면이 view.sheet를 팝업으로 보여 준다
  const n = Number(choiceId) - 1;
  if (run.at.pick) return beginDescent(story, run, run.unlocked[n]);
  if (run.at.start) return beginAt(story, say(story, run, 'me', `${run.at.start[n]}층부터`), run.at.start[n]);

  if (run.at.combat) return combatTurn(story, run, combatChoices(story, run)[n].action);

  const rng = restoreRng(run.rng);
  const done = r => ({ ...r, rng: rng.state() });
  const label = () => viewOf(story, run).choices[n].label;

  if (run.at.shop) return done(shopModule().shopChoose(story, run, n, rng));
  if (run.at.gate) {
    const r = say(story, run, 'me', label());
    return done(label() === '올라간다' ? endRun(story, r, 'escape') : shopModule().openShop(story, r, rng));
  }
  if (run.at.fork) {
    const pathId = run.at.fork.paths[n];
    return done(enterPath(story, say(story, run, 'me', story.paths.find(p => p.id === pathId).name), rng, pathId));
  }
  if (run.at.levelUp) {
    const stat = STAT_NAMES.map(([k]) => k).filter(k => canRaise(run, k))[n];
    return done(proceed(story, levelUp(say(story, run, 'me', label()), stat), rng));
  }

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
    if (roll.success) r = gainXp(r, CHECK_XP_PER_ZONE * zoneOf(r.floor));
  }
  r = say(story, r, 'gm', outcome.text);
  const effects = (outcome.effects || []).map(e => resolveEffect(story, r, e));
  const applied = applyEffects(r, effects);
  const gained = gainText(r, applied.run, effects);
  r = applied.run;
  if (r.hp <= 0) return done(endRun(story, r, 'death'));
  if (gained) r = say(story, r, 'sys', gained);
  if (applied.pendingDrop) {
    r = { ...r, at: { drop: { item: applied.pendingDrop, then: outcome.next, event: ev.id } } };
    return done(say(story, r, 'gm', '가방이 가득 찼다. 무엇을 버릴까?'));
  }
  return done(advance(story, r, rng, outcome.next, ev.id));
}

// Only an in-progress run (past the class pick) can be given up; anything else comes back unchanged.
const giveUp = (story, run) => (run.ended || run.at.pick || run.at.start ? run : endRun(story, run, 'giveup'));

// Guards against a save written by an older story: null unless every reference still exists.
function resumeRun(story, saved) {
  const r = saved;
  if (!r || typeof r !== 'object' || r.version !== 5 || !r.at || typeof r.at !== 'object') return null;
  const has = (map, id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(map, id);
  const eventOf = id => story.events.find(e => e.id === id);
  const stepOk = (ev, step) => !!ev && has(ev.steps, step);
  if (!Array.isArray(r.bag) || !Array.isArray(r.unlocked) || !r.unlocked.every(id => has(story.classes, id))) return null;
  if (!story.openings.some(o => o.id === r.openingId) || !has(story.items, r.themeItem)) return null;
  if (!r.bag.every(id => has(story.items, id)) || (r.lastFoe !== null && !has(story.enemies, r.lastFoe))) return null;
  const pathOk = id => story.paths.some(p => p.id === id && p.zones.includes(zoneOf(r.floor))); // 지금 구역에 있는 길만
  if (r.path !== null && !pathOk(r.path)) return null;
  if (!Number.isInteger(r.start) || r.start % ZONE_SIZE !== 1 || r.start > r.floor + 1) return null; // 1층 아니면 어느 구역의 첫 층. 깊은 시작은 문 층보다 한 층 위까지
  if (!Number.isInteger(r.waypoint) || r.waypoint < 0 || r.waypoint % ZONE_SIZE !== 0) return null;
  if (!Number.isInteger(r.gate) || r.gate < 0 || r.gate % ZONE_SIZE !== 0 || r.gate > r.floor) return null; // 지난 문의 층
  if (!Array.isArray(r.zonePaths) || !r.zonePaths.every(pathOk)) return null;
  if (r.variant) { // 없어진 변주를 가리키는 저장 판은 새 판으로
    const ev = eventOf(r.variant.event);
    if (!ev || !(ev.variants || []).some(v => v.id === r.variant.id)) return null;
  }
  const { at } = r;
  if (at.pick) return r.classId === null ? r : null;
  if (!has(story.classes, r.classId)) return null;
  if (at.done) return r.ended ? r : null;
  if (at.start) return r.floor === 0 && Array.isArray(at.start) && at.start.join() === startOptions(story, r).join() ? r : null;
  if (at.event) return stepOk(eventOf(at.event), at.step) ? r : null;
  if (at.gate) return posOf(r.floor) === GATE_POS && r.gate === r.floor ? r : null;
  if (at.fork) return Array.isArray(at.fork.paths) && at.fork.paths.length === 2 && at.fork.paths.every(pathOk) ? r : null;
  if (at.levelUp) return r.pendingLevels > 0 ? r : null;
  if (at.shop) {
    const s = at.shop;
    return story.merchants.some(m => m.id === s.merchant) && Array.isArray(s.stock) && s.stock.every(id => has(story.items, id))
      && Array.isArray(r.merchantsMet) ? r : null;
  }
  if (at.drop) return has(story.items, at.drop.item) && eventOf(at.drop.event) ? r : null;
  if (at.combat) {
    const c = at.combat;
    const ev = eventOf(c.event);
    const statusOk = m => !!m && typeof m === 'object' && Object.entries(m).every(([id, n]) => has(STATUSES, id) && Number.isInteger(n) && n > 0);
    const countOk = n => Number.isInteger(n) && n >= 0; // 쿨타임과 겨눔
    const heavyOk = h => h === null || (!!h && typeof h === 'object' && countOk(h.left) && typeof h.tele === 'boolean' && (!h.tele || h.left === 0)); // 큰 일격 예고
    const phase = c.phase ?? 0; // 옛 저장에는 없다
    const phaseOk = Number.isInteger(phase) && phase >= 0 && has(story.enemies, c.enemy && c.enemy.id) && phase <= (story.enemies[c.enemy.id].phases || []).length
      && (c.rest === undefined || typeof c.rest === 'boolean');
    return phaseOk && c.enemy && has(story.enemies, c.enemy.id) && ev && (c.then === null || stepOk(ev, c.then)) && statusOk(c.foeStatus) && statusOk(c.meStatus)
      && countOk(c.cooldown) && countOk(c.aim) && heavyOk(c.heavy) ? { ...r, at: { combat: { ...c, phase, rest: c.rest ?? false } } } : null;
  }
  return null;
}

module.exports = {
  giveUp, resumeRun, startRun, beginDescent, beginAt, startOptions, viewOf, drawEvent, drawEvents, varsOf, say, choose, advance, bestWeapon, useItem,
  startEvent, offerFork, enterPath, pathsFor, descend, proceed, endEvent, bestArmor, itemNote,
};
