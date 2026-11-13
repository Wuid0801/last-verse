const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadStory, validateStory, FLOORS, EVENTS_PER_FLOOR, BAG_SIZE, STATS } = require('../../src/engine/story');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'story-min');
const fresh = () => loadStory(FIXTURE);
const errsOf = (mutate) => { const s = fresh(); mutate(s); return validateStory(s); };
const firstChoice = (s) => s.events[0].steps[s.events[0].start].choices[0];

test('exports constants', () => {
  assert.deepEqual([FLOORS, EVENTS_PER_FLOOR, BAG_SIZE], [5, 4, 6]);
  assert.deepEqual(STATS, ['str', 'agi', 'per', 'wil']);
});

test('loads fixture', () => {
  const s = loadStory(FIXTURE);
  assert.ok(s.classes.sellsword && s.events.length === 27);
  assert.equal(s.classes.scout.unlockAfterRuns, 1);
});

test('missing dir loads as empty story', () => {
  const s = loadStory(path.join(os.tmpdir(), 'no-such-story-dir'));
  assert.deepEqual([s.classes, s.items, s.enemies, s.events, s.openings, s.endings], [{}, {}, {}, [], [], []]);
});

test('fixture is valid', () => assert.deepEqual(validateStory(fresh()), []));

test('reports broken references', () => {
  const s = fresh();
  s.events[0].steps[s.events[0].start].choices[0].outcome = { text: 'x', effects: [{ addItem: 'nope' }], next: 'missing-step' };
  const errs = validateStory(s);
  assert.ok(errs.some(e => e.includes('nope')));
  assert.ok(errs.some(e => e.includes('missing-step')));
});

test('reports unknown enemy, class item, requires item/stat', () => {
  const errs = errsOf(s => {
    s.events[0].steps.inside.choices[0].outcome.next = { combat: 'no-enemy', then: null };
    s.classes.sellsword.items.push('no-item');
    s.events[1].requires = { items: ['no-req'], stats: { luck: 1 } };
  });
  for (const w of ['no-enemy', 'no-item', 'no-req', 'luck']) assert.ok(errs.some(e => e.includes(w)), w);
});

test('check needs success and failure; no check needs outcome', () => {
  const a = errsOf(s => { delete s.events[0].steps.door.choices[0].failure; });
  assert.ok(a.some(e => e.includes('f1-rusty-door') && e.includes('failure')));
  const b = errsOf(s => { delete s.events[0].steps.door.choices[1].outcome; });
  assert.ok(b.some(e => e.includes('f1-rusty-door') && e.includes('outcome')));
});

test('reports unknown stat, effect key, template var, josa pair', () => {
  const errs = errsOf(s => {
    s.events[0].steps.door.choices[0].check.stat = 'luck';
    s.events[0].steps.door.choices[1].outcome.effects = [{ teleport: 1 }];
    s.events[1].steps.a.text = '{몬스터} 와 {무기:이거}';
  });
  for (const w of ['luck', 'teleport', '몬스터', '이거']) assert.ok(errs.some(e => e.includes(w)), w);
});

test('reports step loop with no way out', () => {
  const errs = errsOf(s => {
    s.events[0].steps.door.choices.splice(1, 1);
    s.events[0].steps.door.choices[0].success.next = 'door';
    s.events[0].steps.door.choices[0].failure.next = 'door';
  });
  assert.ok(errs.some(e => e.includes('f1-rusty-door') && e.includes('door')));
});

test('reports floor with too few plain events, missing exit', () => {
  const a = errsOf(s => { s.events = s.events.filter(e => !e.id.startsWith('f3-')); });
  assert.ok(a.some(e => e.includes('3층')));
  const b = errsOf(s => { s.events = s.events.filter(e => !e.exit); });
  assert.ok(b.some(e => e.includes('exit')));
});

test('reports missing ending and bad theme item', () => {
  const a = errsOf(s => { s.endings = s.endings.filter(e => !(e.end === 'escape' && e.kept === false)); });
  assert.ok(a.some(e => e.includes('lantern') && e.includes('escape')));
  const b = errsOf(s => { s.openings[0].themeItem = 'potion'; });
  assert.ok(b.some(e => e.includes('potion')));
});

test('reports duplicate ids', () => {
  const a = errsOf(s => { s.events.push(s.events[0]); });
  assert.ok(a.some(e => e.includes('f1-rusty-door')));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-'));
  try {
    fs.writeFileSync(path.join(dir, 'items.json'), JSON.stringify([{ id: 'x', kind: 'key' }, { id: 'x', kind: 'key' }]));
    assert.ok(validateStory(loadStory(dir)).some(e => e.includes('x')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('CLI exits 0 silently on fixture, 1 with errors', () => {
  const cli = path.join(__dirname, '..', '..', 'scripts', 'validate-story.js');
  const ok = spawnSync('node', [cli, FIXTURE], { encoding: 'utf8' });
  assert.deepEqual([ok.status, ok.stdout, ok.stderr], [0, '', '']);
  const bad = spawnSync('node', [cli, path.join(os.tmpdir(), 'no-such-story-dir')], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.ok(bad.stdout.length > 0);
});

test('reports flags no event sets, at event and choice level', () => {
  const a = errsOf(s => { s.events.find(e => e.id === 'f3-collapsed-hall').requires.flags = ['prayd']; });
  assert.ok(a.some(e => e.includes('f3-collapsed-hall') && e.includes('prayd')));
  const b = errsOf(s => { s.events.find(e => e.id === 'f4-black-pool').requires.notFlags = ['prayd']; });
  assert.ok(b.some(e => e.includes('f4-black-pool') && e.includes('prayd')));
  const c = errsOf(s => { s.events.find(e => e.id === 'f2-candle-room').steps.a.choices[0].requires.flags = ['prayd']; });
  assert.ok(c.some(e => e.includes('f2-candle-room') && e.includes('prayd')));
});

test('reports event theme with no opening', () => {
  const errs = errsOf(s => { s.events.find(e => e.id === 'lantern-gust').theme = 'lamtern'; });
  assert.ok(errs.some(e => e.includes('lantern-gust') && e.includes('lamtern')));
});

test('reports more than one addItem in one outcome', () => {
  const errs = errsOf(s => { firstChoice(s).outcome = { text: 'x', effects: [{ addItem: 'potion' }, { addItem: 'potion' }], next: null }; });
  assert.ok(errs.some(e => e.includes('addItem') && e.includes('선택지 1')));
});

test('requires.gold must be a non-negative integer, at event or choice level', () => {
  const errs = errsOf(s => {
    s.events[1].requires = { gold: -1 };
    s.events[2].steps.a.choices[0].requires = { gold: 1.5 };
  });
  assert.ok(errs.some(e => e.includes('f1-dripping-hall') && e.includes('gold')), 'event level');
  assert.ok(errs.some(e => e.includes('f1-bone-pile') && e.includes('gold')), 'choice level');
  assert.deepEqual(errsOf(s => { s.events[2].steps.a.choices[0].requires = { gold: 3 }; }), validateStory(fresh()));
});

test('a choice label with a brace is an error (labels are shown raw)', () => {
  const errs = errsOf(s => { firstChoice(s).label = '{무기}를 든다'; });
  assert.ok(errs.some(e => e.includes('선택지 1') && e.includes('{')));
});

test('next.end other than escape is an error', () => {
  const bad = errsOf(s => { firstChoice(s).outcome = { text: 'x', next: { end: 'death' } }; });
  assert.ok(bad.some(e => e.includes('end') && e.includes('death')));
  assert.deepEqual(errsOf(s => { firstChoice(s).outcome = { text: 'x', next: { end: 'escape' } }; }), []);
});

test('a JSON parse error names the file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-'));
  try {
    fs.writeFileSync(path.join(dir, 'items.json'), '[ broken');
    assert.throws(() => loadStory(dir), /items.json/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
