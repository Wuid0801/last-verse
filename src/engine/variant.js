// 사건 변주: 같은 사건이라도 판마다 적·보상 아이템·금화·글 한 구절이 묶음으로 바뀐다.
// 사건 데이터의 '$foe'·'$item'·'$gold'와 글의 {변주}가 지금 변주의 foe·item·gold·phrase로 풀린다.
const SLOTS = { $foe: 'foe', $item: 'item', $gold: 'gold' };

function pickVariant(event, rng) {
  const list = event.variants || [];
  if (!list.length) return null;
  let r = rng.next() * list.reduce((n, v) => n + (v.weight || 1), 0);
  return (list.find(v => (r -= v.weight || 1) < 0) || list[list.length - 1]).id;
}

// 지금 머무는 사건(사건·전투·버릴 것 고르기)의 변주. 갈림길·레벨업·상점이나 다른 사건에서는 null.
function variantOf(story, run) {
  const v = run.variant;
  const at = run.at || {};
  const here = at.event || (at.combat && at.combat.event) || (at.drop && at.drop.event);
  if (!v || v.event !== here) return null;
  const ev = story.events.find(e => e.id === v.event);
  return (ev && (ev.variants || []).find(x => x.id === v.id)) || null;
}

function resolve(story, run, value) {
  if (typeof value !== 'string' || !SLOTS[value]) return value;
  const v = variantOf(story, run);
  return v ? v[SLOTS[value]] : value;
}

// effect 하나({ addItem: '$item' } 같은)의 값을 푼다.
const resolveEffect = (story, run, effect) => Object.fromEntries(Object.entries(effect).map(([k, x]) => [k, resolve(story, run, x)]));

module.exports = { SLOTS, pickVariant, variantOf, resolve, resolveEffect };
