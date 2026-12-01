const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { startRun, beginDescent, resumeRun } = require('../../src/engine/run');
const { pickEpilogue, matches, specificity } = require('../../src/engine/epilogue');
const { endRun } = require('../../src/engine/ending');
const { finalizeRecord } = require('../../src/engine/records');

const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
const run = (over = {}) => ({ ...beginDescent(story, startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword'), ...over });
const only = (...ids) => ({ ...story, epilogues: story.epilogues.filter(e => ids.includes(e.id)) });

test('every end type gets at least the 그날 line', () => {
  for (const end of ['death', 'escape', 'giveup']) {
    assert.ok(pickEpilogue(story, run({ floor: 1 }), end)[0].startsWith('그날'), end);
  }
});

test('the most specific matching line wins', () => {
  assert.equal(pickEpilogue(story, run({ floor: 2 }), 'death')[0], '그날 불은 꺼졌다.');
  assert.equal(pickEpilogue(story, run({ floor: 4 }), 'death')[0], '중간 어귀에서 쓰러졌다.'); // 조건 3개
  assert.equal(pickEpilogue(story, run({ floor: 8 }), 'death')[0], '지하 8층에서 쓰러졌다.'); // 조건 2개가 1개를 이기고 템플릿이 채워진다
  assert.equal(specificity({ flags: ['a', 'b'], end: ['death'] }), 5); // 표지 2점씩, 나머지 1점
});

test("ties are broken by the run's rng without changing it", () => {
  const s = only('p-a', 'p-b');
  const seen = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const r = run({ rng: seed });
    const a = pickEpilogue(s, r, 'death');
    assert.deepEqual(pickEpilogue(s, r, 'death'), a);
    assert.equal(r.rng, seed);
    seen.add(a[0]);
  }
  assert.equal(seen.size, 2);
});

test('topStat counts ties', () => {
  const at = stats => pickEpilogue(story, run({ stats }), 'death').at(-1);
  assert.equal(at({ str: 3, agi: 1, per: 0, wil: 0 }), '힘센 손자국이 남았다.');
  assert.equal(at({ str: 2, agi: 3, per: 0, wil: 0 }), '가벼운 발자국이 남았다.');
  const tied = run({ stats: { str: 3, agi: 3, per: 0, wil: 0 } });
  assert.ok(matches(tied, 'death', { topStat: 'str' }));
  assert.ok(matches(tied, 'death', { topStat: 'agi' }));
  assert.ok(!matches(tied, 'death', { topStat: 'per' }));
});

test('start top and deep lines', () => {
  assert.equal(pickEpilogue(story, run({ start: 1 }), 'death')[1], '맨 위에서 내려온 이로 기억됐다.');
  assert.equal(pickEpilogue(story, run({ start: 21 }), 'death')[1], '표석에서 내려온 이로 기억됐다.');
});

test('minFloor and maxFloor bound by the real floor', () => {
  const when = { minFloor: 4, maxFloor: 6 };
  assert.deepEqual([3, 4, 6, 7].map(floor => matches(run({ floor }), 'death', when)), [false, true, true, false]);
});

test('flags and notFlags', () => {
  const stats = { str: 0, agi: 0, per: 0, wil: 3 };
  assert.equal(pickEpilogue(story, run({ stats, flags: ['prayed'] }), 'death').at(-1), '기도 자국이 남았다.');
  assert.equal(pickEpilogue(story, run({ stats, flags: [] }), 'death').at(-1), '기도 없는 바닥이 남았다.');
});

test('themeKept', () => {
  const stats = { str: 0, agi: 0, per: 3, wil: 0 };
  assert.equal(pickEpilogue(story, run({ stats, themeItemKept: true }), 'death').at(-1), '물건이 곁에 남았다.');
  assert.equal(pickEpilogue(story, run({ stats, themeItemKept: false }), 'death').length, 2); // 남은 것 자리가 빈다
});

test('the epilogue is chosen once and stored', () => {
  const r = endRun(story, run({ floor: 8 }), 'death');
  assert.ok(r.ended.epilogue.length >= 1);
  assert.deepEqual(r.ended.epilogue, pickEpilogue(story, run({ floor: 8 }), 'death'));
  assert.equal(r.transcript.at(-1).text, r.ended.last); // 대화에는 마지막 문장만 있다
  assert.deepEqual(resumeRun(story, JSON.parse(JSON.stringify(r))).ended.epilogue, r.ended.epilogue);
});

test('a record keeps the epilogue', () => {
  const r = endRun(story, run({ floor: 8 }), 'death');
  const rec = finalizeRecord([], r, new Date('2026-12-01T00:00:00Z')).records[0];
  assert.deepEqual(rec.epilogue, r.ended.epilogue);
  const old = { ...r, ended: { end: 'death', first: 'a', last: 'b' } };
  assert.deepEqual(finalizeRecord([], old, new Date()).records[0].epilogue, []);
});

test('a deed line beats a class line in the same slot', () => {
  const s = { ...story, epilogues: [
    { id: 'deed', slot: '사람들', when: { flags: ['prayed'] }, text: '행적 줄.' },
    { id: 'cls', slot: '사람들', when: { classId: 'sellsword' }, text: '직업 줄.' },
  ] };
  for (let seed = 1; seed <= 30; seed++) assert.equal(pickEpilogue(s, run({ rng: seed, flags: ['prayed'] }), 'death')[0], '행적 줄.');
});
