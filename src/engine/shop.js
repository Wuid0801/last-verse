// 쉼터(구역의 5번째 층)와 문 너머(문을 내려가기로 한 뒤)의 상점: 상인을 만난다. 사고파는 동안 턴은 지나지 않는다.
const { withJosa } = require('./korean');
const { BAG_SIZE, REST_POS, zoneOf, posOf, bottomZone } = require('./story');

// run.js가 이 파일을 쓰고 이 파일도 run.js를 쓰므로, 함수 안에서 늦게 불러 빈 export를 피한다.
const runModule = () => require('./run');

const SHOP_STOCK = 4;
const SHOP_STOCK_MIN = 3;
const PER_DISCOUNT = 0.05; // 감지 1당
const MAX_DISCOUNT = 0.3;
const SHOP_KINDS = ['weapon', 'armor', 'consumable', 'key'];

const discount = run => Math.min(MAX_DISCOUNT, PER_DISCOUNT * Math.max(0, run.stats.per || 0));
const buyPrice = (story, run, itemId) => Math.ceil(story.items[itemId].price * (1 - discount(run)));
const sellPrice = (story, itemId) => Math.floor(story.items[itemId].price / 2);

// 상점이 진열하는 구역: 다음 구역의 물건(맨 밑이면 맨 밑 구역의 것)
const shopZone = (story, floor) => Math.min(zoneOf(floor) + 1, bottomZone(story));

// 상인이 '들어갈 구역'에 진열할 수 있는 물건
const stockFor = (story, merchant, zone) => Object.values(story.items).filter(i => merchant.kinds.includes(i.kind)
  && Array.isArray(i.shop) && i.shop[0] <= zone && zone <= i.shop[1]);

const pick = (rng, list) => list[Math.floor(rng.next() * list.length)];

// 상인을 고르고(이번 판에 아직 안 만난 상인이 먼저) 진열을 정해 판에 저장한다. 다시 열어도 바뀌지 않는다.
function openShop(story, run, rng) {
  const { say } = runModule();
  const met = run.merchantsMet || [];
  const fresh = story.merchants.filter(m => !met.includes(m.id));
  const merchant = pick(rng, fresh.length ? fresh : story.merchants);
  const pool = stockFor(story, merchant, shopZone(story, run.floor));
  const stock = [];
  while (stock.length < Math.min(SHOP_STOCK, pool.length)) stock.push(pick(rng, pool.filter(i => !stock.includes(i.id))).id);
  const r = { ...run, merchantsMet: [...met, merchant.id], at: { shop: { merchant: merchant.id, stock, selling: false } } };
  return say(story, say(story, r, 'sys', posOf(run.floor) === REST_POS ? '— 쉼터 —' : '— 문 너머 —'), 'gm', merchant.text);
}

// 상점 화면의 선택지. 각 선택지의 action은 shopChoose가 쓰고 viewOf가 떼어 낸다.
function shopView(story, run) {
  const { itemNote } = runModule();
  const { stock, selling } = run.at.shop;
  if (selling) {
    const sells = run.bag.map((id, n) => ({ label: `판다: ${story.items[id].name}`, note: `${sellPrice(story, id)}닢`, action: { sell: n } }));
    return { choices: [...sells, { label: '돌아간다', action: 'back' }], locked: [] };
  }
  const full = run.bag.length >= BAG_SIZE;
  const offers = stock.map(id => ({ id, item: story.items[id], price: buyPrice(story, run, id) }));
  const can = o => !full && run.gold >= o.price;
  const note = o => [`${o.price}닢`, itemNote(o.item)].filter(Boolean).join(' · ');
  const buyable = offers.filter(can);
  return {
    choices: [
      ...buyable.map(o => ({ label: o.item.name, note: note(o), action: { buy: o.id } })),
      ...(run.bag.length ? [{ label: '판다', action: 'sell' }] : []),
      { label: '떠난다', action: 'leave' },
    ],
    // 못 사는 물건도 값과 효과는 보여 준다(무엇을 팔아 무엇을 살지 고를 수 있게)
    locked: offers.filter(o => !can(o)).map(o => ({ label: o.item.name, note: `${note(o)} · ${full ? '가방이 가득하다' : '금화가 모자라다'}` })),
    lockedAt: buyable.length, // 잠긴 진열품은 살 수 있는 진열품 바로 뒤에 둔다
  };
}

function shopChoose(story, run, n, rng) {
  const { say, descend } = runModule();
  const choice = shopView(story, run).choices[n];
  const shop = run.at.shop;
  let r = say(story, run, 'me', choice.label);
  const { action } = choice;
  if (action === 'leave') return descend(story, r, rng);
  if (action === 'sell' || action === 'back') return { ...r, at: { shop: { ...shop, selling: action === 'sell' } } };
  if (action.buy) {
    const item = story.items[action.buy];
    const price = buyPrice(story, run, action.buy);
    r = { ...r, gold: r.gold - price, bag: [...r.bag, action.buy], at: { shop: { ...shop, stock: shop.stock.filter(id => id !== action.buy) } } };
    return say(story, r, 'sys', `${withJosa(item.name, '을/를')} 샀다. 금화 -${price}`);
  }
  const id = run.bag[action.sell]; // 팔고 나면 사는 화면으로 돌아간다(판 돈으로 바로 살 수 있게)
  const price = sellPrice(story, id);
  r = { ...r, gold: r.gold + price, bag: r.bag.filter((_, j) => j !== action.sell), at: { shop: { ...shop, selling: false } } };
  return say(story, r, 'sys', `${withJosa(story.items[id].name, '을/를')} 팔았다. 금화 +${price}`);
}

module.exports = {
  SHOP_STOCK, SHOP_STOCK_MIN, PER_DISCOUNT, MAX_DISCOUNT, SHOP_KINDS,
  buyPrice, sellPrice, stockFor, shopZone, openShop, shopView, shopChoose,
};
