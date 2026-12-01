// 판 안의 성장: 경험치, 레벨, 능력치 상한, 의지 보너스. 매 판 레벨 1에서 시작한다.
const STAT_CAP = 20;
const STAT_FLOOR = 0;
const LEVEL_HP = 3; // 레벨업마다 최대·현재 체력
const WIL_HP = 2;   // 의지 보정 1당 최대 체력(0 이하는 없음)

// XP_TO_NEXT[L] = 레벨 L에서 L+1로 가는 데 필요한 경험치. 대략 층마다 한 번 오른다(scripts/simulate.js로 맞춤: 5층 도착 때 평균 레벨 4.5).
const XP_TO_NEXT = [0, 25, 35, 46, 58, 71, 86, 100, 118, 136, 155];
const CHECK_XP_PER_ZONE = 2; // 판정 성공 한 번의 경험치 = 이 값 × 구역

const need = level => XP_TO_NEXT[Math.min(level, XP_TO_NEXT.length - 1)];

// 경험치를 더하고, 넘칠 때마다 오를 레벨(pendingLevels)을 하나씩 쌓는다. xp는 다음 레벨 기준으로 남은 만큼.
function gainXp(run, amount) {
  let { xp, pendingLevels } = run;
  xp += amount;
  while (xp >= need(run.level + pendingLevels)) {
    xp -= need(run.level + pendingLevels);
    pendingLevels += 1;
  }
  return { ...run, xp, pendingLevels };
}

const canRaise = (run, stat) => (run.stats[stat] || 0) < STAT_CAP;
const wilBonus = wil => WIL_HP * Math.max(0, wil);

// 레벨 하나를 올린다. stat이 null이면 체력만 오른다(모든 능력치가 상한일 때).
function levelUp(run, stat) {
  const r = { ...run, level: run.level + 1, pendingLevels: run.pendingLevels - 1, maxHp: run.maxHp + LEVEL_HP, hp: run.hp + LEVEL_HP };
  if (!stat) return r;
  const value = (run.stats[stat] || 0) + 1;
  r.stats = { ...run.stats, [stat]: value };
  if (stat === 'wil' && value >= 1) { r.maxHp += WIL_HP; r.hp += WIL_HP; }
  return r;
}

module.exports = { STAT_CAP, STAT_FLOOR, LEVEL_HP, WIL_HP, XP_TO_NEXT, CHECK_XP_PER_ZONE, gainXp, canRaise, levelUp, wilBonus, need };
