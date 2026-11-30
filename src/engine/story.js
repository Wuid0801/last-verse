const fs = require('fs');
const path = require('path');
const { PAIRS, TEMPLATE_VARS } = require('./korean');
const { STATUSES } = require('./status');
const { SELF_KEYS } = require('./skills');
const { TRAIT_KEYS } = require('./traits');

const FLOORS = 5;
const EVENTS_PER_FLOOR = 4;
const BAG_SIZE = 6;
const STATS = ['str', 'agi', 'per', 'wil'];
const EFFECT_KEYS = ['hp', 'maxHp', 'gold', 'addItem', 'removeItem', 'setFlag', 'clearFlag', 'loseThemeItem', 'xp', 'stat'];

function readJson(file, empty) {
  if (!fs.existsSync(file)) return empty;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${path.basename(file)}: ${e.message}`);
  }
}
const readArray = file => readJson(file, []);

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
    lines: { fork: [], levelUp: [], ...readJson(path.join(dir, 'lines.json'), {}) }, // 갈림길·레벨업 문장
    merchants: readArray(path.join(dir, 'merchants.json')),
    paths: readArray(path.join(dir, 'paths.json')), // 층마다 고르는 길
    skills: byId(readArray(path.join(dir, 'skills.json')), 'skills', loadErrors), // 강타와 직업 기술
    traits: byId(readArray(path.join(dir, 'traits.json')), 'traits', loadErrors), // 적의 특징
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
    if (c.skill !== undefined && !story.skills[c.skill]) err(`classes ${c.id}: 없는 기술 '${c.skill}'`);
  }
  const count = (v, min = 0, max = Infinity) => Number.isInteger(v) && v >= min && v <= max;
  for (const s of Object.values(story.skills)) {
    const at = `skills ${s.id}`;
    if (typeof s.name !== 'string' || !s.name) err(`${at}: 이름이 없다`);
    if (!count(s.cooldown)) err(`${at}: cooldown은 0 이상의 정수 ('${s.cooldown}')`);
    if (!s.attack && !s.self) err(`${at}: 효과가 없다 (attack이나 self가 있어야 한다)`);
    if (s.attack) {
      if (!Number.isInteger(s.attack.hit)) err(`${at}: attack.hit은 정수 ('${s.attack.hit}')`);
      if (!(typeof s.attack.mult === 'number' && s.attack.mult > 0)) err(`${at}: attack.mult는 0보다 큰 수 ('${s.attack.mult}')`);
    }
    if (s.onHit) {
      if (!s.attack) err(`${at}: onHit은 attack이 있어야 맞았을 때를 가린다`);
      if (!STATUSES[s.onHit.status]) err(`${at}: onHit에 없는 상태 '${s.onHit.status}'`);
      if (!count(s.onHit.turns, 1)) err(`${at}: onHit.turns는 1 이상의 정수 ('${s.onHit.turns}')`);
      if (!count(s.onHit.chance, 1, 100)) err(`${at}: onHit.chance는 1~100의 정수 ('${s.onHit.chance}')`);
    }
    for (const k of Object.keys(s.self || {})) if (!SELF_KEYS.includes(k)) err(`${at}: self에 알 수 없는 키 '${k}'`);
  }
  for (const t of Object.values(story.traits)) {
    const at = `traits ${t.id}`;
    if (typeof t.name !== 'string' || !t.name) err(`${at}: 이름이 없다`);
    for (const k of Object.keys(t)) if (!TRAIT_KEYS.includes(k)) err(`${at}: 알 수 없는 키 '${k}'`);
    if (t.onHit) {
      if (!STATUSES[t.onHit.status]) err(`${at}: onHit에 없는 상태 '${t.onHit.status}'`);
      if (!count(t.onHit.turns, 1)) err(`${at}: onHit.turns는 1 이상의 정수 ('${t.onHit.turns}')`);
      if (!count(t.onHit.chance, 1, 100)) err(`${at}: onHit.chance는 1~100의 정수 ('${t.onHit.chance}')`);
    }
    if (t.regen !== undefined && !count(t.regen, 1)) err(`${at}: regen은 1 이상의 정수 ('${t.regen}')`);
    if (t.heavy) {
      if (!count(t.heavy.every, 2)) err(`${at}: heavy.every는 2 이상의 정수 ('${t.heavy.every}')`);
      if (!(typeof t.heavy.mult === 'number' && t.heavy.mult > 1)) err(`${at}: heavy.mult는 1보다 큰 수 ('${t.heavy.mult}')`);
    }
  }
  for (const i of Object.values(story.items)) {
    if (i.stat !== undefined && !STATS.includes(i.stat)) err(`items ${i.id}: 알 수 없는 능력치 '${i.stat}'`);
    if (i.cure !== undefined && !STATUSES[i.cure]) err(`items ${i.id}: cure에 없는 상태 '${i.cure}'`);
    if (i.verb !== undefined && !(typeof i.verb === 'string' && i.verb.trim())) err(`items ${i.id}: verb는 비어 있지 않은 글`);
    if (i.onHit !== undefined) {
      if (i.kind !== 'weapon') err(`items ${i.id}: onHit은 무기에만 있다`);
      else if (!i.onHit || Array.isArray(i.onHit) || !STATUSES[i.onHit.status]) err(`items ${i.id}: onHit에 없는 상태 '${i.onHit && i.onHit.status}'`);
      else {
        if (!count(i.onHit.turns, 1)) err(`items ${i.id}: onHit.turns는 1 이상의 정수 ('${i.onHit.turns}')`);
        if (!count(i.onHit.chance, 1, 100)) err(`items ${i.id}: onHit.chance는 1~100의 정수 ('${i.onHit.chance}')`);
      }
    }
    if (i.kind === 'armor' && !count(i.armor, 1, 3)) err(`items ${i.id}: 방어구의 armor는 1~3이다 ('${i.armor}')`);
    if (i.kind !== 'theme' && !count(i.price, 1)) err(`items ${i.id}: 값 price가 없다`);
    if (i.shop !== undefined && !(Array.isArray(i.shop) && i.shop.length === 2 && count(i.shop[0], 2, FLOORS) && count(i.shop[1], i.shop[0], FLOORS))) {
      err(`items ${i.id}: shop은 [들어갈 층 from, to] (2 ≤ from ≤ to ≤ ${FLOORS})`);
    }
  }
  const { SHOP_KINDS, SHOP_STOCK_MIN, stockFor } = require('./shop'); // shop.js가 이 파일을 쓰므로 여기서 부른다
  const merchantIds = new Set();
  if (!story.merchants.length) err('merchants: 상인이 없다');
  for (const m of story.merchants) {
    if (merchantIds.has(m.id)) err(`merchant ${m.id}: 중복 id`);
    merchantIds.add(m.id);
    if (typeof m.name !== 'string' || !m.name) err(`merchant ${m.id}: 이름이 없다`);
    checkText(`merchant ${m.id}`, m.text);
    if (!Array.isArray(m.kinds) || !m.kinds.length || !m.kinds.every(k => SHOP_KINDS.includes(k))) err(`merchant ${m.id}: kinds는 ${SHOP_KINDS.join('/')} 중에서`);
    else for (let f = 2; f <= FLOORS; f++) {
      const n = stockFor(story, m, f).length;
      if (n < SHOP_STOCK_MIN) err(`merchant ${m.id}: ${f}층으로 내려가는 계단참 진열 후보 ${n}개 (최소 ${SHOP_STOCK_MIN}개)`);
    }
  }
  for (const e of Object.values(story.enemies)) {
    if (!count(e.xp)) err(`enemies ${e.id}: 경험치 xp가 없다`);
    if (!count(e.gold)) err(`enemies ${e.id}: 금화 gold가 없다`);
    for (const id of e.traits || []) if (!story.traits[id]) err(`enemies ${e.id}: 없는 특징 '${id}'`);
  }

  // 사건 변주: 사건이 쓰는 '$foe'·'$item'·'$gold'·{변주}를 모든 변주가 채워야 하고, 변주 없는 사건은 쓸 수 없다.
  const isSlot = v => typeof v === 'string' && v.startsWith('$');
  const SLOT_KEYS = { $foe: 'foe', $item: 'item', $gold: 'gold' };
  function checkVariants(ev) {
    const where = `event ${ev.id}`;
    const body = JSON.stringify(ev.steps || {});
    const slots = [...new Set(body.match(/"\$[A-Za-z]+"/g) || [])].map(s => s.slice(1, -1));
    for (const s of slots) if (!SLOT_KEYS[s]) err(`${where}: 알 수 없는 변주 자리 '${s}'`);
    const need = [...slots.filter(s => SLOT_KEYS[s]).map(s => SLOT_KEYS[s]), ...(/\{변주[}:]/.test(body) ? ['phrase'] : [])];
    const vs = ev.variants;
    if (vs === undefined) {
      if (need.length) err(`${where}: 변주가 없는데 ${need.join(', ')} 자리를 쓴다`);
      return;
    }
    if (!Array.isArray(vs) || !vs.length) return err(`${where}: variants는 비지 않은 배열이어야 한다`);
    const ids = new Set();
    for (const v of vs) {
      const at = `${where} 변주 ${v.id}`;
      if (typeof v.id !== 'string' || !v.id || ids.has(v.id)) err(`${at}: id가 없거나 겹친다`);
      ids.add(v.id);
      if (v.weight !== undefined && !(typeof v.weight === 'number' && v.weight > 0)) err(`${at}: weight는 양수`);
      if (v.foe !== undefined && !story.enemies[v.foe]) err(`${at}: 없는 적 '${v.foe}'`);
      if (v.item !== undefined && (!hasItem(v.item) || story.items[v.item].kind === 'theme')) err(`${at}: 쓸 수 없는 아이템 '${v.item}'`);
      if (v.gold !== undefined && !(Number.isInteger(v.gold) && v.gold >= 0)) err(`${at}: gold는 0 이상의 정수`);
      if (v.phrase !== undefined && !(typeof v.phrase === 'string' && v.phrase && !v.phrase.includes('{'))) err(`${at}: phrase는 '{' 없는 글`);
      for (const k of need) if (v[k] === undefined) err(`${at}: 사건이 쓰는 '${k}'가 없다`);
    }
  }

  const setFlags = new Set(story.events.flatMap(e => JSON.stringify(e).match(/"setFlag":"[^"]*"/g) || []).map(m => m.slice(11, -1)));
  const checkFlags = (where, r) => {
    for (const f of [...(r?.flags || []), ...(r?.notFlags || [])]) if (!setFlags.has(f)) err(`${where}: 어떤 사건도 세우지 않는 표시 '${f}'`);
  };

  const floorsOf = p => (Array.isArray(p.floors) ? p.floors : []);
  const pathIds = new Set();
  for (const p of story.paths) {
    if (pathIds.has(p.id)) err(`path ${p.id}: 중복 id`);
    pathIds.add(p.id);
    for (const k of ['name', 'text']) if (!(typeof p[k] === 'string' && p[k].trim())) err(`path ${p.id}: ${k}이 없다`);
    if (typeof p.text === 'string' && p.text.includes('{')) err(`path ${p.id}: 설명에 '{'를 쓸 수 없다`);
    if (!floorsOf(p).length || floorsOf(p).some(f => !Number.isInteger(f) || f < 1 || f > FLOORS)) err(`path ${p.id}: floors는 1~${FLOORS} 정수 배열이어야 한다`);
  }

  const eventIds = new Set();
  for (const ev of story.events) {
    if (eventIds.has(ev.id)) err(`event ${ev.id}: 중복 id`);
    eventIds.add(ev.id);
    for (const f of ev.floors || []) if (!Number.isInteger(f) || f < 1 || f > FLOORS) err(`event ${ev.id}: 잘못된 층 ${f}`);
    checkRequires(`event ${ev.id}`, ev.requires);
    checkFlags(`event ${ev.id}`, ev.requires);
    if (ev.theme && !story.openings.some(o => o.theme === ev.theme)) err(`event ${ev.id}: 첫 문장에 없는 주제 '${ev.theme}'`);
    const evPath = story.paths.find(p => p.id === ev.path);
    // 후속 사건(사건에 requires가 붙은 것)은 앞선 선택을 받으므로 주제·탈출 사건처럼 어느 길에서나 나온다.
    if (ev.theme || ev.exit || hasRequires(ev.requires)) { if (ev.path !== undefined) err(`event ${ev.id}: 주제·탈출·후속 사건에는 길(path)이 없어야 한다`); }
    else if (!evPath) err(`event ${ev.id}: 없는 길 '${ev.path}'`);
    else for (const f of ev.floors || []) if (!floorsOf(evPath).includes(f)) err(`event ${ev.id}: ${f}층은 길 ${evPath.id}의 층이 아니다`);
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
        if (!isSlot(next.combat) && !story.enemies[next.combat]) err(`${where}: 없는 적 '${next.combat}'`);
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
        if ((keys[0] === 'addItem' || keys[0] === 'removeItem') && !isSlot(e[keys[0]]) && !hasItem(e[keys[0]])) err(`${where}: 없는 아이템 '${e[keys[0]]}'`);
        if (keys[0] === 'xp' && !(Number.isInteger(e.xp) && e.xp >= 0)) err(`${where}: 잘못된 경험치 'xp: ${e.xp}'`);
        if (keys[0] === 'stat' && !STATS.includes(e.stat)) err(`${where}: 알 수 없는 능력치 '${e.stat}' (stat)`);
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
    checkVariants(ev);
  }

  // 길마다 그 층의 사건을 겹치지 않고 채울 수 있어야 한다(5층은 마지막 자리가 탈출 사건).
  for (let f = 1; f <= FLOORS; f++) {
    const paths = story.paths.filter(p => floorsOf(p).includes(f));
    if (!paths.length) err(`${f}층: 길이 없다`);
    const need = f === FLOORS ? EVENTS_PER_FLOOR - 1 : EVENTS_PER_FLOOR;
    for (const p of paths) {
      const n = story.events.filter(e => isPlain(e) && e.path === p.id && (e.floors || []).includes(f)).length;
      if (n < need) err(`path ${p.id}: ${f}층에 조건 없는 일반 사건 ${n}개 (최소 ${need}개)`);
    }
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
  for (const kind of ['fork', 'levelUp']) {
    const list = (story.lines || {})[kind];
    if (!Array.isArray(list) || !list.length) err(`lines: ${kind} 문장이 없다`);
    else list.forEach((t, n) => checkText(`lines ${kind} ${n + 1}`, t));
  }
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
