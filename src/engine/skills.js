const { STATUSES } = require('./status');

const STRIKE = 'strike'; // 모두가 쓰는 강타는 skills.json의 이 id
const SELF_KEYS = ['heal', 'cleanse', 'guard', 'counterFull', 'aim'];

// 이 판이 쓸 수 있는 기술: 강타, 그리고 직업 기술 하나. 선택지 순서와 같다.
const skillsOf = (story, run) => [story.skills[STRIKE], story.skills[story.classes[run.classId].skill]].filter(Boolean);

// 쿨타임은 직업 기술 하나만 센다(강타는 쿨타임 0). 지금 못 쓰면 남은 턴, 쓸 수 있으면 0.
const turnsLeft = (skill, combat) => (skill.cooldown > 0 ? combat.cooldown : 0);

// 내 디버프 하나를 푼다: 독→출혈→약화→둔화→기절 순. 풀린 상태 id(없으면 null)와 남은 상태를 돌려준다.
function cleanse(statuses) {
  const id = Object.keys(STATUSES).find(k => k in statuses) ?? null;
  const { [id]: _, ...rest } = statuses;
  return { id, statuses: id ? rest : statuses };
}

// 판정 없는 기술의 선택지 설명
const selfNote = s => [s.cleanse && '디버프 하나 해제', s.heal && `체력 +${s.heal}`, s.aim && `다음 공격 치명 +${s.aim}`,
  s.guard && `회피 +${s.guard}`, s.counterFull && '피하면 반격'].filter(Boolean).join(' · ');

module.exports = { STRIKE, SELF_KEYS, skillsOf, turnsLeft, cleanse, selfNote };
