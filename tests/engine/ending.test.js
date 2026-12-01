const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory } = require('../../src/engine/story');
const { startRun, beginDescent, viewOf } = require('../../src/engine/run');
const { pickEnding, endRun } = require('../../src/engine/ending');

const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
const run = () => beginDescent(story, startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword');

test('ending matches theme, end and kept', () => {
  const r = { ...run(), floor: 3 };
  assert.equal(pickEnding(story, r, 'death'), '등불은 지하 3층에서 꺼졌고, 내려간 발소리만 남았다.');
  assert.match(pickEnding(story, { ...r, themeItemKept: false }, 'death'), /^빈손은 어둠 속에서/);
});

test('ending without weapon', () => {
  const text = pickEnding(story, { ...run(), bag: [], themeItemKept: false, gold: 4 }, 'escape');
  assert.ok(!text.includes('{'));
  assert.match(text, /금화 4닢/);
  const s2 = { ...story, endings: [{ theme: 'lantern', end: 'giveup', kept: true, text: '{무기:을/를} 놓았다.' }] };
  assert.equal(pickEnding(s2, { ...run(), bag: [] }, 'giveup'), '맨손을 놓았다.');
});

test('losing theme item switches ending to kept:false', () => {
  const r = { ...run(), themeItemKept: false };
  assert.ok(endRun(story, r, 'giveup').ended.last.includes('두고 돌아섰다'));
});

test('ended run shows only new-run choice', () => {
  const r = endRun(story, run(), 'death');
  assert.deepEqual(r.at, { done: true });
  assert.equal(r.ended.first, r.transcript[0].text);
  assert.equal(r.transcript.at(-1).text, r.ended.last);
  assert.deepEqual(viewOf(story, r).choices, [{ id: '1', label: '새 판', chance: null }]);
});

test('endRun stores the epilogue under the ended card', () => {
  const r = endRun(story, run(), 'escape');
  assert.ok(r.ended.epilogue.length >= 1);
  assert.ok(!r.transcript.some(l => r.ended.epilogue.includes(l.text)));
});
