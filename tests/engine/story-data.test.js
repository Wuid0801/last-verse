const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory, STATS } = require('../../src/engine/story');

const story = loadStory(path.join(__dirname, '../../data'));
const between = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;

test('classes: 3 starting + unlocks after 3 and 8 runs, stats/hp/items in range', () => {
  const cs = Object.values(story.classes);
  assert.equal(cs.length, 5);
  assert.deepEqual(cs.map(c => c.unlockAfterRuns).sort((a, b) => a - b), [0, 0, 0, 3, 8]);
  for (const c of cs) {
    assert.deepEqual(Object.keys(c.stats).sort(), [...STATS].sort(), c.id);
    assert.ok(STATS.every(k => between(c.stats[k], 0, 3)), `${c.id} stat out of 0..3`); // 마이너스 능력치는 없다(사용자 결정 2026-11-19)
    assert.ok(between(STATS.reduce((sum, k) => sum + c.stats[k], 0), 4, 6), `${c.id} stat sum`);
    assert.ok(between(c.hp, 16, 24), `${c.id} hp`);
    assert.equal(c.items.length, 2, `${c.id} items`);
    for (const id of c.items) assert.ok(story.items[id], `${c.id}: missing item ${id}`);
  }
});

test('general items: 20+, weapons 6+, consumables 6+, keys 3+', () => {
  const items = Object.values(story.items).filter(i => i.kind !== 'theme');
  const of = (kind) => items.filter(i => i.kind === kind);
  assert.ok(items.length >= 20, `general items ${items.length}`);
  assert.ok(items.every(i => ['weapon', 'armor', 'consumable', 'key'].includes(i.kind))); // 방어구는 2차에서 더했다
  assert.ok(of('weapon').length >= 6, `weapons ${of('weapon').length}`);
  assert.ok(of('consumable').length >= 6, `consumables ${of('consumable').length}`);
  assert.ok(of('key').length >= 3, `keys ${of('key').length}`);
  for (const w of of('weapon')) assert.ok(STATS.includes(w.stat) && between(w.damage, 1, 20), w.id);
  for (const c of of('consumable')) assert.ok(c.cure ? c.heal === undefined || between(c.heal, 1, 20) : between(c.heal, 1, 20), c.id); // 해독약·붕대는 cure가 있다
});

test('enemies: 15+, numbers in range, difficulty spread over zones 1-10', () => {
  const es = Object.values(story.enemies).filter(e => !e.phases); // 보스(단계가 있는 적)는 따로 본다(boss event shape)
  assert.ok(es.length >= 15, `enemies ${es.length}`);
  for (const e of es) {
    assert.ok(between(e.hp, 4, 30) && between(e.defense, 9, 16) && between(e.attack.dc, 10, 17)
      && between(e.attack.damage, 1, 20), e.id);
  }
  // Evenly spread: every fifth of the hp range has at least 2 enemies, and defense/dc reach both ends.
  for (const [lo, hi] of [[4, 8], [9, 13], [14, 19], [20, 24], [25, 30]]) {
    assert.ok(es.filter(e => between(e.hp, lo, hi)).length >= 2, `hp ${lo}-${hi}`);
  }
  const defs = es.map(e => e.defense);
  const dcs = es.map(e => e.attack.dc);
  assert.deepEqual([Math.min(...defs), Math.max(...defs)], [9, 16]);
  assert.deepEqual([Math.min(...dcs), Math.max(...dcs)], [10, 17]); // 10구역 회랑 파수꾼이 17
});

test('openings: 12 distinct themes, each with a first sentence and its own theme item', () => {
  const themes = new Set(story.openings.map(o => o.theme));
  assert.equal(themes.size, 12);
  assert.equal(Object.values(story.items).filter(i => i.kind === 'theme').length, 12);
  for (const t of themes) {
    const items = new Set(story.openings.filter(o => o.theme === t).map(o => o.themeItem));
    assert.equal(items.size, 1, t);
    assert.equal(story.items[[...items][0]]?.kind, 'theme', t);
  }
  assert.equal(new Set(story.openings.map(o => o.themeItem)).size, 12);
  // Openings are filled before descent (floor 0, theme item not yet kept), so they take no variables.
  for (const o of story.openings) assert.doesNotMatch(o.text, /\{/, o.id);
  for (const o of story.openings) assert.ok(o.text.includes(story.items[o.themeItem].name), o.id);
});

test('endings: every theme × end × kept, each answering the first sentence through its theme item', () => {
  const nameOf = Object.fromEntries(story.openings.map(o => [o.theme, story.items[o.themeItem]?.name]));
  assert.ok(story.endings.length >= 72, `endings ${story.endings.length}`);
  for (const theme of Object.keys(nameOf)) {
    for (const end of ['death', 'escape', 'giveup']) {
      for (const kept of [true, false]) {
        assert.ok(story.endings.some(e => e.theme === theme && e.end === end && e.kept === kept), `${theme} ${end} ${kept}`);
      }
    }
  }
  for (const e of story.endings) {
    const where = `${e.theme}/${e.end}/${e.kept}: ${e.text}`;
    assert.ok(nameOf[e.theme], where);
    // A lost theme item fills {주제 물건} with '빈손', so lost endings name the object outright.
    if (e.kept) assert.ok(e.text.includes(nameOf[e.theme]) || e.text.includes('{주제 물건'), where);
    else assert.ok(e.text.includes(nameOf[e.theme]) && !e.text.includes('{주제 물건'), where);
  }
  // The spec puts the last foe met into the poem.
  assert.ok(story.endings.filter(e => e.text.includes('{마지막 적')).length >= 5);
});

test('ids are kebab-case English, names are Korean', () => {
  for (const x of [...Object.values(story.classes), ...Object.values(story.items), ...Object.values(story.enemies)]) {
    assert.match(x.id, /^[a-z]+(-[a-z]+)*$/);
    assert.match(x.name, /^[가-힣 ]+$/, x.id);
  }
});

// Floors 1-3 general events (theme and exit events belong to later tasks).
const early = story.events.filter(e => !e.theme && !e.gate && e.zones.some(f => f <= 3));
const DC_RANGE = { 1: [10, 13], 2: [11, 14], 3: [12, 15] };
const choicesOf = e => Object.values(e.steps).flatMap(s => s.choices);
const outcomesOf = e => choicesOf(e).flatMap(c => [c.outcome, c.success, c.failure].filter(Boolean));
const effectsOf = (e, key) => outcomesOf(e).flatMap(o => (o.effects || []).filter(x => key in x).map(x => x[key]));
const flagsOf = r => [...(r?.flags || []), ...(r?.notFlags || [])];
const requiresOf = e => [e.requires, ...choicesOf(e).map(c => c.requires)];

test('events floors 1-3: 12+ plain per floor, checks 80%+, fights 25%+, items 6+', () => {
  const plain = e => !flagsOf(e.requires).length && !(e.requires?.items || []).length
    && !Object.keys(e.requires?.stats || {}).length && !(e.requires?.gold > 0);
  for (const f of [1, 2, 3]) {
    const n = early.filter(e => e.zones.includes(f) && plain(e)).length;
    assert.ok(n >= 12, `floor ${f}: plain events ${n}`);
  }
  const share = pred => early.filter(pred).length / early.length;
  assert.ok(share(e => choicesOf(e).some(c => c.check)) >= 0.8, 'events with a check');
  assert.ok(share(e => outcomesOf(e).some(o => o.next?.combat)) >= 0.25, 'events leading to a fight');
  assert.ok(early.filter(e => effectsOf(e, 'addItem').length).length >= 6, 'events giving an item');
});

test('events floors 1-3: 5+ events leave flags, 5+ use them, every flag is used and reachable', () => {
  const setters = early.filter(e => effectsOf(e, 'setFlag').length);
  const set = new Set(setters.flatMap(e => effectsOf(e, 'setFlag')));
  const users = early.filter(e => requiresOf(e).some(r => flagsOf(r).some(f => set.has(f))));
  assert.ok(setters.length >= 5, `setters ${setters.length}`);
  assert.ok(users.length >= 5, `users ${users.length}`);
  const usedAnywhere = new Set([...story.events.flatMap(e => requiresOf(e).flatMap(flagsOf)), ...story.epilogues.flatMap(e => flagsOf(e.when))]);
  for (const f of set) assert.ok(usedAnywhere.has(f), `flag '${f}' is never required`);
  // A gate is reachable only if its flag can be set on the same floor or earlier.
  const firstFloor = f => Math.min(...setters.filter(e => effectsOf(e, 'setFlag').includes(f)).flatMap(e => e.zones));
  for (const e of users) {
    for (const f of requiresOf(e).flatMap(flagsOf)) {
      if (set.has(f)) assert.ok(firstFloor(f) <= Math.max(...e.zones), `${e.id}: '${f}' is set too late`);
    }
  }
});

test('events floors 1-3: title, 2-4 choices per step with one open to all, floor DCs, short text', () => {
  for (const e of early) {
    assert.ok(e.title, e.id);
    for (const [sid, s] of Object.entries(e.steps)) {
      assert.ok(between(s.choices.length, 2, 4), `${e.id} ${sid}: ${s.choices.length} choices`);
      assert.ok(s.choices.some(c => !c.requires), `${e.id} ${sid}: no choice open to everyone`);
    }
    const fs = e.zones.filter(f => f <= 3);
    const lo = Math.max(...fs.map(f => DC_RANGE[f][0]));
    const hi = Math.min(...fs.map(f => DC_RANGE[f][1]));
    for (const c of choicesOf(e)) if (c.check) assert.ok(between(c.check.dc, lo, hi), `${e.id}: dc ${c.check.dc}`);
    for (const t of [...Object.values(e.steps).map(s => s.text), ...outcomesOf(e).map(o => o.text)]) {
      assert.ok(t.split(/[.!?]+/).filter(s => /[가-힣]/.test(s)).length <= 3, `${e.id}: ${t}`);
    }
  }
});

test('events: a choice that spends gold requires at least that much gold', () => {
  for (const e of story.events) {
    for (const c of choicesOf(e)) {
      const spends = [c.outcome, c.success, c.failure].filter(Boolean)
        .flatMap(o => (o.effects || []).filter(x => x.gold < 0).map(x => -x.gold));
      if (spends.length) assert.ok((c.requires?.gold || 0) >= Math.max(...spends), `${e.id}: ${c.label}`);
    }
  }
});

// Floors 4-5 general events and exit events (no theme events here).
const deep = story.events.filter(e => !e.theme && e.zones.length && e.zones.every(f => f >= 4));
const exits = story.events.filter(e => e.gate);
const DEEP_DC = { 4: [13, 16], 5: [14, 17], 6: [15, 17], 7: [16, 18], 8: [16, 18], 9: [17, 19], 10: [18, 20] };

test('events floors 4-5: 12+ plain per floor, 3+ exit events on floor 5, 60+ general events in all', () => {
  const plain = e => !e.gate && !flagsOf(e.requires).length && !(e.requires?.items || []).length
    && !Object.keys(e.requires?.stats || {}).length && !(e.requires?.gold > 0);
  for (const f of [4, 5]) {
    const n = deep.filter(e => e.zones.includes(f) && plain(e)).length;
    assert.ok(n >= 12, `floor ${f}: plain events ${n}`);
  }
  assert.ok(exits.length >= 3, `exit events ${exits.length}`);
  const general = story.events.filter(e => !e.theme && !e.gate).length;
  assert.ok(general >= 60, `general events ${general}`);
});

test('gate events: no event-level requires, an end to the event, no theme-object variable', () => {
  for (const e of exits.filter(x => !x.boss)) { // 보스 사건은 문 선택으로 끝나지 않고 승리로 끝난다(boss event shape)
    assert.ok(!e.requires, `${e.id}: an exit must always be drawable`);
    const nexts = outcomesOf(e).map(o => o.next);
    assert.ok(nexts.some(n => n === null), `${e.id}: no way to end the event`); // 판은 문 선택이 끝낸다
    assert.doesNotMatch(JSON.stringify(e), /\{주제 물건/, e.id);
  }
});

test('events zones 4-7: title, 2-4 choices per step with one open to all, floor DCs, short text, flags used', () => {
  for (const e of deep) {
    assert.ok(e.title, e.id);
    for (const [sid, s] of Object.entries(e.steps)) {
      assert.ok(between(s.choices.length, 2, 4), `${e.id} ${sid}: ${s.choices.length} choices`);
      assert.ok(s.choices.some(c => !c.requires), `${e.id} ${sid}: no choice open to everyone`);
    }
    const lo = Math.max(...e.zones.map(f => DEEP_DC[f][0]));
    const hi = Math.min(...e.zones.map(f => DEEP_DC[f][1]));
    for (const c of choicesOf(e)) if (c.check) assert.ok(between(c.check.dc, lo, hi), `${e.id}: dc ${c.check.dc}`);
    for (const t of [...Object.values(e.steps).map(s => s.text), ...outcomesOf(e).map(o => o.text)]) {
      assert.ok(t.split(/[.!?]+/).filter(s => /[가-힣]/.test(s)).length <= 3, `${e.id}: ${t}`);
    }
  }
  const usedAnywhere = new Set([...story.events.flatMap(e => requiresOf(e).flatMap(flagsOf)), ...story.epilogues.flatMap(e => flagsOf(e.when))]);
  for (const f of deep.flatMap(e => effectsOf(e, 'setFlag'))) assert.ok(usedAnywhere.has(f), `flag '${f}' is never required`);
  // The two weapons held back for the deep floors are given there.
  const given = new Set(deep.flatMap(e => effectsOf(e, 'addItem')));
  for (const id of ['starless-blade', 'saint-thighbone']) assert.ok(given.has(id), id);
});

// Theme-object events: the only place the run's theme lives.
const themed = story.events.filter(e => e.theme);
const ALL_DC = { 1: [10, 13], 2: [11, 14], 3: [12, 15], 4: [13, 16], 5: [14, 17], 6: [15, 17], 7: [16, 18], 8: [16, 19], 9: [16, 19], 10: [18, 20] }; // 주제 사건은 8·9구역 모두 16~19
const losesIt = o => (o.effects || []).some(x => x.loseThemeItem);

test('theme events: 3+ per theme, each theme can lose its object and open a choice with it, zones 1-5 even, plus one deep zone (6-9)', () => {
  const themes = [...new Set(story.openings.map(o => o.theme))];
  assert.ok(themed.length >= 48, `theme events ${themed.length}`);
  for (const t of themes) {
    const item = story.openings.find(o => o.theme === t).themeItem;
    const es = themed.filter(e => e.theme === t);
    assert.ok(es.length >= 3, `${t}: ${es.length} events`);
    assert.ok(es.some(e => outcomesOf(e).some(losesIt)), `${t}: no way to lose it`);
    assert.ok(es.some(e => choicesOf(e).some(c => (c.requires?.items || []).includes(item))), `${t}: no choice it opens`);
    const zs = new Set(es.flatMap(e => e.zones));
    assert.deepEqual([1, 2, 3, 4, 5].filter(z => !zs.has(z)), [], `${t}: floors`);
    assert.ok([6, 7, 8, 9].some(z => zs.has(z)), `${t}: no deep-zone event`); // 깊은 주제 사건은 주제마다 한 구역(6~9)
  }
  for (const f of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    const n = themed.filter(e => e.zones.includes(f)).length;
    assert.ok(n >= (f >= 6 ? 6 : 8), `floor ${f}: theme events ${n}`);
  }
});

test('theme events: shape, floor DCs, short text; losing the object is a choice with a price', () => {
  const themeItems = new Set(story.openings.map(o => o.themeItem));
  for (const e of themed) {
    assert.ok(e.title && !e.gate, e.id);
    for (const [sid, s] of Object.entries(e.steps)) {
      assert.ok(between(s.choices.length, 2, 4), `${e.id} ${sid}: ${s.choices.length} choices`);
      assert.ok(s.choices.some(c => !c.requires), `${e.id} ${sid}: no choice open to everyone`);
      const outs = c => [c.outcome, c.success, c.failure].filter(Boolean);
      if (s.choices.some(c => outs(c).some(losesIt))) {
        assert.ok(s.choices.some(c => !c.requires && !outs(c).some(losesIt)), `${e.id} ${sid}: losing it is forced`);
      }
    }
    const lo = Math.max(...e.zones.map(f => ALL_DC[f][0]));
    const hi = Math.min(...e.zones.map(f => ALL_DC[f][1]));
    for (const c of choicesOf(e)) if (c.check) assert.ok(between(c.check.dc, lo, hi), `${e.id}: dc ${c.check.dc}`);
    for (const t of [...Object.values(e.steps).map(s => s.text), ...outcomesOf(e).map(o => o.text)]) {
      assert.ok(t.split(/[.!?]+/).filter(s => /[가-힣]/.test(s)).length <= 3, `${e.id}: ${t}`);
    }
    for (const o of outcomesOf(e).filter(losesIt)) {
      // The object is gone when the text is shown, so {주제 물건} would print 빈손.
      assert.doesNotMatch(o.text, /\{주제 물건/, `${e.id}: ${o.text}`);
      const name = story.items[story.openings.find(x => x.theme === e.theme).themeItem].name;
      assert.ok(o.text.includes(name), `${e.id}: lose text does not name ${name}: ${o.text}`);
      assert.ok((o.effects || []).some(x => !x.loseThemeItem), `${e.id}: losing it is free: ${o.text}`);
    }
    for (const id of [...effectsOf(e, 'addItem'), ...effectsOf(e, 'removeItem')]) assert.ok(!themeItems.has(id), `${e.id}: ${id}`);
  }
});

test('random playthroughs end cleanly', () => {
  const { startRun, viewOf, choose, resumeRun } = require('../../src/engine/run');
  const { createRng } = require('../../src/engine/rng');
  const unlockedClassIds = Object.keys(story.classes);
  const seen = { kept: 0, lost: 0, escape: 0, death: 0 };
  for (let seed = 1; seed <= 60; seed++) {
    const pick = createRng(seed + 1000);
    let run = startRun(story, { seed, unlockedClassIds });
    for (let n = 0; !run.ended && n < 2000; n++) {
      const ids = viewOf(story, run).choices.map(c => c.id).filter(id => id !== '0');
      run = choose(story, run, ids[Math.floor(pick.next() * ids.length)]);
      assert.deepEqual(resumeRun(story, JSON.parse(JSON.stringify(run))), run, `seed ${seed} step ${n}: save does not resume`);
    }
    assert.ok(run.ended, `seed ${seed}: did not end`);
    for (const line of run.transcript) assert.doesNotMatch(line.text, /\{/, `seed ${seed}`);
    assert.doesNotMatch(run.ended.first, /\{/, `seed ${seed}`);
    assert.doesNotMatch(run.ended.last, /\{/, `seed ${seed}`);
    seen[run.themeItemKept ? 'kept' : 'lost']++;
    seen[run.ended.end] = (seen[run.ended.end] || 0) + 1;
  }
  for (const k of ['kept', 'lost', 'escape', 'death']) assert.ok(seen[k] > 0, `no run ended ${k}: ${JSON.stringify(seen)}`);
});

test('stat-gated choices: 12+, all four stats, 2+ on every floor, threshold 2 or 3', () => {
  const gated = story.events.filter(e => !e.gate).flatMap(e => choicesOf(e)
    .filter(c => Object.keys(c.requires?.stats || {}).length).map(c => ({ e, stats: c.requires.stats })));
  assert.ok(gated.length >= 12, `stat-gated choices ${gated.length}`);
  assert.deepEqual([...new Set(gated.flatMap(g => Object.keys(g.stats)))].sort(), [...STATS].sort());
  for (const g of gated) for (const v of Object.values(g.stats)) assert.ok(v === 2 || v === 3, g.e.id);
  for (const f of [1, 2, 3, 4, 5]) {
    const n = gated.filter(g => g.e.zones.includes(f)).length;
    assert.ok(n >= 2, `floor ${f}: ${n} stat-gated choices`);
  }
});

test('choice labels carry no template braces', () => {
  for (const e of story.events) for (const c of choicesOf(e)) assert.doesNotMatch(c.label, /[{}]/, `${e.id}: ${c.label}`);
});

// 2차 1단계: 방어구, 상인, 갈림길·레벨업 문장, 사건 변주 시범
test('armor tiers', () => {
  const armor = Object.values(story.items).filter(i => i.kind === 'armor');
  for (const [cut, from, to] of [[1, 2, 3], [2, 3, 4], [3, 4, 5]]) {
    const tier = armor.filter(i => i.armor === cut);
    assert.ok(tier.length >= 2, `armor -${cut}: ${tier.length}`);
    assert.ok(tier.every(i => i.shop && i.shop[0] <= from && i.shop[1] >= to), `armor -${cut}: sold for floors ${from}-${to}`);
  }
});

test('every merchant can stock three items for zones 2 to 7', () => {
  const { stockFor, SHOP_STOCK_MIN } = require('../../src/engine/shop');
  assert.ok(story.merchants.length >= 3 && story.merchants.length <= 4);
  for (const m of story.merchants) for (let f = 2; f <= 7; f++) {
    assert.ok(stockFor(story, m, f).length >= SHOP_STOCK_MIN, `${m.id} floor ${f}`);
  }
});

test('lines have at least six fork and six level-up sentences', () => {
  assert.ok(story.lines.fork.length >= 6);
  assert.ok(story.lines.levelUp.length >= 6);
});

test('three events carry two or more variants', () => {
  assert.ok(story.events.filter(e => (e.variants || []).length >= 2).length >= 3);
});

// 글 속 금화 개수("두 닢")는 그 사건의 실제 금화 값과 같아야 한다(금화 값을 바꾸면 글도 따라 바꾼다).
test('coin counts written in event text match a gold amount of that event', () => {
  const ONES = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];
  const word = n => (n <= 10 ? ONES[n] : n < 20 ? '열' + ONES[n - 10] : n === 20 ? '스무' : n < 30 ? '스물' + ONES[n - 20]
    : n === 30 ? '서른' : '서른' + ONES[n - 30]);
  const NUM = Object.fromEntries(Array.from({ length: 39 }, (_, i) => [word(i + 1), i + 1]));
  const RE = new RegExp(`(?<![가-힣])(${Object.keys(NUM).sort((a, b) => b.length - a.length).join('|')}) 닢`, 'g');
  const wrong = [];
  for (const e of story.events) {
    const json = JSON.stringify(e);
    const golds = new Set([...json.matchAll(/"gold":(-?\d+)/g)].map(m => Math.abs(Number(m[1]))));
    for (const m of json.matchAll(RE)) if (!golds.has(NUM[m[1]])) wrong.push(`${e.id}: ${m[0]}`);
  }
  assert.deepEqual(wrong, []);
});

// 층마다 길을 고른다(설계 2026-11-19-last-verse-paths). 한 층의 두 길은 이름도 분위기도 다르다.
test('every floor offers two paths with distinct names, ids and Korean text', () => {
  for (let f = 1; f <= 7; f++) {
    const paths = story.paths.filter(p => p.zones.includes(f));
    assert.ok(paths.length >= 2, `${f}층`);
    assert.equal(new Set(paths.map(p => p.name)).size, paths.length);
  }
  assert.equal(new Set(story.paths.map(p => p.name)).size, story.paths.length);
  for (const p of story.paths) {
    assert.match(p.id, /^[a-z]+(-[a-z]+)*$/);
    assert.match(p.name, /^[가-힣 ]+$/, p.id);
    assert.ok(p.text.length <= 24, `${p.id}: 갈림길 설명은 짧게`);
  }
});

test('every path can fill its floor without repeats, and the data passes validation', () => {
  const { validateStory } = require('../../src/engine/story');
  assert.deepEqual(validateStory(story), []);
  for (const p of story.paths) for (const f of p.zones) {
    const plain = story.events.filter(e => e.path === p.id && e.zones.includes(f) && !e.requires);
    assert.ok(plain.length >= (f === 5 ? 3 : 4), `${p.id} ${f}층: ${plain.length}`);
  }
  assert.ok(story.events.every(e => !('hint' in e)), 'hint는 길이 대신한다');
});

const BASE = require('./stage-baseline.json');
const STAGE_PATHS = ['rain-culvert', 'root-hollow', 'dead-market', 'kiln-row', 'grave-lane', 'dead-shaft', 'chain-hall', 'tallow-road', 'fungal-garden', 'frost-hall', 'sunken-spire', 'mourning-gallery', 'stone-gut', 'drowned-way', 'rust-hunt', 'pale-pasture', 'bone-court', 'salt-cathedral', 'sleeping-barracks', 'hanging-orchard', 'starless-shore', 'ash-archive', 'hollow-throne-road', 'bleeding-vein', 'still-pool', 'headless-abbey', 'painted-sky', 'grave-of-names', 'last-stair', 'unrotting-garden', 'backward-hours', 'throne-hall']; // 길 하나를 다 채울 때마다 그 길 id를 더한다(설계 5.1·5.2)

test('existing ids are kept', () => {
  for (const id of BASE.events) assert.ok(story.events.some(e => e.id === id), id);
  for (const id of BASE.enemies) assert.ok(story.enemies[id], id);
  for (const id of BASE.items) assert.ok(story.items[id], id);
  for (const id of BASE.paths) assert.ok(story.paths.some(p => p.id === id), id);
});

for (const pathId of STAGE_PATHS) test(`stage ${pathId}: shape rules (design 5.2)`, () => {
  const path = story.paths.find(p => p.id === pathId);
  assert.ok(path, 'path exists');
  const floor = path.zones[0];
  const evs = story.events.filter(e => e.path === pathId);
  const fresh = evs.filter(e => !BASE.events.includes(e.id));
  // 수와 모양 — 길 전체(기존 + 새)
  assert.ok(evs.filter(e => !e.requires).length >= 12, `plain ${evs.length}`);
  // 6·7구역은 길이 구역의 적·사건을 나눠 쓰고 사건이 짧아서 규칙마다 현재 길들이 채우는 최저값만 요구한다(설계 5.8, 0은 그 값이 0인 길이 있다는 뜻)
  const MIN = floor >= 6 && floor <= 7 ? { steps: 2, multi: 1 / 12, gold: 0, item: 0, own: 0 } : { steps: 3, multi: 0.5, gold: 2, item: 1, own: 1 };
  assert.ok(evs.some(e => Object.keys(e.steps).length >= MIN.steps), `a ${MIN.steps}-step event`);
  assert.ok(evs.filter(e => choicesOf(e).some(c => c.check)).length >= 0.8 * evs.length, 'checks 80%+');
  assert.deepEqual([...new Set(evs.flatMap(e => choicesOf(e).filter(c => c.check).map(c => c.check.stat)))].sort(), [...STATS].sort());
  // 깊은 구역은 싸움 대부분이 판정 실패에서 시작하고 모든 사건에 싸우지 않는 선택지가 있어서 상한이 0.6이다
  const fights = evs.filter(e => outcomesOf(e).some(o => o.next && o.next.combat)).length / evs.length;
  assert.ok(fights >= 0.25 && fights <= (floor >= 6 && floor <= 7 ? 0.6 : 0.35), `fights ${fights.toFixed(2)}`);
  assert.ok(evs.flatMap(choicesOf).filter(c => (c.requires?.gold || 0) > 0).length >= MIN.gold, `gold-spending choices ${MIN.gold}+`);
  assert.ok(evs.filter(e => effectsOf(e, 'addItem').length).length >= 2, 'item-giving events 2+');
  assert.ok(evs.flatMap(choicesOf).filter(c => (c.requires?.items || []).length).length >= MIN.item, 'an item-requiring choice');
  // 새 사건만
  assert.ok(fresh.filter(e => Object.keys(e.steps).length >= 2).length >= MIN.multi * fresh.length, 'new: multi-step share');
  const res = o => o && [o.effects, o.next]; // 글은 빼고 결과(효과·다음)만 비교한다
  for (const e of fresh) for (const s of Object.values(e.steps)) {
    const results = s.choices.map(c => JSON.stringify([c.check?.stat, res(c.outcome), res(c.success), res(c.failure)]));
    assert.equal(new Set(results).size, results.length, `${e.id}: every choice leads somewhere different`);
  }
  // Review Focus 5: no theme object names
  const THEME_NAMES = Object.values(story.items).filter(i => i.kind === 'theme').map(i => i.name);
  for (const e of fresh) for (const name of THEME_NAMES) assert.ok(!JSON.stringify(e).includes(name), `${e.id}: ${name}`);
  // Review Focus 2: required items are obtainable by then
  const obtainable = new Set([
    ...Object.values(story.classes).flatMap(c => c.items),
    ...Object.values(story.items).filter(i => i.shop && i.shop[0] <= floor).map(i => i.id),
    ...story.events.filter(e => !e.theme && !e.gate && (e.zones.some(f => f < floor) || e.path === pathId)).flatMap(e => effectsOf(e, 'addItem')),
  ]);
  for (const c of evs.flatMap(choicesOf)) for (const id of c.requires?.items || []) assert.ok(obtainable.has(id), `${id} by floor ${floor}`);
  // 새 길은 자기 적이 하나 이상
  const foes = e => outcomesOf(e).filter(o => o.next && o.next.combat).map(o => o.next.combat);
  if (!BASE.paths.includes(pathId)) { // 6·7구역은 구역의 적 다섯을 길들이 나눠 쓴다(3단계 계획)
    const others = new Set(story.events.filter(e => e.path !== pathId && !e.theme).flatMap(foes)); // 주제 사건은 어느 길에서나 나오므로 그 구역 적을 빌려 쓴다
    assert.ok(evs.flatMap(foes).filter(id => !others.has(id)).length >= MIN.own, 'an enemy of its own');
  }
});

test('new enemies stay inside their floor band', () => {
  const BAND = { 7: [4, 8, 9, 12, 10, 12, 2, 4], 10: [9, 12, 10, 13, 11, 13, 2, 3], 13: [14, 19, 10, 13, 11, 14, 4, 5], 16: [20, 24, 12, 14, 12, 15, 5, 5], 19: [18, 30, 12, 16, 12, 16, 5, 7], 22: [20, 24, 12, 14, 13, 15, 5, 6], 25: [20, 24, 13, 15, 13, 16, 6, 6], 28: [20, 25, 13, 15, 13, 16, 6, 6], 31: [20, 25, 13, 15, 13, 16, 6, 6], 34: [22, 28, 14, 16, 15, 17, 6, 7] }; // 8·9구역은 시뮬레이션 균형으로 계획의 시작 수치를 낮춘 범위 // 6·7구역은 계획의 시작 수치를 3단계 균형(시뮬레이션)에서 낮춘 범위
  const xps = [22, 25, 28, 31, 34]; // 깊을수록 약해지면 안 된다: 6구역부터 구역마다 범위가 앞 구역보다 낮지 않다
  for (let i = 1; i < xps.length; i++) for (let k = 0; k < 8; k += 2) assert.ok(BAND[xps[i]][k] >= BAND[xps[i - 1]][k] && BAND[xps[i]][k + 1] >= BAND[xps[i - 1]][k + 1], `band ${xps[i]} below ${xps[i - 1]}`);
  const GOLD = { 7: 4, 10: 5, 13: 7, 16: 8, 19: 10, 22: 11, 25: 12, 28: 13, 31: 14, 34: 15 };
  for (const e of Object.values(story.enemies).filter(e => !BASE.enemies.includes(e.id) && !e.noFlee)) {
    const b = BAND[e.xp];
    assert.ok(b, `${e.id}: xp must be 7/10/13/16/19/22/25/28/31/34`);
    assert.equal(e.gold, GOLD[e.xp], e.id);
    assert.ok(between(e.hp, b[0], b[1]) && between(e.defense, b[2], b[3]) && between(e.attack.dc, b[4], b[5]) && between(e.attack.damage, b[6], b[7]), e.id);
  }
});

test('stage totals: 4/4/3/3/3/3/3/3/3/3 paths, all 17 checked, 205+ general events, variants, few new items', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(f => story.paths.filter(p => p.zones.includes(f)).length), [4, 4, 3, 3, 3, 3, 3, 3, 3, 3]);
  assert.deepEqual([...STAGE_PATHS].sort(), story.paths.map(p => p.id).sort());
  assert.ok(story.events.filter(e => !e.theme && !e.gate).length >= 205);
  const fresh = story.events.filter(e => !e.theme && !e.gate && !BASE.events.includes(e.id));
  assert.ok(fresh.filter(e => (e.variants || []).length >= 2).length >= 30, 'variants on about a quarter of new events');
  const newItems = Object.values(story.items).filter(i => !BASE.items.includes(i.id) && !(i.shop && i.shop[0] >= 6)); // 6~9구역 장비는 따로 센다
  assert.ok(newItems.length <= 5 && newItems.every(i => (!i.shop || ['antidote', 'bandage'].includes(i.id)) && ['consumable', 'key'].includes(i.kind)));
});

// 배움 선택지는 경험치 대신 능력치를 준다(설계 2026-11-25-last-verse-stat-rewards).
test('learning choices reward stats', () => {
  const withStat = story.events.flatMap(e => outcomesOf(e).filter(o => (o.effects || []).some(x => 'stat' in x)).map(o => ({ e, o })));
  assert.ok(withStat.length >= 6 && withStat.length <= 10, `stat rewards ${withStat.length}`);
  for (const { e, o } of withStat) assert.ok(o.effects.filter(x => 'stat' in x).length <= 2, e.id);
  const scale = story.events.find(e => e.id === 'f2-lost-weight').steps.b.choices.find(c => c.label === '저울질 비결을 듣는다');
  assert.deepEqual(scale.outcome.effects.filter(x => 'stat' in x).map(x => x.stat).sort(), ['agi', 'per']);
});

// 전투 콘텐츠(설계 5.5, 5.6): 적 특징, 무기 동사, 해독약·붕대 사건 보상.
test('every enemy has 1-2 known traits', () => {
  for (const e of Object.values(story.enemies)) {
    assert.ok(Array.isArray(e.traits) && e.traits.length >= 1 && e.traits.length <= 2, `${e.id} traits`);
    for (const t of e.traits) assert.ok(story.traits[t], `${e.id}: unknown trait ${t}`);
  }
});

test('floor-1 enemies have no heavy/hardened/stun traits', () => {
  for (const e of Object.values(story.enemies).filter(x => x.xp === 7 || x.id === 'threshold-keeper')) {
    for (const id of e.traits) {
      const t = story.traits[id];
      assert.ok(!t.heavy && !t.hardened && !(t.onHit && t.onHit.status === 'stun'), `${e.id}: ${id}`);
    }
  }
});

test('weapons with onHit have at most one and a known status', () => {
  const { STATUSES } = require('../../src/engine/status');
  for (const w of Object.values(story.items).filter(i => i.kind === 'weapon' && i.onHit)) {
    assert.ok(!Array.isArray(w.onHit) && STATUSES[w.onHit.status], w.id);
  }
});

test('every weapon has a verb', () => {
  for (const w of Object.values(story.items).filter(i => i.kind === 'weapon')) {
    assert.ok(typeof w.verb === 'string' && w.verb.trim(), w.id);
  }
});

test('cure items are given by 4+ events on floors 2-5', () => {
  const givers = story.events.filter(e => e.zones.some(f => f >= 2) && /"addItem":\s*"(antidote|bandage)"/.test(JSON.stringify(e)));
  assert.ok(givers.length >= 4, `cure givers ${givers.length}`);
});

// 6·7구역 장비 한 단계: 새 무기 3(능력치 하나씩, 피해 5), 새 소모품 2, 모두 상점 [6, 7].
test('zone 6-7 gear: 3 weapons with verbs across str/agi/per, 2 consumables, all sold in zones 6-7', () => {
  const fresh = Object.values(story.items).filter(i => i.shop && i.shop[0] === 6);
  const weapons = fresh.filter(i => i.kind === 'weapon');
  assert.equal(weapons.length, 3);
  assert.deepEqual(weapons.map(w => w.stat).sort(), ['agi', 'per', 'str']);
  for (const w of weapons) assert.ok(w.damage === 5 && w.verb, w.id);
  assert.equal(fresh.filter(i => i.kind === 'consumable').length, 2);
  assert.ok(fresh.every(i => i.shop[1] === 7), 'sold in zones 6-7');
});

test('zone 8-9 gear: 3 weapons with verbs across str/agi/per, 2 consumables, all sold in zones 8-9', () => {
  const fresh = Object.values(story.items).filter(i => i.shop && i.shop[0] === 8);
  const weapons = fresh.filter(i => i.kind === 'weapon');
  assert.equal(weapons.length, 3);
  assert.deepEqual(weapons.map(w => w.stat).sort(), ['agi', 'per', 'str']);
  for (const w of weapons) assert.ok(w.damage === 6 && w.verb, w.id);
  assert.equal(fresh.filter(i => i.kind === 'consumable').length, 2);
  assert.ok(fresh.every(i => i.shop[1] === 9), 'sold in zones 8-9');
});

// 문 사건과 문지기(설계 5.2, 5.6).
const KEEPER_ZONES = [1, 2, 3, 4, 6, 7, 8, 9]; // 문지기가 있는 구역(5구역 문은 싸움이 없다)
const ZONE_XP = { 1: 7, 2: 10, 3: 13, 4: 16, 6: 22, 7: 25, 8: 28, 9: 31 }; // 구역 적의 경험치로 구역을 알아본다
test('zones 1-10 each have 3+ paths and 1+ gate event', () => {
  for (let z = 1; z <= 10; z++) {
    assert.ok(story.paths.filter(p => p.zones.includes(z)).length >= 3, `zone ${z} paths`);
    assert.ok(story.events.filter(e => e.gate && e.zones.includes(z)).length >= 1, `zone ${z} gate`);
  }
});

test('gatekeepers are noFlee and stronger than their zone', () => {
  for (const e of Object.values(story.enemies)) assert.ok(e.noFlee === undefined || typeof e.noFlee === 'boolean', e.id);
  const keepers = Object.values(story.enemies).filter(e => e.noFlee && !e.phases).sort((a, b) => a.xp - b.xp);
  assert.equal(keepers.length, KEEPER_ZONES.length);
  keepers.forEach((k, i) => {
    const z = KEEPER_ZONES[i];
    const foes = Object.values(story.enemies).filter(e => !e.noFlee && e.xp === ZONE_XP[z]);
    const top = f => Math.max(...foes.map(f));
    assert.ok(k.hp >= top(e => e.hp) && k.attack.dc >= top(e => e.attack.dc) && k.attack.damage >= top(e => e.attack.damage), `${k.id} hp/attack`);
    assert.ok(k.defense > top(e => e.defense), `${k.id} defense`);
    assert.equal(k.xp, Math.round(1.5 * ZONE_XP[z]), k.id);
    assert.equal(k.gold, Math.round(1.5 * foes[0].gold), k.id);
    assert.equal(k.traits.length, 2, k.id);
    const used = story.events.filter(e => e.gate && e.zones.includes(z)).flatMap(outcomesOf).filter(o => o.next && o.next.combat === k.id);
    assert.ok(used.length, `${k.id} is fought at the zone-${z} gate`);
  });
});

test('old exit events are zone 5 gates only', () => {
  const old = story.events.filter(e => e.id.startsWith('exit-'));
  assert.equal(old.length, 4);
  for (const e of old) assert.deepEqual(e.zones, [5], e.id);
});

const OLD_FLAGS = ['spared-dog', 'read-names', 'woke-dead', 'ash-brow', 'promised-toll', 'stole-offering', 'freed-captive', 'lit-brazier', 'heard-omen', 'learned-hymn', 'sentinel-word', 'well-omen'];
// 선택지의 결과(outcome/success)에서 setFlag를 모은다: 표지 -> 그 선택지 라벨들
function flagChoices() {
  const out = {};
  for (const ev of story.events) for (const step of Object.values(ev.steps)) for (const c of step.choices || []) {
    for (const o of [c.outcome, c.success]) for (const f of (o && o.effects) || []) if (f.setFlag) (out[f.setFlag] ||= []).push({ ev: ev.id, label: c.label });
  }
  return out;
}

test('epilogues: 40ish lines, every slot used, every end type has a 그날 default', () => {
  const eps = story.epilogues;
  assert.ok(eps.length >= 36 && eps.length <= 80, `epilogues ${eps.length}`);
  for (const slot of ['그날', '사람들', '남은 것']) assert.ok(eps.some(e => e.slot === slot), slot);
  for (const end of ['death', 'escape', 'giveup']) {
    assert.ok(eps.some(e => e.slot === '그날' && Object.keys(e.when).join() === 'end' && e.when.end.includes(end)), `${end} default`);
  }
});

test('deed flags: 12+ new, set by a labeled choice, each used by an epilogue line or by an event', () => {
  const set = flagChoices();
  const fresh = Object.keys(set).filter(f => !OLD_FLAGS.includes(f));
  assert.ok(fresh.length >= 12, `new flags ${fresh.length}`);
  const used = new Set(story.epilogues.flatMap(e => [...(e.when.flags || []), ...(e.when.notFlags || [])]));
  const required = new Set(story.events.flatMap(e => requiresOf(e).flatMap(flagsOf)));
  for (const f of fresh) {
    assert.ok(set[f].every(c => c.label), f);
    assert.ok(used.has(f) || required.has(f), `${f} is used by no epilogue and no event`);
  }
});

test('every flag an epilogue uses is set by some event', () => {
  const set = flagChoices();
  for (const e of story.epilogues) for (const f of [...(e.when.flags || []), ...(e.when.notFlags || [])]) assert.ok(set[f], `${e.id}: ${f}`);
});

// 보스 사건과 마지막 문장(설계 4.3, 8장).
const boss = story.events.find(e => e.boss);

test('1~9 zones each offer a mercy-flag choice', () => {
  const mercy = boss.steps.end.choices.find(c => c.label === '봉인한다').requires.anyFlags;
  assert.ok(mercy.length >= 1);
  for (let z = 1; z <= 9; z++) {
    const here = story.events.filter(e => e.zones.includes(z) && effectsOf(e, 'setFlag').some(f => mercy.includes(f)));
    assert.ok(here.length >= 1, `zone ${z}: no choice sets a mercy flag`);
  }
});

test('boss event shape: 4 endings with the planned labels, flags and conditions', () => {
  assert.equal(story.events.filter(e => e.boss).length, 1);
  assert.deepEqual([boss.zones, boss.gate, boss.path], [[10], true, undefined]);
  const ender = story.enemies['the-ender'];
  assert.ok(ender.noFlee && ender.phases.length === 2);
  assert.ok(boss.steps[boss.start].choices.every(c => c.outcome.next.combat === 'the-ender' && c.outcome.next.then === 'end'));
  const ends = boss.steps.end.choices;
  assert.deepEqual(ends.map(c => c.label), ['끝낸다', '왕좌에 앉는다', '봉인한다', '지켜 온 것을 내민다']);
  assert.deepEqual(ends.map(c => c.outcome.effects), ['boss-ended', 'boss-throned', 'boss-sealed', 'boss-rewritten'].map(f => [{ setFlag: f }]));
  for (const c of ends) assert.deepEqual(c.outcome.next, { end: 'victory' }, c.label);
  assert.equal(ends[0].requires, undefined);
  assert.equal(ends[1].requires, undefined);
  assert.deepEqual(Object.keys(ends[2].requires).sort(), ['anyFlags', 'fromTop']);
  assert.equal(ends[2].requires.fromTop, true);
  assert.ok(Array.isArray(ends[2].requires.anyFlags) && ends[2].requires.anyFlags.length >= 1);
  assert.deepEqual(ends[3].requires, { fromTop: true, themeKept: true });
  assert.ok(!ends[3].outcome.effects.some(x => x.loseThemeItem), 'the theme object is not lost');
});

test('anyFlags is any-of: only the second flag opens the seal choice', () => {
  const { startRun, beginDescent, viewOf } = require('../../src/engine/run');
  const [, second] = boss.steps.end.choices[2].requires.anyFlags;
  const base = beginDescent(story, startRun(story, { seed: 8, unlockedClassIds: ['exiled-knight'] }), 'exiled-knight');
  const at = flags => viewOf(story, { ...base, floor: 100, start: 1, flags, usedEvents: [boss.id], at: { event: boss.id, step: 'end' } }).choices.map(c => c.label);
  assert.ok(second);
  assert.ok(!at([]).includes('봉인한다'));
  assert.ok(at([second]).includes('봉인한다'));
});

test('victory has 24 last sentences: 12 themes x kept/lost', () => {
  const wins = story.endings.filter(e => e.end === 'victory');
  assert.equal(wins.length, 24);
  const themes = [...new Set(story.openings.map(o => o.theme))];
  for (const t of themes) for (const kept of [true, false]) assert.equal(wins.filter(e => e.theme === t && e.kept === kept).length, 1, `${t} ${kept}`);
});
