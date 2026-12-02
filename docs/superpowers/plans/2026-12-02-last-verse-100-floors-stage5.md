# 마지막 문장 — 100층 5단계(10구역과 마지막 보스) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 91~100층을 연다. 10구역 길 3개, 100층 보스 "끝맺는 자"(세 단계), 엔딩 4갈래, 새 끝난 방식 승리, 승리 마지막 문장과 후일담을 넣는다. 7구역 적이 6구역보다 약한 문제도 고친다.

**Architecture:**
- 엔진 변경은 셋이다.
  - 승리로 끝내기: 보스 사건 안에서만 `end: victory`를 받는다.
  - 보스 단계: 적의 `phases`, 숨 고르는 전환, `at.combat.phase`와 `rest`.
  - 새 사건 조건 두 개: `anyFlags`, `themeKept`.
- 나머지는 데이터와 시뮬레이션이다.

**Tech Stack:** Node(CommonJS) 엔진, JSON 데이터, `node --test`, `scripts/simulate.js`.

**Spec:** `docs/superpowers/specs/2026-12-02-last-verse-100-floors-stage5-design.md`. 4장과 5장 위에 8장("만드는 사람 검토에서 정한 것")이 앞선다.

## Global Constraints
- **검증은 마지막에 한 번:** 테스트와 검증은 마지막 작업(Task 9)에서 한 번만 돌린다(사용자 규칙). 앞의 작업은 테스트를 쓰되 돌리지 않는다. JS는 `node --check`, JSON은 `node -e "require(…)"`로만 확인한다. e2e는 돌리지 않는다.
- **커밋:** 사용자 요청 때만 하고, Co-Authored-By 줄은 넣지 않는다. push는 사용자가 한다.
- **동시 작업:** 각자 자기 파일만 만들거나 고친다. 보조 스크립트 이름은 `gen-s5-task-N.js`로 하고, 남의 스크립트는 실행하지 않는다.
- **저장:** 저장 버전은 5다. `at.combat.phase`와 `at.combat.rest`가 없는 저장은 0과 false로 읽는다.
- **보스 사건:**
  - `gate: true`와 `boss: true`를 단다. `zones`는 [10]이고 `path`는 없다.
  - 끝은 승리(`next: { end: "victory" }`)이거나 싸움에서 지는 것뿐이다. `next: null`은 검사 오류다.
  - `end`는 `boss: true` 사건에서만 받는다.
  - 마지막 구역이 10이면 보스 사건이 정확히 하나 있어야 한다.
- **보스 단계 규칙(설계 8장 1):**
  - 문턱은 `체력 < below × 최대 체력`이다.
  - 내 행동 직후(보스 차례 앞)에 검사한다. 넘었으면 그 라운드 보스는 공격하지 않고 줄 하나를 말한다.
  - 보스 차례 중의 반격이나 라운드 끝 피해로 넘었으면, 특징과 줄은 바로 바꾸고 다음 라운드 보스 차례를 쉰다(`rest`).
  - 쉬는 차례에는 기절을 쓰지 않는다.
  - 단계가 바뀌면 큰 일격 상태를 새 특징으로 다시 시작한다.
  - 문턱을 둘 넘으면 마지막 단계로 가고 줄 하나만 말한다.
- **엔딩 갈래(설계 4.3):**

| 갈래 | 선택지 글 | 조건 | 표지 |
|---|---|---|---|
| 끝 | `끝낸다` | 없음 | `boss-ended` |
| 왕좌 | `왕좌에 앉는다` | 없음 | `boss-throned` |
| 봉인 | `봉인한다` | `fromTop` + `anyFlags`(자비 행적 목록) | `boss-sealed` |
| 물건 | `지켜 온 것을 내민다` | `fromTop` + `themeKept` | `boss-rewritten` |

- `주제 물건`은 잃지 않는다.
- **끝난 방식:** `victory`가 늘고 화면 이름은 `승리`다. 마지막 문장은 승리 × 주제 12 × 지킴/잃음 = 24줄이다.
- **10구역:**
  - 길: `unrotting-garden`(썩지 않는 정원), `backward-hours`(거꾸로 가는 시간), `throne-hall`(왕좌의 회랑).
  - 사건 id는 `f10-garden-`, `f10-hours-`, `f10-hall-`이고, 표지 접두는 `garden-`, `hours-`, `hall-`이다.
  - 판정은 18~20이다. 1~5구역 길 모양 기준을 지키고, 길마다 단서 사건을 하나 이상 둔다.
- **글:** 한국어로, 짧고 담백하게, 어둡고 신화적으로 쓴다. 남의 작품을 가져오지 않는다. 결과 글과 효과가 맞아야 하고, 데이터의 이름(아이템·적)을 그대로 쓴다. 템플릿 변수는 `TEMPLATE_VARS`만 쓴다.

## Review Focus
1. **보스를 건너뛰지 못함:** 100층에서 `올라간다`가 나오지 않는다. 보스 사건의 어떤 끝도 문 선택으로 가지 않는다. → Task 1 `a boss event cannot end with next null`, Task 9 `floor 100 has no gate choice`
2. **보스 싸움 중 저장과 다시 켬:** 단계, 쉬는 차례, 큰 일격 상태가 그대로 이어진다. → Task 2 `boss phase and rest survive a save round trip`
3. **한 번에 문턱 둘:** 마지막 단계로 가고 줄은 하나다. → Task 2 `crossing two thresholds at once jumps to the last phase with one line`
4. **표석 시작 판의 엔딩:** 봉인과 물건 갈래가 보이지 않는다(잠긴 표시도 없음). → Task 1 `anyFlags and themeKept choices are hidden when unmet`, Task 9 데이터 테스트
5. **승리 판의 기록과 끝 화면:** 승리 마지막 문장, 후일담(그날의 보스 결과 줄, 남은 것의 승리 줄), 기록 화면의 `승리`가 나온다. → Task 1 `victory ends the run with a victory ending and record`

---

### Task 1: 엔진 — 승리, 보스 사건 검사, 새 조건 키
**Files:** `src/engine/story.js`, `src/engine/run.js`(meets, lockNote, advance), `src/engine/ending.js`, `src/engine/epilogue.js`, `src/engine/records.js`(필요하면), `renderer/app.js`(END_NAMES), 픽스처 `tests/fixtures/story-min/*`(보스 사건 하나, 승리 엔딩·후일담 줄), 테스트 `tests/engine/*.test.js`.
**Produces:**
- `next.end === 'victory'`는 `boss: true` 사건에서만 허용한다. `advance`는 `endRun(story, run, 'victory')`를 부른다.
- 검사 규칙:
  - 보스 사건은 `next: null`로 끝날 수 없다.
  - 마지막 구역이 10이면 보스 사건이 하나 있어야 한다. 픽스처는 맨 밑이 5이므로 이 규칙은 10일 때만 적용한다.
  - 끝난 방식 목록에 `victory`를 더한다. 마지막 문장(주제 × 지킴)과 후일담 `그날` 기본 줄을 요구한다.
  - 후일담 `when.end` 값에 `victory`를 허용한다.
- 사건 조건:
  - `requires.anyFlags: [..]`는 하나라도 있으면 참이다. 표지는 어떤 사건이 세우는 것이어야 한다(검사).
  - `requires.themeKept: true`는 `run.themeItemKept`일 때 참이다. `true`만 받는다.
  - 둘 다 `hasRequires`에 넣는다. 못 채우면 `lockNote`가 빈 글을 돌려 숨긴다(`fromTop`과 같다).
- 화면: `END_NAMES.victory = '승리'`.
- [ ] Step 1: 테스트를 쓴다(돌리지 않는다).
  - `victory ends the run with a victory ending and record`
  - `a non-boss event cannot end the run`
  - `a boss event cannot end with next null`
  - `anyFlags and themeKept choices are hidden when unmet`
  - 검사 오류 테스트: 승리 엔딩 줄이 없을 때, `themeKept: false`
- [ ] Step 2: 구현한다. `node --check`.

### Task 2: 엔진 — 보스 단계
**Files:** `src/engine/combat.js`, `src/engine/traits.js`(`phases` 검사용 키 등), `src/engine/run.js`(`resumeRun`), `src/engine/story.js`(`phases` 검사), 픽스처 적 하나(`phases` 셋), `tests/engine/boss.test.js`(새).
**Produces:**
- 적 데이터 `phases: [{ below, traits, text }]`. `below`는 1보다 작은 양수이고 내림차순이며, `traits`는 있는 특징이고, `text`는 글이다(검사).
- `phaseCheck(story, combat) -> { combat, line|null, crossed: boolean }`. 순수 함수이고, 단계 규칙은 Global Constraints를 따른다.
- `combatTurn` 흐름:
  - 내 행동 뒤에 `phaseCheck`. 넘었으면 보스 차례 대신 줄을 말한다.
  - `rest`이면 보스 차례를 쉬고 `rest`를 false로 한다(기절은 남긴다).
  - 보스 차례 뒤 반격 피해와 라운드 끝 뒤에 `phaseCheck`. 넘었으면 `rest: true`.
- 저장: `at.combat.phase`(정수 0..단계 수), `at.combat.rest`(boolean). 둘이 없는 저장은 0과 false다.
- [ ] Step 1: 테스트를 쓴다(돌리지 않는다).
  - `the boss speaks instead of attacking on the round it changes phase`
  - `a phase crossed at round end makes the boss rest next round`
  - `crossing two thresholds at once jumps to the last phase with one line`
  - `a phase change restarts the heavy strike`
  - `a stunned boss keeps its stun through a rest`
  - `boss phase and rest survive a save round trip`
  - `old combat saves without phase load as phase 0`
- [ ] Step 2: 구현한다. `node --check`.

### Task 3: 데이터 뼈대 — 10구역, 보스, 장비, 표석, 7구역 수치
**Files:** `data/paths.json`, `data/enemies.json`, `data/traits.json`, `data/items.json`, `data/waypoints.json`.
**Produces:**
- **길:** 10구역 길 3개.
- **적:** 10구역 적 6마리 이상(길마다 전용 둘). 수치는 9구역보다 한 단계 높다(체력 22~28, 방어 14~16, 공격 목표 14~17, 피해 6~7). 경험치는 34, 금화는 15다.
- **보스 `the-ender`(끝맺는 자):**
  - `noFlee`이고, 1단계 특징은 빠름이다.
  - `phases`: 0.7이면 단단함 + 네 턴마다 큰 일격(새 특징), 0.35면 세 턴마다 큰 일격(새 특징) + 약화 onHit이다.
  - 글 세 줄은 설계 4.2를 따른다.
  - 큰 일격 피해는 최대 체력의 40% 상한 안에서 잡는다. 체력은 9구역 적의 3배 안팎을 출발값으로 하고, Task 9에서 조정한다.
- **새 특징 두 줄:** `heavy.every` 4와 3, `mult`는 큰 일격과 같은 결이다.
- **장비:** 새 무기 3개(피해 7, 상점 [10, 10])와 소모품 2개. 방어구, 해독약, 붕대, 흰 꿀, 열쇠의 상점 범위 끝을 10으로 늘린다.
- **표석:** 90 행. 출발값은 레벨 11, 금화 38이다.
- **7구역 적:** 6구역 범위 이상으로 올린다. 수치만 바꾸고, 표석 60·70 조정은 Task 9에서 한다.
- [ ] Step 1: 쓴다. 보고서에 적 표(전용 길 포함)와 보스 표를 넣는다.
- [ ] Step 2: JSON이 읽히는지 확인한다.

### Task 4~6: 10구역 길(동시) — 사건 12개씩
- Task 4 `unrotting-garden`, Task 5 `backward-hours`, Task 6 `throne-hall`.
- **Files:** `data/events/path-<길 id>.json`(새 파일).
- **Produces:**
  - 1~5구역 길 모양 기준을 모두 지킨다(4단계 계획과 같은 목록). 길마다 그 길 전용 적 둘을 쓴다.
  - **단서 사건 하나 이상:** 봉인(살려 둔 이름이 사슬이 된다)과 물건(끝까지 쥔 것이 펜을 꺾는다)을 비유로 한 줄씩 말한다.
  - 왕좌와 보스는 아직 끝내지 않는다. 100층에서 끝난다.
- [ ] Step 1: 쓴다. 보고서에 사건 표와 길 모양 점검표를 넣는다.
- [ ] Step 2: JSON이 읽히는지 확인한다.

### Task 7: 보스 사건과 승리 글
**Files:** `data/events/boss.json`(새), `data/endings.json`, `data/epilogues.json`.
**Produces:**
- **보스 사건 `boss-ender`:**
  - 다가가는 단계에서 모든 판이 보는 글에 두 갈래의 조건을 비유로 한 줄씩 넣는다.
  - `싸운다` → `the-ender`와 싸운다(`then`: 엔딩 단계).
  - 엔딩 단계는 Global Constraints의 네 선택지다. 각 선택지는 표지를 세우고 `end: victory`로 끝난다.
  - 자비 행적 목록(`anyFlags`)은 기존 표지에서 고르고, 고른 이유를 표로 보고한다. 1~9구역마다 하나 이상이 들어가야 한다.
- **승리 마지막 문장 24줄:** 주제마다 지킴/잃음 각 하나다. 첫 문장에 답한다.
- **후일담:**
  - `그날`: 승리 기본 1줄, 보스 결과 4줄(`end: ["victory"]` + 표지), 91~100층의 죽음·포기 줄 각 1줄.
  - `남은 것`: 승리 줄 2~3줄(`end: ["victory"]` + 보스 표지).
- [ ] Step 1: 쓴다.
- [ ] Step 2: JSON이 읽히는지 확인한다.

### Task 8: 시뮬레이션과 데이터 테스트
**Files:** `scripts/simulate.js`, `tests/engine/story-data.test.js`, `tests/engine/flow.test.js`.
**Produces:**
- **시뮬레이션(설계 8장 4):**
  - 10구역 생존(91층 표석 시작 → 100층 도착)과 10구역 선택 수(보스 사건 앞까지).
  - 보스 승률. 분모는 100층에 닿은 판이고, 91층 시작과 1층부터를 나눈다.
  - 보스 싸움 턴, 단계별 도달률.
  - 한 방 죽음 수(설계 8장 3의 정의).
  - 1층부터 이긴 판에서 봉인·물건 갈래가 열린 비율(보고만).
- **데이터 테스트:**
  - 10구역까지 넓힌다(판정 표, 적 범위, 길 모양).
  - 깊을수록 약해지지 않음을 6구역부터 검사한다.
  - `1~9 zones each offer a mercy-flag choice`
  - 보스 사건 모양: 선택지 넷, 조건과 표지가 Global Constraints와 같음.
  - 승리 마지막 문장 24줄.
- **흐름 테스트:** `floor 100 has no gate choice`, `waypoint 90 starts at floor 91`.
- [ ] Step 1: 쓴다. 돌리지 않는다.

### Task 9: 한 번에 검증과 균형
- [ ] Step 1: `npm test`와 `npm run validate`를 처음 돌린다. 실패마다 원인을 찾아 고치고 보고한다. 단언을 약하게 만들지 않는다.
- [ ] Step 2: `node scripts/simulate.js 1000`(보스 표본이 모자라면 판 수를 늘린다)으로 조정한다. 3회를 넘기지 않는다. 바꿔도 되는 것은 10구역 적·보스 수치, 7구역 적 수치, 표석 60·70·90 행뿐이다. 목표는 설계 5.4와 8장이다.
  - 10구역: 시작 레벨이 9구역보다 0.5~1.0 높다, 주력 판정 55~65%, 생존 80~90%, 선택 20~30.
  - 보스: 91층 시작 승률 60~75%, 싸움 18턴 이하, 한 방 죽음 0.
  - 6·7구역 생존은 80~90%를 유지한다.
  - 1~5·8·9구역은 나빠지지 않는다.
- [ ] Step 3: 마지막으로 `npm test`, `npm run validate`가 통과한다. 설계 문서 끝에 "5단계 결과"를 적는다.
