const fs = require('fs');
const path = require('path');
const { PAIRS, TEMPLATE_VARS } = require('./korean');
const { STATUSES } = require('./status');
const { SELF_KEYS } = require('./skills');
const { TRAIT_KEYS } = require('./traits');

const ZONE_SIZE = 10; // 구역 하나는 열 층이다
const REST_POS = 5;   // 구역 안 다섯 번째 층: 쉼터 상인
const GATE_POS = 10;  // 구역 안 마지막 층: 문 사건
const PATH_EVENTS = 4; // 길이 한 구역에서 갈림길 한 번에 지나가는 사건 수
const BAG_SIZE = 6;
const zoneOf = floor => Math.ceil(floor / ZONE_SIZE);
const posOf = floor => floor - ZONE_SIZE * (zoneOf(floor) - 1);
// 길 데이터가 닿는 가장 깊은 구역. 글을 늘리면 코드를 고치지 않아도 게임이 깊어진다.
const bottomZone = story => Math.max(0, ...story.paths.flatMap(p => (Array.isArray(p.zones) ? p.zones : [])));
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
    epilogues: readArray(path.join(dir, 'epilogues.json')), // 끝 문장 밑에 붙는 후일담
    lines: { fork: [], levelUp: [], gate: [], ...readJson(path.join(dir, 'lines.json'), {}) }, // 갈림길·레벨업·문 문장
    merchants: readArray(path.join(dir, 'merchants.json')),
    waypoints: readArray(path.join(dir, 'waypoints.json')), // 표석 시작 캐릭터의 레벨·금화
    paths: readArray(path.join(dir, 'paths.json')), // 구역마다 고르는 길
    skills: byId(readArray(path.join(dir, 'skills.json')), 'skills', loadErrors), // 강타와 직업 기술
    traits: byId(readArray(path.join(dir, 'traits.json')), 'traits', loadErrors), // 적의 특징
    loadErrors,
  };
}

const isPlain = (e) => !e.theme && !e.gate && !hasRequires(e.requires);
function hasRequires(r) {
  return !!r && ((r.flags || []).length > 0 || (r.notFlags || []).length > 0
    || (r.items || []).length > 0 || Object.keys(r.stats || {}).length > 0 || r.gold > 0 || r.fromTop !== undefined
    || (r.anyFlags || []).length > 0 || r.themeKept !== undefined);
}

function validateStory(story) {
  const errs = [...(story.loadErrors || [])];
  const err = (msg) => errs.push(msg);
  const hasItem = (id) => !!story.items[id];
  const bottom = bottomZone(story);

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
    if (r.fromTop !== undefined && r.fromTop !== true) err(`${where}: fromTop은 true만 쓴다 (requires)`);
    if (r.themeKept !== undefined && r.themeKept !== true) err(`${where}: themeKept는 true만 쓴다 (requires)`);
    if (r.anyFlags !== undefined && !(Array.isArray(r.anyFlags) && r.anyFlags.length && r.anyFlags.every(f => typeof f === 'string'))) err(`${where}: anyFlags는 비지 않은 글 배열 (requires)`);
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
    if (i.healPct !== undefined && !(count(i.healPct, 1, 100) && i.kind === 'consumable' && i.cure)) err(`items ${i.id}: healPct는 상태를 푸는 소모품의 1~100 정수 ('${i.healPct}')`); // 비율 회복은 싸움에서만 쓰는 약에만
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
    if (i.shop !== undefined && !(Array.isArray(i.shop) && i.shop.length === 2 && count(i.shop[0], 2, bottom) && count(i.shop[1], i.shop[0], bottom))) {
      err(`items ${i.id}: shop은 [들어갈 구역 from, to] (2 ≤ from ≤ to ≤ ${bottom})`);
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
    else for (let f = 2; f <= bottom; f++) {
      const n = stockFor(story, m, f).length;
      if (n < SHOP_STOCK_MIN) err(`merchant ${m.id}: ${f}구역으로 내려가는 상점 진열 후보 ${n}개 (최소 ${SHOP_STOCK_MIN}개)`);
    }
  }
  for (const e of Object.values(story.enemies)) {
    if (!count(e.xp)) err(`enemies ${e.id}: 경험치 xp가 없다`);
    if (!count(e.gold)) err(`enemies ${e.id}: 금화 gold가 없다`);
    if (e.noFlee !== undefined && typeof e.noFlee !== 'boolean') err(`enemies ${e.id}: noFlee는 true/false`);
    for (const id of e.traits || []) if (!story.traits[id]) err(`enemies ${e.id}: 없는 특징 '${id}'`);
    if (e.phases !== undefined) { // 보스 단계: 체력이 below × 최대 체력 미만이면 traits로 바뀐다
      if (!Array.isArray(e.phases) || !e.phases.length) err(`enemies ${e.id}: phases는 비어 있지 않은 배열`);
      else e.phases.forEach((p, i) => {
        const at = `enemies ${e.id}: phases[${i}]`;
        if (!p || typeof p !== 'object') return void err(`${at}: 단계는 { below, traits, text } 객체`);
        if (typeof p.below !== 'number' || !(p.below > 0 && p.below < 1)) err(`${at}: below는 0보다 크고 1보다 작은 수 ('${p.below}')`);
        else if (i > 0 && !(p.below < (e.phases[i - 1] || {}).below)) err(`${at}: below는 앞 단계보다 작아야 한다(내림차순)`);
        if (!Array.isArray(p.traits)) err(`${at}: traits는 특징 id 목록`);
        else for (const id of p.traits) if (!story.traits[id]) err(`${at}: 없는 특징 '${id}'`);
        if (typeof p.text !== 'string' || !p.text) err(`${at}: text(글)가 없다`);
      });
    }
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
    for (const f of [...(r?.flags || []), ...(r?.notFlags || []), ...(Array.isArray(r?.anyFlags) ? r.anyFlags : [])]) if (!setFlags.has(f)) err(`${where}: 어떤 사건도 세우지 않는 표시 '${f}'`);
  };

  const zonesOf = p => (Array.isArray(p.zones) ? p.zones : []);
  const badZone = z => !Number.isInteger(z) || z < 1;
  const pathIds = new Set();
  for (const p of story.paths) {
    if (pathIds.has(p.id)) err(`path ${p.id}: 중복 id`);
    pathIds.add(p.id);
    for (const k of ['name', 'text']) if (!(typeof p[k] === 'string' && p[k].trim())) err(`path ${p.id}: ${k}이 없다`);
    if (typeof p.text === 'string' && p.text.includes('{')) err(`path ${p.id}: 설명에 '{'를 쓸 수 없다`);
    if (!zonesOf(p).length || zonesOf(p).some(badZone)) err(`path ${p.id}: zones는 1 이상의 정수 배열이어야 한다`);
  }

  // 표석: 맨 밑 구역 위의 문마다 한 줄씩
  const wps = story.waypoints || [];
  for (let g = ZONE_SIZE; g < bottom * ZONE_SIZE; g += ZONE_SIZE) {
    if (wps.filter(w => w.gate === g).length !== 1) err(`waypoints: 표석 ${g}이 한 줄이어야 한다`);
  }
  for (const w of wps) {
    if (!(Number.isInteger(w.level) && w.level >= 1)) err(`waypoints ${w.gate}: level은 1 이상의 정수 ('${w.level}')`);
    if (!(Number.isInteger(w.gold) && w.gold >= 0)) err(`waypoints ${w.gate}: gold는 0 이상의 정수 ('${w.gold}')`);
  }

  const eventIds = new Set();
  for (const ev of story.events) {
    if (eventIds.has(ev.id)) err(`event ${ev.id}: 중복 id`);
    eventIds.add(ev.id);
    if (!Array.isArray(ev.zones) || !ev.zones.length || ev.zones.some(badZone)) err(`event ${ev.id}: zones는 1 이상의 정수 배열이어야 한다`);
    checkRequires(`event ${ev.id}`, ev.requires);
    checkFlags(`event ${ev.id}`, ev.requires);
    if (ev.boss !== undefined && ev.boss !== true) err(`event ${ev.id}: boss는 true만 쓴다`);
    if (ev.boss && !ev.gate) err(`event ${ev.id}: 보스 사건은 gate: true여야 한다`);
    if (ev.theme && !story.openings.some(o => o.theme === ev.theme)) err(`event ${ev.id}: 첫 문장에 없는 주제 '${ev.theme}'`);
    const evPath = story.paths.find(p => p.id === ev.path);
    // 후속 사건(사건에 requires가 붙은 것)은 앞선 선택을 받으므로 주제·문 사건처럼 어느 길에서나 나온다.
    if (ev.theme || ev.gate || hasRequires(ev.requires)) { if (ev.path !== undefined) err(`event ${ev.id}: 주제·문·후속 사건에는 길(path)이 없어야 한다`); }
    else if (!evPath) err(`event ${ev.id}: 없는 길 '${ev.path}'`);
    else for (const z of ev.zones || []) if (!zonesOf(evPath).includes(z)) err(`event ${ev.id}: ${z}구역은 길 ${evPath.id}의 구역이 아니다`);
    if (!ev.steps || !ev.steps[ev.start]) err(`event ${ev.id}: 없는 시작 step '${ev.start}'`);

    const steps = ev.steps || {};
    const ends = new Set(); // steps with some path to the event's end
    const edges = [];       // [stepId, nextStepId]
    const checkNext = (where, from, next) => {
      if (next === null || next === undefined) {
        if (ev.boss) err(`${where}: 보스 사건은 next: null로 끝날 수 없다`);
        return ends.add(from);
      }
      if (typeof next === 'string') {
        if (!steps[next]) err(`${where}: 없는 step '${next}'`);
        return edges.push([from, next]);
      }
      if (next.end) { // 판은 문에서 끝나지만, 보스 사건만 승리로 끝낼 수 있다
        if (!ev.boss || next.end !== 'victory') err(`${where}: 사건 안에서 판을 끝낼 수 없다 (end '${next.end}')`);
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

  // 마지막 구역이 10이면 보스 사건이 정확히 하나. 더 얕은 이야기(픽스처)에는 요구하지 않는다.
  const bosses = story.events.filter(e => e.boss).length;
  if (bottom === 10 && bosses !== 1) err(`보스 사건이 정확히 하나여야 한다 (${bosses}개)`);

  // 구역마다 길과 문 사건이 있어야 하고, 길마다 갈림길 한 번에 쓸 사건을 겹치지 않고 채울 수 있어야 한다.
  for (let z = 1; z <= bottom; z++) {
    const paths = story.paths.filter(p => zonesOf(p).includes(z));
    if (!paths.length) err(`${z}구역: 길이 없다`);
    if (!story.events.some(e => e.gate && (e.zones || []).includes(z))) err(`${z}구역에 문 사건이 없다`);
    for (const p of paths) {
      const n = story.events.filter(e => isPlain(e) && e.path === p.id && (e.zones || []).includes(z)).length;
      if (n < PATH_EVENTS) err(`path ${p.id}: ${z}구역에 조건 없는 일반 사건 ${n}개 (최소 ${PATH_EVENTS}개)`);
    }
  }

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
  const { EPILOGUE_SLOTS, WHEN_KEYS } = require('./epilogue');
  const ENDS = ['death', 'escape', 'giveup', 'victory'];
  const playedEnds = bosses ? ENDS : ENDS.filter(x => x !== 'victory'); // 승리 글은 보스 사건이 있을 때만 요구한다
  const epIds = new Set();
  for (const e of story.epilogues || []) {
    const at = `epilogue ${e.id}`;
    if (typeof e.id !== 'string' || !e.id || epIds.has(e.id)) err(`${at}: id가 없거나 겹친다`);
    epIds.add(e.id);
    if (!EPILOGUE_SLOTS.includes(e.slot)) err(`${at}: 알 수 없는 자리 '${e.slot}'`);
    checkText(at, e.text);
    const w = e.when || {};
    for (const k of Object.keys(w)) if (!WHEN_KEYS.includes(k)) err(`${at}: when에 알 수 없는 키 '${k}'`);
    if (w.end !== undefined && !(Array.isArray(w.end) && w.end.length && w.end.every(x => ENDS.includes(x)))) err(`${at}: end는 ${ENDS.join('/')} 배열`);
    for (const k of ['minFloor', 'maxFloor']) if (w[k] !== undefined && !count(w[k], 1, 100)) err(`${at}: ${k}는 1~100의 정수 ('${w[k]}')`);
    if (count(w.minFloor, 1, 100) && count(w.maxFloor, 1, 100) && w.minFloor > w.maxFloor) err(`${at}: minFloor가 maxFloor보다 크다`);
    if (w.start !== undefined && !['top', 'deep'].includes(w.start)) err(`${at}: start는 top/deep ('${w.start}')`);
    if (w.classId !== undefined && !story.classes[w.classId]) err(`${at}: 없는 직업 '${w.classId}'`);
    if (w.topStat !== undefined && !STATS.includes(w.topStat)) err(`${at}: 알 수 없는 능력치 '${w.topStat}' (topStat)`);
    if (w.themeKept !== undefined && typeof w.themeKept !== 'boolean') err(`${at}: themeKept는 true/false`);
    for (const k of ['flags', 'notFlags']) if (w[k] !== undefined && !Array.isArray(w[k])) err(`${at}: ${k}는 배열`);
    checkFlags(at, { flags: Array.isArray(w.flags) ? w.flags : [], notFlags: Array.isArray(w.notFlags) ? w.notFlags : [] });
  }
  for (const end of playedEnds) {
    // 조건 없는 기본 줄: 어떤 판이든 그날 자리는 비지 않는다
    const base = (story.epilogues || []).some(e => e.slot === '그날' && Object.keys(e.when || {}).every(k => k === 'end') && (!(e.when || {}).end || e.when.end.includes(end)));
    if (!base) err(`epilogue: ${end}에 기본 그날 줄이 없다`);
  }
  for (const kind of ['fork', 'levelUp', 'gate']) {
    const list = (story.lines || {})[kind];
    if (!Array.isArray(list) || !list.length) err(`lines: ${kind} 문장이 없다`);
    else list.forEach((t, n) => checkText(`lines ${kind} ${n + 1}`, t));
  }
  for (const theme of themes) {
    for (const end of playedEnds) {
      for (const kept of [true, false]) {
        if (!story.endings.some(e => e.theme === theme && e.end === end && e.kept === kept)) err(`ending: ${theme} ${end} kept=${kept} 가 없다`);
      }
    }
  }
  return errs;
}

module.exports = { loadStory, validateStory, ZONE_SIZE, REST_POS, GATE_POS, zoneOf, posOf, bottomZone, BAG_SIZE, STATS };
