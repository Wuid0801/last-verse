// 적의 특징: story.traits의 효과 어휘를 적(enemy.traits = id 목록)에서 읽는다.
const TRAIT_KEYS = ['id', 'name', 'onHit', 'hardened', 'quick', 'regen', 'heavy'];

const traitsOf = (story, enemy) => (enemy.traits || []).map(id => story.traits[id]).filter(Boolean);
const hasTrait = (story, enemy, key) => traitsOf(story, enemy).some(t => t[key]);
const regenOf = (story, enemy) => traitsOf(story, enemy).reduce((n, t) => n + (t.regen || 0), 0);
const heavyOf = (story, enemy) => (traitsOf(story, enemy).find(t => t.heavy) || {}).heavy || null;

// 큰 일격 상태: left = 예고 전에 더 해야 할 평범한 공격 수, tele = 예고 중. 큰 일격이 없는 적은 null.
const startHeavy = (story, enemy) => { const h = heavyOf(story, enemy); return h ? { left: h.every - 2, tele: false } : null; };

module.exports = { TRAIT_KEYS, traitsOf, hasTrait, regenOf, heavyOf, startHeavy };
