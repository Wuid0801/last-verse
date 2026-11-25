# 배움 선택지의 능력치 보상 Implementation Plan

**Goal:** 사건 보상으로 능력치 +1을 줄 수 있게 하고, 결과마다 얻은 능력치·경험치를 대화에 한 줄로 보여 주며, 배움 선택지 8개를 능력치 보상으로 바꾼다.

**Spec:** `docs/superpowers/specs/2026-11-25-last-verse-stat-rewards-design.md`

**Constraints:** 커밋은 요청 때만(Co-Authored-By 없음), push는 사용자. `npm run test:e2e`는 돌리지 않는다. 저장 형식·레벨업·사건 글은 그대로.

### Task 1: 엔진 — `stat` 보상, 얻은 것 한 줄, 검사
- Modify: `src/engine/story.js`(EFFECT_KEYS에 `stat`, 값은 STATS 중 하나), `src/engine/run.js`(`applyEffects`의 `stat`: `canRaise`면 +1, 의지 1 이상이면 `WIL_HP`만큼 최대·현재 체력; `choose`에서 결과 글 다음 `sys` 한 줄 — 능력치 이름 `+1` 또는 `상한`, 경험치 `경험치 +N`, ` · `로 잇는다)
- Test(먼저, 실패 확인): `tests/engine/flow.test.js`
  - `a stat reward raises the stat and a system line names what was gained` — 픽스처 `f1-dripping-hall` a의 '물러선다' 결과 효과를 `[{stat:'agi'},{stat:'per'},{xp:5}]`로 바꾼 사본에서 고르면 민첩·감지가 1씩 오르고 `민첩 +1 · 감지 +1 · 경험치 +5` 줄이 있다.
  - `a capped stat stays and the line says 상한` — 민첩 6이면 그대로, 줄은 `민첩 상한`.
  - `wil from a reward raises max hp like a level-up` — 의지 0 → 1이면 최대·현재 체력 +2.
  - `no gain line when a result gives no stat or xp` — 효과 없는 결과 뒤에는 그 줄이 없다.
  - `tests/engine/story.test.js`: `reports a stat reward with an unknown stat` — `{stat:'luck'}`가 오류.

### Task 2: 데이터 — 배움 선택지 8개
- Modify: 설계 3의 표대로 8개 결과의 `xp` 효과를 `stat` 효과로 바꾼다(글은 그대로).
- Test(먼저): `tests/engine/story-data.test.js` `learning choices reward stats` — `stat` 효과가 있는 결과가 6~10개, 한 결과에 최대 2개, `f2-lost-weight` b는 민첩과 감지.
- 확인: `npm run validate` 출력 없음, `npm test` 통과, `node scripts/simulate.js 1000`에서 주력 판정 성공률이 목표 ±5%p.
