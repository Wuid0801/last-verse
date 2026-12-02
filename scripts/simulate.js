// 밸런스 확인용 시뮬레이션. 앱 없이 엔진 함수만 쓴다. 실행: node scripts/simulate.js [판 수=300] [보스 실험 판 수=400]
// "주력 플레이": 직업의 가장 높은 능력치를 주력으로 정해 레벨업마다 올리고, 사건에서는 성공률이 가장 높은 판정을,
// 전투에서는 공격(체력이 1/3 아래면 회복 아이템)을, 상점에서는 더 좋은 무기·방어구를 먼저 산다.
// 설계 5.9·5.12의 합격 기준과 비교해 출력한다.
const path = require('path');
const { loadStory, ZONE_SIZE, zoneOf, posOf, bottomZone } = require('../src/engine/story');
const { createRng } = require('../src/engine/rng');
const { successChance } = require('../src/engine/check');
const { startRun, viewOf, choose, useItem, bestWeapon, bestArmor, varsOf } = require('../src/engine/run');
const { fillTemplate, TEMPLATE_FALLBACKS } = require('../src/engine/korean');
const { startCombat } = require('../src/engine/combat');
const { buyPrice } = require('../src/engine/shop');
const { STAT_CAP } = require('../src/engine/growth');

const story = loadStory(path.join(__dirname, '..', 'data'));
const RUNS = Number(process.argv[2]) || 300;
const BOSS_RUNS = Number(process.argv[3]) || 400; // 보스 실험(91층 표석 시작) 판 수: 생존 80~90%여도 보스 싸움 200판 이상이 나오게 넉넉히 잡는다
const BOSS = story.events.find(e => e.boss); // 마지막 보스 사건(없으면 undefined)
const STATS = ['str', 'agi', 'per', 'wil'];
const ZONES = bottomZone(story);
const TARGET = Object.fromEntries(Array.from({ length: ZONES }, (_, i) => [i + 1, [55, 65]])); // 주력 판정 성공률 목표(5.9: 구역마다 55~65)
const OFF = { 1: [40, 50], 3: [30, 40], 5: [25, 35] }; // 비주력은 옛 층 목표를 그대로 둔다
const CHOICE_GOAL = [27, 54]; // 구역 하나의 고르는 횟수 목표(5.9)

const mainStatOf = cls => STATS.reduce((a, b) => ((cls.stats[b] || 0) > (cls.stats[a] || 0) ? b : a));
const avg = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = x => (Number.isNaN(x) ? '  -  ' : `${x.toFixed(0).padStart(3)}%`);
const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

const weaponScore = (run, w) => (w ? (w.damage || 0) + (run.stats[w.stat || 'str'] || 0) : 0);

// 상점에서 살 것: 지금보다 나은 무기 → 지금보다 나은 방어구 → (체력 회복 아이템이 없으면) 회복 아이템
function shopPick(run) {
  const stock = run.at.shop.stock.map(id => story.items[id]).filter(i => buyPrice(story, run, i.id) <= run.gold);
  const w = bestWeapon(story, run);
  const a = bestArmor(story, run);
  const better = stock.filter(i => (i.kind === 'weapon' && weaponScore(run, i) > weaponScore(run, w))
    || (i.kind === 'armor' && i.armor > ((a && a.armor) || 0)));
  if (better.length) return better.sort((x, y) => buyPrice(story, run, y.id) - buyPrice(story, run, x.id))[0];
  const hasHeal = run.bag.some(id => story.items[id].heal > 0 && !story.items[id].cure);
  return hasHeal ? null : stock.find(i => i.heal > 0 && !i.cure) || null;
}

// 싸움에서 지금 쓸 아이템: 독·출혈이면 그걸 푸는 것, 체력이 1/3 아래면 회복 아이템
function wantedItem(run) {
  const me = run.at.combat.meStatus;
  const bag = run.bag.map(id => story.items[id]);
  const cure = st => me[st] && bag.find(i => i.cure === st);
  return cure('poison') || cure('bleed') || (run.hp * 3 < run.maxHp && (bag.find(i => i.heal > 0 && !i.cure) || bag.find(i => i.heal > 0))) || null;
}

// 똑똑한 정책(사람처럼 상황을 보고 고른다): 급한 아이템 → 예고엔 태세·방어 → 기술 → 강타 → 공격. 보이는 명중 %·피해 범위만 쓴다.
function smartCombat(run, v) {
  const c = run.at.combat;
  const ids = v.choices.filter(x => x.id !== '0');
  const byLabel = label => ids.find(x => x.label === label);
  if (ids.length === 1) return ids[0]; // 기절
  if (c.itemMenu) { const w = wantedItem(run); return (w && byLabel(w.name)) || byLabel('돌아간다'); }
  if (wantedItem(run) && byLabel('아이템')) return byLabel('아이템');
  if (c.heavy && c.heavy.tele) return byLabel('되받아치기 태세') || byLabel('방어');
  const hit = label => (byLabel(label) ? byLabel(label).chance.success : 0);
  const foeHas = name => v.foe.statuses.some(s => s.name === name);
  if (byLabel('재의 기도') && (v.status.length || run.hp * 3 < run.maxHp * 2)) return byLabel('재의 기도');
  if (byLabel('방패 밀치기') && hit('방패 밀치기') >= 50 && !foeHas('기절')) return byLabel('방패 밀치기');
  if (byLabel('급소 찌르기') && hit('급소 찌르기') >= 50 && !foeHas('출혈')) return byLabel('급소 찌르기');
  if (byLabel('겨누기') && hit('공격') >= 60) return byLabel('겨누기');
  const deep = Number(byLabel('공격').note.match(/~(\d+)/)[1]);
  if (hit('강타') >= 60 && v.foe.hp > deep) return byLabel('강타');
  return byLabel('공격');
}

function pickChoice(run, rng, main, log, gate) {
  const v = viewOf(story, run);
  const ids = v.choices.filter(c => c.id !== '0');
  const byLabel = label => ids.find(c => c.label === label);
  if (run.at.gate) return (byLabel(gate === 'down' ? '내려간다' : '올라간다') || byLabel('올라간다')).id; // 맨 밑 문은 올라간다뿐
  if (run.at.fork) return ids[Math.floor(rng.next() * ids.length)].id;
  if (run.at.levelUp) return (byLabel(`${{ str: '힘', agi: '민첩', per: '감지', wil: '의지' }[main]} +1`) || ids[0]).id;
  if (run.at.drop) return ids[ids.length - 1].id; // 새 물건을 두고 간다
  if (run.at.shop) {
    if (run.at.shop.selling) return byLabel('돌아간다').id;
    const want = shopPick(run);
    return want && byLabel(want.name) ? byLabel(want.name).id : byLabel('떠난다').id;
  }
  if (run.at.combat) {
    return smartCombat(run, v).id;
  }
  // 사건: 판정 성공률을 기록하고, 가장 높은 판정(40% 이상)을, 없으면 판정 없는 첫 선택지를 고른다
  const ev = story.events.find(e => e.id === run.at.event);
  for (const c of ev.steps[run.at.step].choices) {
    if (!c.check) continue;
    const chance = successChance(run.stats[c.check.stat] || 0, c.check.dc);
    (c.check.stat === main ? log.main : log.off)[zoneOf(run.floor)].push(chance);
  }
  const checked = ids.filter(c => c.chance).sort((a, b) => b.chance.success - a.chance.success);
  if (checked.length && checked[0].chance.success >= 40) return checked[0].id;
  return (ids.find(c => !c.chance) || ids[0]).id;
}

// opt.waypoint: 표석 시작(그 구역 첫 층부터), opt.gate: 문에서 고를 쪽('down'|'up'). upAt은 문에서 올라간 구역(없으면 0).
function playRun(seed, classId, log, opt = {}) {
  const main = mainStatOf(story.classes[classId]);
  const rng = createRng(seed * 7919 + 13);
  let run = startRun(story, { seed, unlockedClassIds: [classId], waypoint: opt.waypoint || 0 });
  run = choose(story, run, '1');
  if (run.at.start) run = choose(story, run, String(run.at.start.length)); // 마지막 선택지가 그 구역 N층부터
  let cur = 0; // 지금 구역에서 고른 횟수(pos 1 도착부터 문 선택까지)
  let upAt = 0;
  const reached = new Set();
  let prevPath = null;
  let prevEvent = null;
  let lastEvent = null; // 죽기 직전에 있던 사건(싸움 중이면 그 싸움의 사건)
  let fight = null; // 지금 하는 싸움: 시작한 층과 지금까지 쓴 턴(아이템 메뉴 여닫기는 턴이 아니다)
  const endFight = () => { if (fight.boss) boss.turns = fight.turns; else log.turns[zoneOf(fight.floor)].push(fight.turns); fight = null; }; // 보스 턴은 구역 평균 턴과 섞지 않는다
  const met = { early: false, late: false, follow: false };
  let boss = null; // 보스 사건에 닿은 판의 기록: 이김, 싸움 턴, 닿은 가장 높은 단계(0부터), 한 방 죽음, 봉인·물건 갈래가 열렸나
  for (let n = 0; !run.ended && n < 3000; n++) {
    if (posOf(run.floor) === 1 && !reached.has(run.floor)) { reached.add(run.floor); cur = 0; log.levelAt[zoneOf(run.floor)].push(run.level); log.arrive[zoneOf(run.floor)] += 1; }
    if (run.at.shop && !run.at.shop.selling && posOf(run.floor) === 5 && !log.seenShop.has(`${seed}:${classId}:${run.floor}`)) { // 쉼터 앞
      log.seenShop.add(`${seed}:${classId}:${run.floor}`);
      log.goldAt[zoneOf(run.floor)].push(run.gold);
    }
    if (!run.at.combat && run.hp * 2 < run.maxHp) { // 싸움 밖에서는 체력이 절반 아래면 회복 아이템을 쓴다
      const n2 = viewOf(story, run).sheet?.bag.findIndex(i => i.usable);
      if (n2 >= 0) { run = useItem(story, run, n2); continue; }
    }
    if (run.path && run.path !== prevPath) log.pathIn[run.path] = (log.pathIn[run.path] || 0) + 1;
    prevPath = run.path;
    if (run.at.event && run.at.event !== prevEvent) { // 사건이 새로 시작됐다
      const ev = story.events.find(e => e.id === run.at.event);
      if (ev.theme && ev.theme === run.theme) { if (zoneOf(run.floor) <= 2) met.early = true; else if (zoneOf(run.floor) >= 4) met.late = true; }
      if (!ev.theme && !ev.gate && ev.requires && Object.keys(ev.requires).length) met.follow = true;
      if (ev.boss && !boss) { boss = { fromTop: run.start === 1, turns: 0, phase: 0, oneShot: false, fought: false, sealSeen: false, itemSeen: false }; log.choices[zoneOf(run.floor)].push(cur); } // 싸움 뒤 end 단계로 돌아올 때 다시 만들지 않는다. 구역의 선택 수는 보스 사건 시작 앞까지 한 번만 센다
    }
    if (boss && run.at.event === BOSS.id && run.at.step === 'end') { // 엔딩 갈래에서 잠긴 갈래가 보이는지(숨긴 조건은 보이지 않는다)
      const labels = viewOf(story, run).choices.map(c => c.label);
      boss.sealSeen = labels.includes('봉인한다');
      boss.itemSeen = labels.includes('지켜 온 것을 내민다');
    }
    prevEvent = run.at.event || null;
    lastEvent = run.at.event || (run.at.combat && run.at.combat.event) || lastEvent;
    const id = pickChoice(run, rng, main, log, opt.gate);
    let counts = true; // 싸움의 아이템 메뉴 여닫기는 턴도, 고른 횟수도 아니다
    const hp0 = run.hp; // 이 라운드를 시작한 체력(한 방 죽음 검사용)
    let label = null;
    if (run.at.combat) {
      fight = fight || { floor: run.floor, turns: 0, boss: !!BOSS && run.at.combat.event === BOSS.id };
      label = viewOf(story, run).choices.find(c => c.id === id).label;
      if (label !== '아이템' && label !== '돌아간다') fight.turns += 1; else counts = false;
    }
    if (counts) cur += 1;
    if (run.at.gate) { // 구역을 끝까지 치른 판만 센다. 문 너머 상점 선택은 세지 않는다(다음 pos 1 도착에서 0으로 시작)
      if (viewOf(story, run).choices.find(c => c.id === id).label === '올라간다') upAt = zoneOf(run.floor);
      log.choices[zoneOf(run.floor)].push(cur);
    }
    run = choose(story, run, id);
    if (fight && fight.boss) { // 보스 싸움: 단계 도달과 한 방 죽음(설계 8장 3: 라운드를 최대 체력 60% 이상으로 시작, 방어를 골랐고, 그 라운드에 죽음)
      boss.fought = true;
      if (run.at.combat) boss.phase = Math.max(boss.phase, run.at.combat.phase || 0);
      if (run.ended && run.ended.end === 'death' && label === '방어' && hp0 >= 0.6 * run.maxHp) boss.oneShot = true;
    }
    if (fight && !run.at.combat) endFight();
  }
  if (fight) endFight(); // 싸움 중에 죽은 판
  if (boss) boss.won = !!run.ended && run.ended.end === 'victory';
  if (met.early) log.themeEarly += 1;
  if (met.late) log.themeLate += 1;
  if (met.follow) log.follow += 1;
  if (run.ended && run.ended.end === 'death' && run.path && !(story.events.find(e => e.id === lastEvent) || {}).gate) log.pathDeath[run.path] = (log.pathDeath[run.path] || 0) + 1;
  log.ends[run.ended ? run.ended.end : 'stuck'] = (log.ends[run.ended ? run.ended.end : 'stuck'] || 0) + 1;
  return { run, upAt, boss };
}

// 5구역 전투 실험: 4구역을 마치고 5구역(41~49층)에 닿은 상태를 흉내 내, 체력을 가득 채우고 그 구역 적과 싸운다.
// 정책: 'attack'(공격만, 개편 전과 같은 기준) 또는 'smart'. 같은 가방·같은 시드로 두 정책을 비교한다.
function fightLab(classId, level, bag, n, policy) {
  const main = mainStatOf(story.classes[classId]);
  const floor5 = Object.values(story.enemies).filter(e => story.events.some(ev => ev.zones.includes(ZONES) && !ev.gate && JSON.stringify(ev).includes(`"${e.id}"`)));
  let won = 0;
  let total = 0;
  let turns = 0;
  for (const enemy of floor5) for (let s = 1; s <= n; s++) {
    let run = choose(story, startRun(story, { seed: s, unlockedClassIds: [classId] }), '1');
    const stats = { ...run.stats, [main]: Math.min(STAT_CAP, (run.stats[main] || 0) + (level - 1)) };
    const maxHp = run.maxHp + 3 * (level - 1);
    run = startCombat(story, { ...run, stats, maxHp, hp: maxHp, bag, floor: (ZONES - 1) * ZONE_SIZE + 5, rng: s * 31 }, enemy.id, null, story.events.find(e => e.gate && e.zones.includes(ZONES)).id);
    for (let k = 0; run.at.combat && !run.ended && k < 200; k++) {
      const v = viewOf(story, run);
      const pick = policy === 'smart' ? smartCombat(run, v) : v.choices[0];
      if (pick.label !== '아이템' && pick.label !== '돌아간다') turns += 1;
      run = choose(story, run, pick.id);
    }
    total += 1;
    if (!run.ended || run.ended.end !== 'death') won += 1;
  }
  return { rate: won / total, turns: turns / total };
}

const makeLog = () => {
  const l = { main: {}, off: {}, levelAt: {}, goldAt: {}, arrive: {}, ends: {}, pathIn: {}, pathDeath: {}, turns: {}, choices: {}, themeEarly: 0, themeLate: 0, follow: 0, seenShop: new Set() };
  for (let z = 1; z <= ZONES; z++) { l.main[z] = []; l.off[z] = []; l.levelAt[z] = []; l.goldAt[z] = []; l.arrive[z] = 0; l.turns[z] = []; l.choices[z] = []; }
  return l;
};
const log = makeLog();
const classes = Object.keys(story.classes);
const lastBags = {};
const bossFromOne = []; // 1층부터 내려간 판의 보스 기록
const epiCount = [0, 0, 0, 0]; // 후일담 줄 수별 판 수
const epiShown = Object.fromEntries(story.epilogues.map(e => [e.id, 0])); // 줄마다 나온 판 수
// 구역 표: 1층에서 시작해 문마다 내려간다(맨 밑 문은 올라간다뿐)
for (let i = 0; i < RUNS; i++) {
  const classId = classes[i % classes.length];
  const { run, boss } = playRun(i + 1, classId, log, { gate: 'down' });
  if (boss) bossFromOne.push(boss);
  const lines = (run.ended && run.ended.epilogue) || [];
  epiCount[lines.length] += 1;
  for (const e of story.epilogues) if (lines.includes(fillTemplate(e.text, varsOf(story, run), TEMPLATE_FALLBACKS))) epiShown[e.id] += 1;
  if (zoneOf(run.floor) === ZONES) (lastBags[classId] = lastBags[classId] || []).push(run.bag);
}

const usefulPrice = z => median(Object.values(story.items).filter(i => (i.kind === 'weapon' || i.kind === 'armor') && i.shop && i.shop[0] <= z + 1 && z + 1 <= i.shop[1]).map(i => i.price));
console.log(`판 ${RUNS} (직업 ${classes.length}개 번갈아)`);
console.log('구역(층) | 도착 | 평균 레벨 | 주력 판정 | 비주력 판정 | 쉼터 앞 금화(평균) | 싸움 평균 턴 | 고른 횟수(평균, 판 수) | 쓸 만한 물건 값(중앙)');
for (let z = 1; z <= ZONES; z++) {
  const m = avg(log.main[z]);
  const o = avg(log.off[z]);
  const gold = avg(log.goldAt[z]);
  const ch = avg(log.choices[z]);
  const flag = (x, range) => (range && !Number.isNaN(x) ? (x >= range[0] - 5 && x <= range[1] + 5 ? ' ✓' : ' ✗') : '');
  const chFlag = Number.isNaN(ch) ? '' : (ch >= CHOICE_GOAL[0] && ch <= CHOICE_GOAL[1] ? ' ✓' : ' ✗');
  console.log(`${z}구역(${(z - 1) * ZONE_SIZE + 1}~${z * ZONE_SIZE}층) | ${String(log.arrive[z]).padStart(4)} | ${avg(log.levelAt[z]).toFixed(1).padStart(8)} | ${pct(m)}${flag(m, TARGET[z])} | ${pct(o)}${flag(o, OFF[z])} | ${Number.isNaN(gold) ? '   -' : gold.toFixed(1).padStart(6)} | ${avg(log.turns[z]).toFixed(1)} | ${Number.isNaN(ch) ? '-' : ch.toFixed(1)}${chFlag} (${log.choices[z].length}) | ${z < ZONES ? usefulPrice(z) : '-'}`);
}
console.log('끝난 방식:', JSON.stringify(log.ends));
console.log(`처음부터 ${ZONES * ZONE_SIZE}층까지 가 끝낸 비율: ${pct(100 * (log.ends.victory || 0) / RUNS)} (${log.ends.victory || 0}/${RUNS})`);

// 구역 생존 실험(5.9): 그 구역에 들어서서 문에서 올라간다를 고르면 산 것. 1구역은 1층 시작, 나머지는 그 구역 표석 시작.
const survival = [];
const bossFrom91 = []; // 맨 밑 구역은 91층 표석 시작(BOSS_RUNS판)의 보스 기록을 모은다
let zoneLab = null;
for (let z = 1; z <= ZONES; z++) {
  const runs = z === ZONES && BOSS ? BOSS_RUNS : RUNS;
  const per = {};
  for (const c of classes) per[c] = { up: 0, n: 0 };
  const lab = makeLog();
  for (let i = 0; i < runs; i++) {
    const classId = classes[i % classes.length];
    const { upAt, boss } = playRun(i + 1, classId, lab, { waypoint: (z - 1) * ZONE_SIZE, gate: 'up' });
    per[classId].n += 1;
    if (z === ZONES && BOSS) { if (boss) { bossFrom91.push(boss); per[classId].up += 1; } } // 맨 밑 구역은 문이 없다: 보스 앞에 닿으면 산 것
    else if (upAt === z) per[classId].up += 1;
  }
  if (z === ZONES) zoneLab = lab;
  const all = classes.reduce((a, c) => a + per[c].up, 0);
  survival.push(100 * all / runs);
  const ok = 100 * all / runs >= 80 && 100 * all / runs <= 90 ? ' ✓' : ' ✗'; // 목표 80~90%(통제자 결정 2026-12-01)
  console.log(`${z}구역 생존(${z === 1 ? '1층' : `${(z - 1) * ZONE_SIZE + 1}층`} 시작, ${z === ZONES && BOSS ? '보스 앞까지' : '문에서 올라간다'}, ${runs}판): 전체 ${pct(100 * all / runs)}${ok} · ${classes.map(c => `${story.classes[c].name} ${pct(100 * per[c].up / per[c].n)}`).join(' · ')}`);
}
if (BOSS) {
  const rate = (xs, f) => (xs.length ? 100 * xs.filter(f).length / xs.length : NaN);
  const n91 = bossFrom91.length;
  const fights = [...bossFrom91, ...bossFromOne].filter(b => b.fought);
  console.log(`10구역 고른 횟수(91층 갈림길부터 보스 사건 앞까지): ${avg(zoneLab.choices[ZONES]).toFixed(1)} (${zoneLab.choices[ZONES].length}판, 목표 ${CHOICE_GOAL.join('~')})`);
  console.log(`보스 실험: 91층 표석 시작 ${BOSS_RUNS}판 중 100층 도착 ${n91} · 1층부터 ${RUNS}판 중 도착 ${bossFromOne.length} · 보스 싸움 ${fights.length}판 (목표 200판 이상${fights.length >= 200 ? ' ✓' : ' ✗'})`);
  const win91 = rate(bossFrom91, b => b.won);
  console.log(`보스 승률(분모 100층 도착): 91층 시작 ${pct(win91)}${win91 >= 60 && win91 <= 75 ? ' ✓' : ' ✗'} (${bossFrom91.filter(b => b.won).length}/${n91}, 목표 60~75%) · 1층부터 ${pct(rate(bossFromOne, b => b.won))} (${bossFromOne.filter(b => b.won).length}/${bossFromOne.length}, 보고만)`);
  const fightTurns = xs => avg(xs.filter(b => b.fought).map(b => b.turns));
  console.log(`보스 싸움 평균 턴(이긴 판·진 판 모두): 91층 시작 ${fightTurns(bossFrom91).toFixed(1)} · 1층부터 ${fightTurns(bossFromOne).toFixed(1)}`);
  const reach = xs => [0, 1, 2].map(p => `${p + 1}단계 ${pct(rate(xs.filter(b => b.fought), b => b.phase >= p))}`).join(' · ');
  console.log(`보스 단계 도달률: 91층 시작 ${reach(bossFrom91)} · 1층부터 ${reach(bossFromOne)}`);
  const oneShots = fights.filter(b => b.oneShot).length;
  console.log(`한 방 죽음(라운드를 최대 체력 60% 이상으로 시작, 방어를 고르고 그 라운드에 죽음): ${oneShots}/${fights.length}판 (목표 0${oneShots === 0 ? ' ✓' : ' ✗'})`);
  const winners = bossFromOne.filter(b => b.won);
  console.log(`1층부터 이긴 ${winners.length}판 중 봉인한다가 보인 판 ${pct(rate(winners, b => b.sealSeen))} · 지켜 온 것을 내민다가 보인 판 ${pct(rate(winners, b => b.itemSeen))} (보고만)`);
}
console.log(`구역 생존 한 줄: ${survival.map((x, i) => `${i + 1}구역 ${x.toFixed(0)}%`).join(' · ')}`);
console.log(`구역마다 고른 횟수 한 줄: ${Array.from({ length: ZONES }, (_, i) => `${i + 1}구역 ${avg(log.choices[i + 1]).toFixed(1)}`).join(' · ')} (목표 ${CHOICE_GOAL.join('~')})`);
console.log(`싸움 평균 턴: ${Array.from({ length: ZONES }, (_, i) => `${i + 1}구역 ${avg(log.turns[i + 1]).toFixed(1)}`).join(' · ')}`);

const labRows = { attack: [], smart: [] };
for (const [policy, title] of [['attack', '공격만'], ['smart', '똑똑한 정책']]) {
  console.log(`${ZONES}구역 전투 생존(41~49층, ${title}, 체력 가득, 레벨 5, 주력 무기·방어구 가정):`);
  for (const classId of classes) {
    const bags = lastBags[classId] || [];
    const res = bags.slice(0, 15).map(bag => fightLab(classId, 5, bag, 20, policy));
    if (!res.length) res.push(fightLab(classId, 5, story.classes[classId].items, 20, policy));
    const rates = res.map(r => 100 * r.rate);
    labRows[policy].push({ avg: avg(rates), turns: avg(res.map(r => r.turns)) });
    console.log(`  ${story.classes[classId].name}: 평균 ${pct(avg(rates))} · 최저 ${pct(Math.min(...rates))} · 평균 턴 ${avg(res.map(r => r.turns)).toFixed(1)} (가방 ${rates.length}개)`);
  }
}
const labAvg = policy => avg(labRows[policy].map(r => r.avg));
console.log(`똑똑한 정책 − 공격만: 직업별 ${labRows.smart.map((r, i) => (r.avg - labRows.attack[i].avg).toFixed(0)).join('/')}%p · 전체 ${(labAvg('smart') - labAvg('attack')).toFixed(1)}%p`);
console.log('길별 들어간 횟수 · 그 길에서 죽은 비율(문 사건에서의 죽음 제외):');
for (const p of story.paths) {
  const n = log.pathIn[p.id] || 0;
  console.log(`  ${p.id} (${p.zones.join(',')}구역): ${n} · ${pct(n ? 100 * (log.pathDeath[p.id] || 0) / n : NaN)}`);
}
console.log(`주제 사건을 만난 판: 1~2구역 ${pct(100 * log.themeEarly / RUNS)} · 4~5구역 ${pct(100 * log.themeLate / RUNS)}`);
console.log(`후속 사건이 나온 판 ${pct(100 * log.follow / RUNS)}`);
const epiPct = n => 100 * n / RUNS;
console.log(`후일담 줄 수(1~3줄 판 비율): ${[0, 1, 2, 3].map(n => `${n}줄 ${epiPct(epiCount[n]).toFixed(1)}%`).join(' · ')} · 2줄 이상 ${epiPct(epiCount[2] + epiCount[3]).toFixed(1)}% (목표 80%)`);
console.log('후일담 줄마다 나온 판 비율:');
for (const e of story.epilogues) console.log(`  ${e.id} (${e.slot}): ${epiPct(epiShown[e.id]).toFixed(1)}%`);
const never = story.epilogues.filter(e => !epiShown[e.id]).map(e => e.id);
const rare = story.epilogues.filter(e => epiShown[e.id] && epiPct(epiShown[e.id]) < 1).map(e => e.id);
console.log(`한 번도 안 나온 줄: ${never.join(', ') || '없음'}`);
console.log(`1% 미만으로 나온 줄: ${rare.join(', ') || '없음'}`);
