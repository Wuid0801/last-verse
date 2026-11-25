const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory, validateStory } = require('../../src/engine/story');
const { createRng } = require('../../src/engine/rng');
const { startRun, beginDescent, startEvent, choose, varsOf, resumeRun } = require('../../src/engine/run');

// 픽스처 f3-old-grave: 변주 wet(굴쥐 떼, 물약, 금화 2)과 bones(굴쥐 떼, 단검, 금화 5, weight 2).
// '흙을 판다'(1번)는 금화 $gold, 아이템 $item을 주고 $foe와 싸운다. 시작 글은 "{변주}. 비석에 …"
const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
const picked = () => ({ ...beginDescent(story, startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword'), floor: 3 });
const grave = (seed) => startEvent(story, { ...picked(), bag: ['short-sword'] }, createRng(seed), 'f3-old-grave');
const variantOfRun = r => story.events.find(e => e.id === 'f3-old-grave').variants.find(v => v.id === r.variant.id);

test('an event with variants picks one at start and keeps it', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const r = grave(seed);
    assert.equal(r.variant.event, 'f3-old-grave');
    seen.add(r.variant.id);
    assert.equal(r.transcript.at(-1).text, `${variantOfRun(r).phrase}. 비석에 새긴 글자는 모두 닳아 있다.`);
  }
  assert.deepEqual([...seen].sort(), ['bones', 'wet']);
  assert.deepEqual(grave(7).variant, grave(7).variant); // 같은 시드면 같은 변주
});

test('$foe, $item and $gold resolve to the chosen variant', () => {
  const r = { ...grave(3), gold: 1 };
  const v = variantOfRun(r);
  const out = choose(story, r, '1');
  assert.deepEqual([out.gold, out.bag, out.at.combat.enemy.id], [1 + v.gold, ['short-sword', v.item], v.foe]);
});

test('{변주} fills with the phrase and is empty outside variant events', () => {
  const r = grave(3);
  assert.equal(varsOf(story, r)['변주'], variantOfRun(r).phrase);
  assert.equal(varsOf(story, picked())['변주'], ''); // 갈림길
  assert.equal(varsOf(story, { ...r, at: { event: 'f1-rats', step: 'a' } })['변주'], ''); // 다른 사건
});

test('events without variants keep variant null and draw no extra random number', () => {
  const rng = createRng(5);
  const before = createRng(5).state();
  const r = startEvent(story, picked(), rng, 'f1-rats');
  assert.equal(r.variant, null);
  assert.equal(rng.state(), before);
});

test('a save pointing at a removed variant starts a new run', () => {
  const r = JSON.parse(JSON.stringify(grave(3)));
  assert.deepEqual(resumeRun(story, r), r);
  assert.equal(resumeRun(story, { ...r, variant: { event: 'f3-old-grave', id: 'gone' } }), null);
  assert.equal(resumeRun(story, { ...r, variant: { event: 'gone', id: 'wet' } }), null);
});

test('the validator checks every variant and every use', () => {
  const errsOf = edit => { const s = structuredClone(story); edit(s); return validateStory(s); };
  const ev = s => s.events.find(e => e.id === 'f3-old-grave');
  assert.ok(errsOf(s => { delete ev(s).variants[1].phrase; }).some(e => e.includes('bones') && e.includes('phrase')));
  assert.ok(errsOf(s => { ev(s).variants[0].foe = 'nobody'; }).some(e => e.includes('nobody')));
  assert.ok(errsOf(s => { ev(s).variants[0].item = 'lantern'; }).some(e => e.includes('lantern'))); // 주제 물건은 안 된다
  assert.ok(errsOf(s => { ev(s).variants[1].id = 'wet'; }).some(e => e.includes('겹친다')));
  assert.ok(errsOf(s => { delete ev(s).variants; }).some(e => e.includes('f3-old-grave') && e.includes('변주가 없는데')));
  assert.ok(errsOf(s => { ev(s).steps.a.choices[0].outcome.next.combat = '$boss'; }).some(e => e.includes('$boss')));
  assert.deepEqual(validateStory(story), []);
});
