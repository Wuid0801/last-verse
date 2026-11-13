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
    assert.ok(STATS.every(k => between(c.stats[k], -1, 3)), `${c.id} stat out of -1..3`);
    assert.ok(between(STATS.reduce((sum, k) => sum + c.stats[k], 0), 4, 5), `${c.id} stat sum`);
    assert.ok(between(c.hp, 16, 24), `${c.id} hp`);
    assert.equal(c.items.length, 2, `${c.id} items`);
    for (const id of c.items) assert.ok(story.items[id], `${c.id}: missing item ${id}`);
  }
});

test('general items: 20+, weapons 6+, consumables 6+, keys 3+', () => {
  const items = Object.values(story.items).filter(i => i.kind !== 'theme');
  const of = (kind) => items.filter(i => i.kind === kind);
  assert.ok(items.length >= 20, `general items ${items.length}`);
  assert.ok(items.every(i => ['weapon', 'consumable', 'key'].includes(i.kind)));
  assert.ok(of('weapon').length >= 6, `weapons ${of('weapon').length}`);
  assert.ok(of('consumable').length >= 6, `consumables ${of('consumable').length}`);
  assert.ok(of('key').length >= 3, `keys ${of('key').length}`);
  for (const w of of('weapon')) assert.ok(STATS.includes(w.stat) && between(w.damage, 1, 20), w.id);
  for (const c of of('consumable')) assert.ok(between(c.heal, 1, 20), c.id);
});

test('enemies: 15+, numbers in range, difficulty spread over floors 1-5', () => {
  const es = Object.values(story.enemies);
  assert.ok(es.length >= 15, `enemies ${es.length}`);
  for (const e of es) {
    assert.ok(between(e.hp, 4, 30) && between(e.defense, 9, 16) && between(e.attack.dc, 10, 16)
      && between(e.attack.damage, 1, 20), e.id);
  }
  // Evenly spread: every fifth of the hp range has at least 2 enemies, and defense/dc reach both ends.
  for (const [lo, hi] of [[4, 8], [9, 13], [14, 19], [20, 24], [25, 30]]) {
    assert.ok(es.filter(e => between(e.hp, lo, hi)).length >= 2, `hp ${lo}-${hi}`);
  }
  const defs = es.map(e => e.defense);
  const dcs = es.map(e => e.attack.dc);
  assert.deepEqual([Math.min(...defs), Math.max(...defs)], [9, 16]);
  assert.deepEqual([Math.min(...dcs), Math.max(...dcs)], [10, 16]);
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
const early = story.events.filter(e => !e.theme && !e.exit && e.floors.some(f => f <= 3));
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
    const n = early.filter(e => e.floors.includes(f) && plain(e)).length;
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
  const usedAnywhere = new Set(story.events.flatMap(e => requiresOf(e).flatMap(flagsOf)));
  for (const f of set) assert.ok(usedAnywhere.has(f), `flag '${f}' is never required`);
  // A gate is reachable only if its flag can be set on the same floor or earlier.
  const firstFloor = f => Math.min(...setters.filter(e => effectsOf(e, 'setFlag').includes(f)).flatMap(e => e.floors));
  for (const e of users) {
    for (const f of requiresOf(e).flatMap(flagsOf)) {
      if (set.has(f)) assert.ok(firstFloor(f) <= Math.max(...e.floors), `${e.id}: '${f}' is set too late`);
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
    const fs = e.floors.filter(f => f <= 3);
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
const deep = story.events.filter(e => !e.theme && e.floors.length && e.floors.every(f => f >= 4));
const exits = story.events.filter(e => e.exit);
const DEEP_DC = { 4: [13, 16], 5: [14, 17] };

test('events floors 4-5: 12+ plain per floor, 3+ exit events on floor 5, 60+ general events in all', () => {
  const plain = e => !e.exit && !flagsOf(e.requires).length && !(e.requires?.items || []).length
    && !Object.keys(e.requires?.stats || {}).length && !(e.requires?.gold > 0);
  for (const f of [4, 5]) {
    const n = deep.filter(e => e.floors.includes(f) && plain(e)).length;
    assert.ok(n >= 12, `floor ${f}: plain events ${n}`);
  }
  assert.ok(exits.length >= 3, `exit events ${exits.length}`);
  for (const e of exits) assert.deepEqual(e.floors, [5], e.id);
  const general = story.events.filter(e => !e.theme && !e.exit).length;
  assert.ok(general >= 60, `general events ${general}`);
});

test('exit events: no event-level requires, a path to escape, no theme-object variable', () => {
  for (const e of exits) {
    assert.ok(!e.requires, `${e.id}: an exit must always be drawable`);
    const nexts = outcomesOf(e).map(o => o.next);
    assert.ok(nexts.some(n => n?.end === 'escape'), `${e.id}: no escape`);
    assert.doesNotMatch(JSON.stringify(e), /\{주제 물건/, e.id);
  }
});

test('events floors 4-5: title, 2-4 choices per step with one open to all, floor DCs, short text, flags used', () => {
  for (const e of deep) {
    assert.ok(e.title, e.id);
    for (const [sid, s] of Object.entries(e.steps)) {
      assert.ok(between(s.choices.length, 2, 4), `${e.id} ${sid}: ${s.choices.length} choices`);
      assert.ok(s.choices.some(c => !c.requires), `${e.id} ${sid}: no choice open to everyone`);
    }
    const lo = Math.max(...e.floors.map(f => DEEP_DC[f][0]));
    const hi = Math.min(...e.floors.map(f => DEEP_DC[f][1]));
    for (const c of choicesOf(e)) if (c.check) assert.ok(between(c.check.dc, lo, hi), `${e.id}: dc ${c.check.dc}`);
    for (const t of [...Object.values(e.steps).map(s => s.text), ...outcomesOf(e).map(o => o.text)]) {
      assert.ok(t.split(/[.!?]+/).filter(s => /[가-힣]/.test(s)).length <= 3, `${e.id}: ${t}`);
    }
  }
  const usedAnywhere = new Set(story.events.flatMap(e => requiresOf(e).flatMap(flagsOf)));
  for (const f of deep.flatMap(e => effectsOf(e, 'setFlag'))) assert.ok(usedAnywhere.has(f), `flag '${f}' is never required`);
  // The two weapons held back for the deep floors are given there.
  const given = new Set(deep.flatMap(e => effectsOf(e, 'addItem')));
  for (const id of ['starless-blade', 'saint-thighbone']) assert.ok(given.has(id), id);
});

// Theme-object events: the only place the run's theme lives.
const themed = story.events.filter(e => e.theme);
const ALL_DC = { 1: [10, 13], 2: [11, 14], 3: [12, 15], 4: [13, 16], 5: [14, 17] };
const losesIt = o => (o.effects || []).some(x => x.loseThemeItem);

test('theme events: 3+ per theme, each theme can lose its object and open a choice with it, floors 1-5 even', () => {
  const themes = [...new Set(story.openings.map(o => o.theme))];
  assert.ok(themed.length >= 36, `theme events ${themed.length}`);
  for (const t of themes) {
    const item = story.openings.find(o => o.theme === t).themeItem;
    const es = themed.filter(e => e.theme === t);
    assert.ok(es.length >= 3, `${t}: ${es.length} events`);
    assert.ok(es.some(e => outcomesOf(e).some(losesIt)), `${t}: no way to lose it`);
    assert.ok(es.some(e => choicesOf(e).some(c => (c.requires?.items || []).includes(item))), `${t}: no choice it opens`);
    assert.deepEqual([...new Set(es.flatMap(e => e.floors))].sort(), [1, 2, 3, 4, 5], `${t}: floors`);
  }
  for (const f of [1, 2, 3, 4, 5]) {
    const n = themed.filter(e => e.floors.includes(f)).length;
    assert.ok(n >= 8, `floor ${f}: theme events ${n}`);
  }
});

test('theme events: shape, floor DCs, short text; losing the object is a choice with a price', () => {
  const themeItems = new Set(story.openings.map(o => o.themeItem));
  for (const e of themed) {
    assert.ok(e.title && !e.exit, e.id);
    for (const [sid, s] of Object.entries(e.steps)) {
      assert.ok(between(s.choices.length, 2, 4), `${e.id} ${sid}: ${s.choices.length} choices`);
      assert.ok(s.choices.some(c => !c.requires), `${e.id} ${sid}: no choice open to everyone`);
      const outs = c => [c.outcome, c.success, c.failure].filter(Boolean);
      if (s.choices.some(c => outs(c).some(losesIt))) {
        assert.ok(s.choices.some(c => !c.requires && !outs(c).some(losesIt)), `${e.id} ${sid}: losing it is forced`);
      }
    }
    const lo = Math.max(...e.floors.map(f => ALL_DC[f][0]));
    const hi = Math.min(...e.floors.map(f => ALL_DC[f][1]));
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
  const gated = story.events.filter(e => !e.exit).flatMap(e => choicesOf(e)
    .filter(c => Object.keys(c.requires?.stats || {}).length).map(c => ({ e, stats: c.requires.stats })));
  assert.ok(gated.length >= 12, `stat-gated choices ${gated.length}`);
  assert.deepEqual([...new Set(gated.flatMap(g => Object.keys(g.stats)))].sort(), [...STATS].sort());
  for (const g of gated) for (const v of Object.values(g.stats)) assert.ok(v === 2 || v === 3, g.e.id);
  for (const f of [1, 2, 3, 4, 5]) {
    const n = gated.filter(g => g.e.floors.includes(f)).length;
    assert.ok(n >= 2, `floor ${f}: ${n} stat-gated choices`);
  }
});

test('choice labels carry no template braces', () => {
  for (const e of story.events) for (const c of choicesOf(e)) assert.doesNotMatch(c.label, /[{}]/, `${e.id}: ${c.label}`);
});
