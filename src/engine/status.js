// 상태 이상: 전투 상태의 foeStatus / meStatus = { [id]: 남은 턴 }.
const STATUSES = {
  poison: { name: '독', turns: 3 }, bleed: { name: '출혈', turns: 3 }, weak: { name: '약화', turns: 2 },
  slow: { name: '둔화', turns: 2 }, stun: { name: '기절', turns: 1 },
};
const BLEED = 2;

// 같은 상태가 이미 있으면 쌓지 않고 지속만 새로 채운다.
const applyStatus = (statuses, id, turns = STATUSES[id].turns) => ({ ...statuses, [id]: turns });

// 의지 1마다 5%p 낮추되 최소 10%.
const resistChance = (base, wil) => Math.max(10, base - 5 * wil);

// 약화: 주는 피해 절반(올림). 단계 배율 뒤, 방어력 앞에서 쓴다.
const weakened = (statuses, damage) => (statuses.weak ? Math.ceil(damage / 2) : damage);

// 한 쪽의 라운드 끝: 독(방어 무시)·출혈(이번 라운드에 공격한 쪽만) 피해를 모으고 지속을 1 줄인다.
// 기절은 차례를 건너뛸 때 따로 소비하므로 여기서 줄이지 않는다.
function tick(statuses, floor, attacked) {
  const parts = [];
  let damage = 0;
  if (statuses.poison) { const d = Math.min(3, Math.ceil(floor / 2)); damage += d; parts.push(`독 −${d}`); }
  if (statuses.bleed && attacked) { damage += BLEED; parts.push(`출혈 −${BLEED}`); }
  const left = {};
  for (const [id, n] of Object.entries(statuses)) if (id === 'stun' || n > 1) left[id] = id === 'stun' ? n : n - 1;
  return { statuses: left, damage, parts };
}

// acted = { me, foe }: 이번 라운드에 실제로 공격했는가. meDamage는 호출한 쪽이 내 체력에서 뺀다.
function endOfRound(combat, floor, acted, regen = 0) {
  const me = tick(combat.meStatus, floor, acted.me);
  const foe = tick(combat.foeStatus, floor, acted.foe);
  const hp = combat.hp - foe.damage;
  const healed = regen && hp > 0 ? Math.max(0, Math.min(regen, combat.enemy.hp - hp)) : 0; // 쓰러지면 재생도 없다
  const parts = [...me.parts, ...foe.parts.map(p => `적 ${p}`), ...(healed ? [`적 재생 +${healed}`] : [])];
  return {
    combat: { ...combat, hp: hp + healed, meStatus: me.statuses, foeStatus: foe.statuses },
    meDamage: me.damage,
    lines: parts.length ? [parts.join(' · ')] : [],
  };
}

module.exports = { STATUSES, applyStatus, resistChance, weakened, endOfRound };
