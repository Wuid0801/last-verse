const fs = require('fs');
const path = require('path');
const { PAIRS, TEMPLATE_VARS } = require('./korean');

const FLOORS = 5;
const EVENTS_PER_FLOOR = 4;
const BAG_SIZE = 6;
const STATS = ['str', 'agi', 'per', 'wil'];
const EFFECT_KEYS = ['hp', 'maxHp', 'gold', 'addItem', 'removeItem', 'setFlag', 'clearFlag', 'loseThemeItem'];

function readArray(file) {
  if (!fs.existsSync(file)) return [];
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${path.basename(file)}: ${e.message}`);
  }
}

function byId(list, name, loadErrors) {
  const out = {};
  for (const x of list) {
    if (out[x.id]) loadErrors.push(`${name}: 중복 id '${x.id}'`);
    out[x.id] = x;
  }
  return out;
}

function loadStory(dir) {
  const loadErrors = [];
  const eventsDir = path.join(dir, 'events');
  const eventFiles = fs.existsSync(eventsDir)
    ? fs.readdirSync(eventsDir).filter(f => f.endsWith('.json')).sort() : [];
  return {
    classes: byId(readArray(path.join(dir, 'classes.json')), 'classes', loadErrors),
    items: byId(readArray(path.join(dir, 'items.json')), 'items', loadErrors),
    enemies: byId(readArray(path.join(dir, 'enemies.json')), 'enemies', loadErrors),
    events: eventFiles.flatMap(f => readArray(path.join(eventsDir, f))),
    openings: readArray(path.join(dir, 'openings.json')),
    endings: readArray(path.join(dir, 'endings.json')),
    loadErrors,
  };
}

const isPlain = (e) => !e.theme && !e.exit && !hasRequires(e.requires);
function hasRequires(r) {
  return !!r && ((r.flags || []).length > 0 || (r.notFlags || []).length > 0
    || (r.items || []).length > 0 || Object.keys(r.stats || {}).length > 0 || r.gold > 0);
}

function validateStory(story) {
  const errs = [...(story.loadErrors || [])];
  const err = (msg) => errs.push(msg);
  const hasItem = (id) => !!story.items[id];

  const checkText = (where, text) => {
    if (typeof text !== 'string') return err(`${where}: 글이 없다`);
    for (const m of text.matchAll(/\{([^{}:]+)(?::([^{}]+))?\}/g)) {
      if (!TEMPLATE_VARS.includes(m[1])) err(`${where}: 알 수 없는 변수 {${m[1]}}`);
      if (m[2] !== undefined && !PAIRS[m[2]]) err(`${where}: 알 수 없는 조사 쌍 '${m[2]}'`);
    }
  };
  const checkRequires = (where, r) => {
    if (!r) return;
    for (const id of r.items || []) if (!hasItem(id)) err(`${where}: 없는 아이템 '${id}' (requires)`);
    for (const k of Object.keys(r.stats || {})) if (!STATS.includes(k)) err(`${where}: 알 수 없는 능력치 '${k}' (requires)`);
    if (r.gold !== undefined && !(Number.isInteger(r.gold) && r.gold >= 0)) err(`${where}: 잘못된 금화 조건 'gold: ${r.gold}' (requires)`);
  };

  for (const c of Object.values(story.classes)) {
    for (const id of c.items || []) if (!hasItem(id)) err(`classes ${c.id}: 없는 아이템 '${id}'`);
    for (const k of Object.keys(c.stats || {})) if (!STATS.includes(k)) err(`classes ${c.id}: 알 수 없는 능력치 '${k}'`);
  }
  for (const i of Object.values(story.items)) {
    if (i.stat !== undefined && !STATS.includes(i.stat)) err(`items ${i.id}: 알 수 없는 능력치 '${i.stat}'`);
  }

  const setFlags = new Set(story.events.flatMap(e => JSON.stringify(e).match(/"setFlag":"[^"]*"/g) || []).map(m => m.slice(11, -1)));
  const checkFlags = (where, r) => {
    for (const f of [...(r?.flags || []), ...(r?.notFlags || [])]) if (!setFlags.has(f)) err(`${where}: 어떤 사건도 세우지 않는 표시 '${f}'`);
  };

  const eventIds = new Set();
  for (const ev of story.events) {
    if (eventIds.has(ev.id)) err(`event ${ev.id}: 중복 id`);
    eventIds.add(ev.id);
    for (const f of ev.floors || []) if (!Number.isInteger(f) || f < 1 || f > FLOORS) err(`event ${ev.id}: 잘못된 층 ${f}`);
    checkRequires(`event ${ev.id}`, ev.requires);
    checkFlags(`event ${ev.id}`, ev.requires);
    if (ev.theme && !story.openings.some(o => o.theme === ev.theme)) err(`event ${ev.id}: 첫 문장에 없는 주제 '${ev.theme}'`);
    if (!ev.steps || !ev.steps[ev.start]) err(`event ${ev.id}: 없는 시작 step '${ev.start}'`);

    const steps = ev.steps || {};
    const ends = new Set(); // steps with some path to the event's end
    const edges = [];       // [stepId, nextStepId]
    const checkNext = (where, from, next) => {
      if (next === null || next === undefined) return ends.add(from);
      if (typeof next === 'string') {
        if (!steps[next]) err(`${where}: 없는 step '${next}'`);
        return edges.push([from, next]);
      }
      if (next.end) {
        if (next.end !== 'escape') err(`${where}: end는 'escape'뿐이다 ('${next.end}')`);
        return ends.add(from);
      }
      if (next.combat) {
        if (!story.enemies[next.combat]) err(`${where}: 없는 적 '${next.combat}'`);
        return checkNext(where, from, next.then === undefined ? null : next.then);
      }
      err(`${where}: 알 수 없는 next`);
    };
    const checkOutcome = (where, from, out) => {
      if (!out) return err(`${where}: 결과가 없다`);
      checkText(where, out.text);
      for (const e of out.effects || []) {
        const keys = Object.keys(e);
        if (keys.length !== 1 || !EFFECT_KEYS.includes(keys[0])) { err(`${where}: 알 수 없는 effect ${JSON.stringify(e)}`); continue; }
        if ((keys[0] === 'addItem' || keys[0] === 'removeItem') && !hasItem(e[keys[0]])) err(`${where}: 없는 아이템 '${e[keys[0]]}'`);
      }
      if ((out.effects || []).filter(e => 'addItem' in e).length > 1) err(`${where}: addItem이 한 결과에 둘 이상이다`);
      checkNext(where, from, out.next);
    };

    for (const [sid, step] of Object.entries(steps)) {
      checkText(`event ${ev.id} step ${sid}`, step.text);
      (step.choices || []).forEach((ch, n) => {
        const where = `event ${ev.id} step ${sid} 선택지 ${n + 1}`;
        checkText(where, ch.label);
        if (typeof ch.label === 'string' && ch.label.includes('{')) err(`${where}: 선택지 글에 '{'가 있다 (그대로 보인다)`);
        checkRequires(where, ch.requires);
        checkFlags(where, ch.requires);
        if (ch.check) {
          if (!STATS.includes(ch.check.stat)) err(`${where}: 알 수 없는 능력치 '${ch.check.stat}'`);
          if (!ch.success) err(`${where}: check에 success가 없다`);
          if (!ch.failure) err(`${where}: check에 failure가 없다`);
          if (ch.success) checkOutcome(`${where} success`, sid, ch.success);
          if (ch.failure) checkOutcome(`${where} failure`, sid, ch.failure);
        } else if (!ch.outcome) err(`${where}: 판정이 없는데 outcome이 없다`);
        if (ch.outcome) checkOutcome(`${where} outcome`, sid, ch.outcome);
      });
    }
    // Propagate: a step can end if it ends directly or leads to a step that can.
    for (let moved = true; moved;) {
      moved = false;
      for (const [from, to] of edges) if (ends.has(to) && !ends.has(from)) { ends.add(from); moved = true; }
    }
    for (const sid of Object.keys(steps)) if (!ends.has(sid)) err(`event ${ev.id}: step '${sid}'에서 사건이 끝나지 않는다`);
  }

  for (let f = 1; f <= FLOORS; f++) {
    const n = story.events.filter(e => isPlain(e) && (e.floors || []).includes(f)).length;
    if (n < EVENTS_PER_FLOOR) err(`${f}층: 조건 없는 일반 사건 ${n}개 (최소 ${EVENTS_PER_FLOOR}개)`);
  }
  if (!story.events.some(e => e.exit && (e.floors || []).includes(FLOORS))) err(`${FLOORS}층에 exit 사건이 없다`);

  const openingIds = new Set();
  const themes = new Set();
  for (const o of story.openings) {
    if (openingIds.has(o.id)) err(`opening ${o.id}: 중복 id`);
    openingIds.add(o.id);
    themes.add(o.theme);
    checkText(`opening ${o.id}`, o.text);
    if (!hasItem(o.themeItem) || story.items[o.themeItem].kind !== 'theme') err(`opening ${o.id}: themeItem '${o.themeItem}'이 theme 아이템이 아니다`);
  }
  story.endings.forEach((e, n) => checkText(`ending ${n + 1} (${e.theme}/${e.end})`, e.text));
  for (const theme of themes) {
    for (const end of ['death', 'escape', 'giveup']) {
      for (const kept of [true, false]) {
        if (!story.endings.some(e => e.theme === theme && e.end === end && e.kept === kept)) err(`ending: ${theme} ${end} kept=${kept} 가 없다`);
      }
    }
  }
  return errs;
}

module.exports = { loadStory, validateStory, FLOORS, EVENTS_PER_FLOOR, BAG_SIZE, STATS };
