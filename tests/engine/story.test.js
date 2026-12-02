const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadStory, validateStory, ZONE_SIZE, REST_POS, GATE_POS, zoneOf, posOf, bottomZone, BAG_SIZE, STATS } = require('../../src/engine/story');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'story-min');
const fresh = () => loadStory(FIXTURE);
const errsOf = (mutate) => { const s = fresh(); mutate(s); return validateStory(s); };
const firstChoice = (s) => s.events[0].steps[s.events[0].start].choices[0];

test('exports constants', () => {
  assert.deepEqual([ZONE_SIZE, REST_POS, GATE_POS, BAG_SIZE], [10, 5, 10, 6]);
  assert.deepEqual(STATS, ['str', 'agi', 'per', 'wil']);
});

test('item shop range past the bottom zone is an error', () => {
  const errs = errsOf(s => { Object.values(s.items).find(i => i.shop).shop = [2, bottomZone(s) + 1]; });
  assert.ok(errs.some(e => /shop/.test(e)));
});

test('zoneOf and posOf split floors into zones of ten', () => {
  const table = [[1, 1, 1], [5, 1, 5], [10, 1, 10], [11, 2, 1], [20, 2, 10], [50, 5, 10]];
  for (const [floor, zone, pos] of table) assert.deepEqual([zoneOf(floor), posOf(floor)], [zone, pos], String(floor));
});

test('bottomZone is the deepest zone any path reaches', () => {
  assert.equal(bottomZone(fresh()), 5);
  assert.equal(bottomZone({ paths: [{ zones: [1, 2] }, { zones: [7] }] }), 7);
});

test('loads fixture', () => {
  const s = loadStory(FIXTURE);
  assert.ok(s.classes.sellsword && s.events.length === 35);
  assert.deepEqual(s.paths.map(p => p.id), ['f1-west', 'f1-east', 'f2-way', 'f3-way', 'f4-way', 'f5-way']);
  assert.equal(s.classes.scout.unlockAfterRuns, 1);
});

test('missing dir loads as empty story', () => {
  const s = loadStory(path.join(os.tmpdir(), 'no-such-story-dir'));
  assert.deepEqual([s.classes, s.items, s.enemies, s.events, s.openings, s.endings, s.paths], [{}, {}, {}, [], [], [], []]);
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

test('reports a zone with too few plain events, or with no gate event', () => {
  const a = errsOf(s => { s.events = s.events.filter(e => !e.id.startsWith('f3-')); });
  assert.ok(a.some(e => e.includes('3구역')));
  const b = errsOf(s => { s.events = s.events.filter(e => e.id !== 'gate-2'); });
  assert.ok(b.some(e => e.includes('2구역') && e.includes('문 사건')));
});

test('reports bad zones on paths and events, and an event next.end', () => {
  const a = errsOf(s => { s.events.find(e => e.id === 'f1-rats').zones = 'x'; s.paths[2].zones = [0]; });
  assert.ok(a.some(e => e.includes('f1-rats') && e.includes('zones')));
  assert.ok(a.some(e => e.includes('f2-way') && e.includes('zones')));
  const b = errsOf(s => { s.events.find(e => e.id === 'f1-rats').zones = [1.5]; });
  assert.ok(b.some(e => e.includes('f1-rats') && e.includes('zones')));
});

test('lines.gate must not be empty', () => {
  const errs = errsOf(s => { s.lines.gate = []; });
  assert.ok(errs.some(e => e.includes('gate')));
});

test('reports an event on a missing path or in a zone its path lacks', () => {
  const a = errsOf(s => { s.events.find(e => e.id === 'f1-rats').path = 'no-path'; });
  assert.ok(a.some(e => e.includes('f1-rats') && e.includes('no-path')));
  const b = errsOf(s => { s.events.find(e => e.id === 'f1-rats').zones = [1, 2]; });
  assert.ok(b.some(e => e.includes('f1-rats') && e.includes('2구역') && e.includes('f1-west')));
  const c = errsOf(s => { delete s.events.find(e => e.id === 'f1-rats').path; });
  assert.ok(c.some(e => e.includes('f1-rats')));
});

test('reports a stat reward with an unknown stat', () => {
  const errs = errsOf(s => { firstChoice(s).outcome = { text: 'x', effects: [{ stat: 'luck' }], next: null }; });
  assert.ok(errs.some(e => e.includes('luck')));
});

test('theme, gate and follow-up events must not have a path', () => { // 후속 사건: 사건에 requires가 붙은 것
  const errs = errsOf(s => {
    s.events.find(e => e.theme).path = 'f1-west';
    s.events.find(e => e.id === 'f5-last-stair').path = 'f5-way';
    s.events.find(e => e.id === 'f3-collapsed-hall').path = 'f3-way';
  });
  assert.ok(errs.some(e => e.includes('lantern-gust')));
  assert.ok(errs.some(e => e.includes('f5-last-stair')));
  assert.ok(errs.some(e => e.includes('f3-collapsed-hall')));
});

test('reports a path too short to fill its zone', () => {
  const a = errsOf(s => { s.events = s.events.filter(e => e.id !== 'f1-east-ash'); });
  assert.ok(a.some(e => e.includes('f1-east') && e.includes('1구역') && e.includes('3개')));
  const drop = ids => errsOf(s => { s.events = s.events.filter(e => !ids.includes(e.id)); });
  assert.ok(drop(['f5-old-grave', 'f5-black-pool']).some(e => e.includes('f5-way') && e.includes('5구역'))); // 문 자리는 따로라 일반 사건이 4개 있어야 한다
  assert.deepEqual(drop(['f5-old-grave']), []);
});

test('reports bad paths: duplicate id, missing name or text, brace, bad zones, zone with no path', () => {
  const errs = errsOf(s => {
    s.paths.push({ ...s.paths[0] });
    s.paths[2].name = ' ';
    s.paths[3].text = '{이름}의 길';
    s.paths[4].zones = [9];
  });
  assert.ok(errs.some(e => e.includes('f1-west') && e.includes('중복')));
  assert.ok(errs.some(e => e.includes('f2-way') && e.includes('name')));
  assert.ok(errs.some(e => e.includes('f3-way') && e.includes('{')));
  assert.ok(errs.some(e => e.includes('f4-way') && e.includes('4구역')));
  assert.ok(errs.some(e => e.includes('4구역') && e.includes('길이 없다')));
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

test('an event next.end is an error', () => { // 판은 문에서 끝난다
  for (const end of ['death', 'escape']) {
    const bad = errsOf(s => { firstChoice(s).outcome = { text: 'x', next: { end } }; });
    assert.ok(bad.some(e => e.includes('end') && e.includes(end)), end);
  }
});

test('a JSON parse error names the file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-'));
  try {
    fs.writeFileSync(path.join(dir, 'items.json'), '[ broken');
    assert.throws(() => loadStory(dir), /items.json/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('skills: shape errors are named, and a class skill must exist', () => {
  const skill = (s, patch) => ({ ...s.skills.strike, ...patch });
  const bad = (id, patch) => errsOf(s => { s.skills[id] = { id, name: '시험', cooldown: 3, attack: { hit: 0, mult: 1 }, ...patch }; });
  assert.ok(errsOf(s => { s.skills.strike = skill(s, { cooldown: -1 }); }).includes("skills strike: cooldown은 0 이상의 정수 ('-1')"));
  assert.ok(bad('t', { attack: { hit: 1.5, mult: 1 } }).some(e => e.includes('t: attack.hit은 정수')));
  assert.ok(bad('t', { attack: { hit: 0, mult: 0 } }).some(e => e.includes('t: attack.mult는 0보다 큰 수')));
  assert.ok(bad('t', { onHit: { status: 'frozen', turns: 1, chance: 50 } }).some(e => e.includes("onHit에 없는 상태 'frozen'")));
  assert.ok(bad('t', { onHit: { status: 'stun', turns: 0, chance: 50 } }).some(e => e.includes('onHit.turns는 1 이상')));
  assert.ok(bad('t', { onHit: { status: 'stun', turns: 1, chance: 101 } }).some(e => e.includes('onHit.chance는 1~100')));
  assert.ok(bad('t', { attack: undefined, self: { fly: 1 } }).some(e => e.includes("self에 알 수 없는 키 'fly'")));
  assert.ok(bad('t', { attack: undefined }).some(e => e.includes('t: 효과가 없다')));
  assert.ok(bad('t', { attack: undefined, self: { aim: 1 }, onHit: { status: 'stun', turns: 1, chance: 50 } }).some(e => e.includes('onHit은 attack이 있어야')));
  assert.ok(errsOf(s => { s.classes.sellsword.skill = 'nope'; }).includes("classes sellsword: 없는 기술 'nope'"));
  assert.deepEqual(errsOf(s => { delete s.classes.sellsword.skill; }), []); // 직업 기술은 없어도 된다
});

test('skills: a duplicate id in skills.json is reported', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-skills-'));
  const list = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'skills.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'skills.json'), JSON.stringify([...list, list[0]]));
  assert.ok(loadStory(dir).loadErrors.includes("skills: 중복 id 'strike'"));
  fs.rmSync(dir, { recursive: true });
});

test('item cure, weapon onHit and verb are checked', () => {
  const bad = (id, patch) => errsOf(s => { s.items[id] = { ...s.items[id], ...patch }; });
  const [w] = Object.values(fresh().items).filter(i => i.kind === 'weapon');
  const [c] = Object.values(fresh().items).filter(i => i.kind === 'consumable');
  const hit = { status: 'bleed', turns: 3, chance: 25 };
  assert.deepEqual(bad(w.id, { onHit: hit, verb: '벤다' }), []);
  assert.deepEqual(bad(c.id, { cure: 'poison' }), []);
  assert.ok(bad(c.id, { cure: 'nope' }).length);
  assert.ok(bad(c.id, { onHit: hit }).length);
  assert.ok(bad(w.id, { onHit: { ...hit, status: 'nope' } }).length);
  assert.ok(bad(w.id, { onHit: { ...hit, turns: 0 } }).length);
  assert.ok(bad(w.id, { onHit: { ...hit, chance: 101 } }).length);
  assert.ok(bad(w.id, { onHit: [hit] }).length);
  assert.ok(bad(w.id, { verb: '' }).length);
});

test('waypoints must cover every gate above the bottom zone', () => {
  assert.deepEqual(fresh().waypoints.map(w => w.gate), [10, 20, 30, 40]);
  assert.ok(errsOf(s => { s.waypoints = s.waypoints.filter(w => w.gate !== 30); }).some(e => e.includes('waypoints') && e.includes('30')));
  assert.ok(errsOf(s => { s.waypoints[0].level = 0; }).some(e => e.includes('waypoints')));
  assert.ok(errsOf(s => { s.waypoints[0].gold = -1; }).some(e => e.includes('waypoints')));
});

test('requires.fromTop accepts only true', () => {
  assert.deepEqual(errsOf(s => { firstChoice(s).requires = { fromTop: true }; }), []);
  assert.ok(errsOf(s => { firstChoice(s).requires = { fromTop: false }; }).some(e => e.includes('fromTop')));
});

test('epilogue data errors are caught', () => {
  const pick = s => s.epilogues.find(e => e.id === 'p-top');
  const cases = [
    [s => { pick(s).slot = '아무때'; }, /자리/],
    [s => { pick(s).when = { moon: 1 }; }, /알 수 없는 키/],
    [s => { pick(s).when = { flags: ['never-set'] }; }, /never-set/],
    [s => { pick(s).when = { classId: 'nobody' }; }, /없는 직업/],
    [s => { pick(s).when = { minFloor: 9, maxFloor: 3 }; }, /minFloor/],
    [s => { pick(s).when = { start: 'middle' }; }, /start/],
    [s => { pick(s).text = '{없는 변수}'; }, /변수/],
    [s => { s.epilogues.push({ ...pick(s) }); }, /겹친다/],
    [s => { s.epilogues = s.epilogues.filter(e => e.id !== 'g-base'); }, /giveup에 기본 그날/],
  ];
  for (const [mutate, re] of cases) assert.ok(errsOf(mutate).some(e => re.test(e)), String(re));
  assert.deepEqual(validateStory(fresh()).filter(e => /epilogue/.test(e)), []);
});

const bossOf = s => s.events.find(e => e.boss);

test('a non-boss event cannot end the run', () => {
  assert.ok(errsOf(s => { firstChoice(s).outcome = { text: 'x', next: { end: 'victory' } }; }).some(e => /판을 끝낼 수 없다/.test(e)));
  assert.ok(errsOf(s => { bossOf(s).steps.a.choices[0].outcome.next = { end: 'escape' }; }).some(e => /판을 끝낼 수 없다/.test(e)));
});

test('a boss event cannot end with next null', () => {
  assert.ok(errsOf(s => { bossOf(s).steps.a.choices[0].outcome.next = null; }).some(e => /보스 사건은 next: null/.test(e)));
  assert.ok(errsOf(s => { delete bossOf(s).gate; }).some(e => /gate: true/.test(e)));
});

test('victory lines are required only when the story has a boss event', () => {
  assert.ok(errsOf(s => { s.endings = s.endings.filter(e => !(e.end === 'victory' && e.kept === false)); }).some(e => /victory/.test(e)));
  assert.ok(errsOf(s => { s.epilogues = s.epilogues.filter(e => e.id !== 'v-base'); }).some(e => /victory에 기본 그날/.test(e)));
  assert.deepEqual(errsOf(s => { s.events = s.events.filter(e => !e.boss); s.endings = s.endings.filter(e => e.end !== 'victory'); s.epilogues = s.epilogues.filter(e => e.id !== 'v-base'); }), []);
});

test('requires.themeKept and anyFlags are checked', () => {
  const choice = s => bossOf(s).steps.a.choices[2];
  assert.ok(errsOf(s => { choice(s).requires = { themeKept: false }; }).some(e => e.includes('themeKept')));
  assert.ok(errsOf(s => { bossOf(s).steps.a.choices[1].requires = { anyFlags: ['never-set'] }; }).some(e => e.includes('never-set')));
  assert.ok(errsOf(s => { bossOf(s).steps.a.choices[1].requires = { anyFlags: [] }; }).some(e => e.includes('anyFlags')));
});
