const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadStory, BAG_SIZE } = require('../../src/engine/story');
const { startRun, beginDescent, viewOf, choose, resumeRun, useItem } = require('../../src/engine/run');
const { buyPrice, sellPrice, stockFor, SHOP_STOCK, MAX_DISCOUNT } = require('../../src/engine/shop');

// 픽스처: 상인 둘(등짐장수 — 무엇이든, 외눈 대장장이 — 무기·방어구), 값이 있는 아이템 다섯(짧은 검 6, 단검 5, 물약 4, 자물쇠 따개 3, 가죽 덧옷 7)
const story = loadStory(path.join(__dirname, '..', 'fixtures', 'story-min'));
const picked = () => beginDescent(story, startRun(story, { seed: 8, unlockedClassIds: ['sellsword'] }), 'sellsword');
const inEvent = (eventId, over = {}) => {
  const ev = story.events.find(e => e.id === eventId);
  return { ...picked(), usedEvents: [eventId], at: { event: eventId, step: ev.start }, ...over };
};
// f1-dripping-hall의 '물러선다'(2번)로 층의 네 번째 사건을 끝내 계단참에 선다
const atLanding = (over = {}) => choose(story, inEvent('f1-dripping-hall', { eventsOnFloor: 3, ...over }), '2');
const idOf = (run, label) => viewOf(story, run).choices.find(c => c.label === label).id;
const roundTrip = r => JSON.parse(JSON.stringify(r));

test('the fourth event of floors 1-4 opens a shop; floor 5 does not', () => {
  const shop = atLanding();
  assert.equal(shop.floor, 1);
  assert.ok(story.merchants.some(m => m.id === shop.at.shop.merchant));
  const merchant = story.merchants.find(m => m.id === shop.at.shop.merchant);
  assert.equal(shop.at.shop.stock.length, Math.min(SHOP_STOCK, stockFor(story, merchant, 2).length));
  assert.equal(new Set(shop.at.shop.stock).size, shop.at.shop.stock.length);
  assert.deepEqual(shop.transcript.slice(-2).map(l => l.who), ['sys', 'gm']);
  assert.equal(shop.transcript.at(-2).text, '— 계단참 —');
  const v = viewOf(story, shop);
  assert.deepEqual([v.header.place, v.gold], ['계단참', 0]);
  assert.deepEqual(v.choices.slice(-2).map(c => c.label), ['떠난다', '가방 보기']);
  const f5 = choose(story, inEvent('f5-hollow-voice', { floor: 5, eventsOnFloor: 3 }), '2');
  assert.equal(f5.ended.end, 'escape');
});

test('prices use the perception discount up to 30 percent and sell for half', () => {
  const run = per => ({ stats: { str: 0, agi: 0, per, wil: 0 } });
  assert.deepEqual([0, 1, 3, 6, 9].map(p => buyPrice(story, run(p), 'leather-vest')), [7, 7, 6, 5, 5]); // ceil(7 × (1 - 할인))
  assert.equal(MAX_DISCOUNT, 0.3);
  assert.deepEqual([sellPrice(story, 'leather-vest'), sellPrice(story, 'lockpick')], [3, 1]);
});

test('buying moves gold and the item, and removes it from the stock', () => {
  const shop = atLanding({ gold: 20, bag: ['short-sword'] });
  const target = shop.at.shop.stock[0];
  const name = story.items[target].name;
  const out = choose(story, shop, idOf(shop, name));
  const price = buyPrice(story, shop, target);
  assert.deepEqual([out.gold, out.bag, out.at.shop.stock.includes(target)], [20 - price, ['short-sword', target], false]);
  assert.equal(out.transcript.at(-1).text.endsWith(`샀다. 금화 -${price}`), true);
  assert.equal(out.floor, 1); // 사고파는 동안 턴도 층도 그대로
});

test('full bag locks buying until something is sold', () => {
  const bag = Array.from({ length: BAG_SIZE }, () => 'potion');
  const shop = atLanding({ gold: 50, bag });
  const v = viewOf(story, shop);
  assert.ok(v.locked.length > 0 && v.locked.every(l => l.note.endsWith(' · 가방이 가득하다')));
  for (const [l, id] of v.locked.map((l, i) => [l, shop.at.shop.stock[i]])) assert.ok(l.note.startsWith(`${buyPrice(story, shop, id)}닢 · `), l.note); // 값과 효과는 그대로 보인다
  const selling = choose(story, shop, idOf(shop, '판다'));
  assert.equal(viewOf(story, selling).choices[0].label, '판다: 물약');
  assert.equal(viewOf(story, selling).choices[0].note, `${sellPrice(story, 'potion')}닢`);
  const sold = choose(story, selling, '1');
  assert.deepEqual([sold.bag.length, sold.gold, sold.at.shop.selling], [BAG_SIZE - 1, 50 + sellPrice(story, 'potion'), false]);
  assert.ok(viewOf(story, sold).locked.every(l => !l.note.endsWith('가방이 가득하다')));
});

test('not enough gold is shown as locked with price, effect and the reason', () => {
  const shop = atLanding({ gold: 0 });
  const v = viewOf(story, shop);
  assert.equal(v.locked.length, shop.at.shop.stock.length);
  for (const l of v.locked) assert.match(l.note, /^\d+닢 · .+ · 금화가 모자라다$/);
  assert.equal(v.lockedAt, 0); // 살 수 있는 진열품이 없으니 잠긴 진열품이 맨 위에 온다
  assert.deepEqual(v.choices.map(c => c.label).filter(l => l !== '판다'), ['떠난다', '가방 보기']);
});

test('leaving the shop goes down a floor onto its path', () => { // 픽스처 2층은 길이 하나라 갈림길 없이 들어간다
  const shop = atLanding();
  const out = choose(story, shop, idOf(shop, '떠난다'));
  assert.deepEqual([out.floor, out.eventsOnFloor, out.path, !!out.at.event], [2, 0, 'f2-way', true]);
});

test('the next landing prefers a merchant not met yet', () => {
  const first = atLanding();
  const second = atLanding({ merchantsMet: [...first.merchantsMet] });
  assert.notEqual(second.at.shop.merchant, first.at.shop.merchant);
});

test('shop stock survives a save round trip', () => {
  const shop = atLanding({ gold: 9 });
  assert.deepEqual(resumeRun(story, roundTrip(shop)), shop);
  assert.equal(resumeRun(story, { ...roundTrip(shop), at: { shop: { ...shop.at.shop, merchant: 'gone' } } }), null);
  assert.equal(resumeRun(story, { ...roundTrip(shop), at: { shop: { ...shop.at.shop, stock: ['gone'] } } }), null);
});

test('the bag popup can use a potion in the shop', () => {
  const shop = atLanding({ hp: 10, bag: ['short-sword', 'potion'] });
  assert.equal(useItem(story, shop, 1).hp, 16);
});

test('the theme item is never offered for sale', () => {
  const shop = atLanding();
  const selling = choose(story, shop, idOf(shop, '판다'));
  assert.ok(viewOf(story, selling).choices.every(c => !c.label.includes('등불')));
});
