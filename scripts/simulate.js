// 밸런스 확인용 시뮬레이션. 앱 없이 엔진 함수만 쓴다. 실행: node scripts/simulate.js [판 수=300]
// "주력 플레이": 직업의 가장 높은 능력치를 주력으로 정해 레벨업마다 올리고, 사건에서는 성공률이 가장 높은 판정을,
// 전투에서는 공격(체력이 1/3 아래면 회복 아이템)을, 상점에서는 더 좋은 무기·방어구를 먼저 산다.
// 설계 5.9·5.12의 합격 기준과 비교해 출력한다.
const path = require('path');
const { loadStory, FLOORS } = require('../src/engine/story');
const { createRng } = require('../src/engine/rng');
const { successChance } = require('../src/engine/check');
const { startRun, viewOf, choose, useItem, bestWeapon, bestArmor } = require('../src/engine/run');
const { startCombat } = require('../src/engine/combat');
const { buyPrice } = require('../src/engine/shop');
const { STAT_CAP } = require('../src/engine/growth');

const story = loadStory(path.join(__dirname, '..', 'data'));
const RUNS = Number(process.argv[2]) || 300;
const STATS = ['str', 'agi', 'per', 'wil'];
const TARGET = { 1: [60, 65], 3: [55, 60], 5: [55, 60] }; // 주력 판정 성공률 목표(5.9)
const OFF = { 1: [40, 50], 3: [30, 40], 5: [25, 35] };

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

function pickChoice(run, rng, main, log) {
  const v = viewOf(story, run);
  const ids = v.choices.filter(c => c.id !== '0');
  const byLabel = label => ids.find(c => c.label === label);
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
    (c.check.stat === main ? log.main : log.off)[run.floor].push(chance);
  }
  const checked = ids.filter(c => c.chance).sort((a, b) => b.chance.success - a.chance.success);
  if (checked.length && checked[0].chance.success >= 40) return checked[0].id;
  return (ids.find(c => !c.chance) || ids[0]).id;
}

function playRun(seed, classId, log) {
  const main = mainStatOf(story.classes[classId]);
  const rng = createRng(seed * 7919 + 13);
  let run = startRun(story, { seed, unlockedClassIds: [classId] });
  run = choose(story, run, '1');
  const reached = new Set();
  let prevPath = null;
  let prevEvent = null;
  let lastEvent = null; // 죽기 직전에 있던 사건(싸움 중이면 그 싸움의 사건)
  let fight = null; // 지금 하는 싸움: 시작한 층과 지금까지 쓴 턴(아이템 메뉴 여닫기는 턴이 아니다)
  const met = { early: false, late: false, follow: false };
  for (let n = 0; !run.ended && n < 3000; n++) {
    if (!reached.has(run.floor)) { reached.add(run.floor); log.levelAt[run.floor].push(run.level); log.arrive[run.floor] += 1; }
    if (run.at.shop && !run.at.shop.selling && !log.seenShop.has(`${seed}:${classId}:${run.floor}`)) {
      log.seenShop.add(`${seed}:${classId}:${run.floor}`);
      log.goldAt[run.floor].push(run.gold);
    }
    if (!run.at.combat && run.hp * 2 < run.maxHp) { // 싸움 밖에서는 체력이 절반 아래면 회복 아이템을 쓴다
      const n2 = viewOf(story, run).sheet?.bag.findIndex(i => i.usable);
      if (n2 >= 0) { run = useItem(story, run, n2); continue; }
    }
    if (run.path && run.path !== prevPath) log.pathIn[run.path] = (log.pathIn[run.path] || 0) + 1;
    prevPath = run.path;
    if (run.at.event && run.at.event !== prevEvent) { // 사건이 새로 시작됐다
      const ev = story.events.find(e => e.id === run.at.event);
      if (ev.theme && ev.theme === run.theme) { if (run.floor <= 2) met.early = true; else if (run.floor >= 4) met.late = true; }
      if (!ev.theme && !ev.exit && ev.requires && Object.keys(ev.requires).length) met.follow = true;
    }
    prevEvent = run.at.event || null;
    lastEvent = run.at.event || (run.at.combat && run.at.combat.event) || lastEvent;
    const id = pickChoice(run, rng, main, log);
    if (run.at.combat) {
      fight = fight || { floor: run.floor, turns: 0 };
      const label = viewOf(story, run).choices.find(c => c.id === id).label;
      if (label !== '아이템' && label !== '돌아간다') fight.turns += 1;
    }
    run = choose(story, run, id);
    if (fight && !run.at.combat) { log.turns[fight.floor].push(fight.turns); fight = null; }
  }
  if (fight) log.turns[fight.floor].push(fight.turns); // 싸움 중에 죽은 판
  if (met.early) log.themeEarly += 1;
  if (met.late) log.themeLate += 1;
  if (met.follow) log.follow += 1;
  if (run.ended && run.ended.end === 'death' && run.path && !(story.events.find(e => e.id === lastEvent) || {}).exit) log.pathDeath[run.path] = (log.pathDeath[run.path] || 0) + 1;
  log.ends[run.ended ? run.ended.end : 'stuck'] = (log.ends[run.ended ? run.ended.end : 'stuck'] || 0) + 1;
  return run;
}

// 5층 전투 실험: 4층을 마치고 5층에 닿은 상태를 흉내 내, 체력을 가득 채우고 5층 적과 싸운다.
// 정책: 'attack'(공격만, 개편 전과 같은 기준) 또는 'smart'. 같은 가방·같은 시드로 두 정책을 비교한다.
function fightLab(classId, level, bag, n, policy) {
  const main = mainStatOf(story.classes[classId]);
  const floor5 = Object.values(story.enemies).filter(e => story.events.some(ev => ev.floors.includes(FLOORS) && JSON.stringify(ev).includes(`"${e.id}"`)));
  let won = 0;
  let total = 0;
  let turns = 0;
  for (const enemy of floor5) for (let s = 1; s <= n; s++) {
    let run = choose(story, startRun(story, { seed: s, unlockedClassIds: [classId] }), '1');
    const stats = { ...run.stats, [main]: Math.min(STAT_CAP, (run.stats[main] || 0) + (level - 1)) };
    const maxHp = run.maxHp + 3 * (level - 1);
    run = startCombat(story, { ...run, stats, maxHp, hp: maxHp, bag, floor: FLOORS, rng: s * 31 }, enemy.id, null, story.events.find(e => e.exit).id);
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

const log = { main: {}, off: {}, levelAt: {}, goldAt: {}, arrive: {}, ends: {}, pathIn: {}, pathDeath: {}, turns: {}, themeEarly: 0, themeLate: 0, follow: 0, seenShop: new Set() };
for (let f = 1; f <= FLOORS; f++) { log.main[f] = []; log.off[f] = []; log.levelAt[f] = []; log.goldAt[f] = []; log.arrive[f] = 0; log.turns[f] = []; }
const classes = Object.keys(story.classes);
const lastBags = {};
for (let i = 0; i < RUNS; i++) {
  const classId = classes[i % classes.length];
  const run = playRun(i + 1, classId, log);
  if (run.floor === FLOORS) (lastBags[classId] = lastBags[classId] || []).push(run.bag);
}

const usefulPrice = f => median(Object.values(story.items).filter(i => (i.kind === 'weapon' || i.kind === 'armor') && i.shop && i.shop[0] <= f + 1 && f + 1 <= i.shop[1]).map(i => i.price));
console.log(`판 ${RUNS} (직업 ${classes.length}개 번갈아)`);
console.log('층 | 도착 | 평균 레벨 | 주력 판정 | 비주력 판정 | 계단참 금화(평균) | 쓸 만한 물건 값(중앙)');
for (let f = 1; f <= FLOORS; f++) {
  const m = avg(log.main[f]);
  const o = avg(log.off[f]);
  const gold = avg(log.goldAt[f]);
  const flag = (x, range) => (range && !Number.isNaN(x) ? (x >= range[0] - 5 && x <= range[1] + 5 ? ' ✓' : ' ✗') : '');
  console.log(`${f}  | ${String(log.arrive[f]).padStart(4)} | ${avg(log.levelAt[f]).toFixed(1).padStart(8)} | ${pct(m)}${flag(m, TARGET[f])} | ${pct(o)}${flag(o, OFF[f])} | ${Number.isNaN(gold) ? '   -' : gold.toFixed(1).padStart(6)} | ${f < FLOORS ? usefulPrice(f) : '-'}`);
}
console.log('끝난 방식:', JSON.stringify(log.ends), `· 탈출률 ${pct(100 * (log.ends.escape || 0) / RUNS)}`);
console.log(`싸움 평균 턴: ${Array.from({ length: FLOORS }, (_, i) => `${i + 1}층 ${avg(log.turns[i + 1]).toFixed(1)}`).join(' · ')}`);
const labRows = { attack: [], smart: [] };
for (const [policy, title] of [['attack', '공격만'], ['smart', '똑똑한 정책']]) {
  console.log(`5층 전투 생존(${title}, 체력 가득, 레벨 5, 주력 무기·방어구 가정):`);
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
console.log('길별 들어간 횟수 · 그 길에서 죽은 비율(5층은 탈출 사건에서의 죽음 제외):');
for (const p of story.paths) {
  const n = log.pathIn[p.id] || 0;
  console.log(`  ${p.id} (${p.floors.join(',')}층): ${n} · ${pct(n ? 100 * (log.pathDeath[p.id] || 0) / n : NaN)}`);
}
console.log(`주제 사건을 만난 판: 1~2층 ${pct(100 * log.themeEarly / RUNS)} · 4~5층 ${pct(100 * log.themeLate / RUNS)}`);
console.log(`후속 사건이 나온 판 ${pct(100 * log.follow / RUNS)}`);
