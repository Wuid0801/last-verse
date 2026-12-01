# 마지막 문장 — 100층 2단계(후일담) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 판이 끝나면 마지막 문장 아래에 그 모험가의 후일담 1~3줄을 붙인다. 후일담은 끝난 방식, 깊이, 시작 자리, 직업, 가장 높은 능력치, 행적 표지, 주제 물건을 지켰는지로 고른다. 기록에도 남긴다.

**Architecture:**
- 고르는 규칙은 새 파일 `src/engine/epilogue.js`의 순수 함수 하나다.
- 글은 `data/epilogues.json`이다.
- `endRun`이 고른 줄을 `run.ended.epilogue`에 담고, `finalizeRecord`가 기록에 옮긴다.
- 화면은 판 끝 카드와 기록 화면에 작은 줄로 그린다.
- 행적 표지는 지금 사건의 선택지에 `setFlag`를 더해서 만든다.

**Tech Stack:** Node(CommonJS) 엔진, jsdom 화면 테스트, `node --test`. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-30-last-verse-100-floors-design.md` 5.5(후일담). 보스 결과 조건과 승리는 5단계에서 다룬다.

## Global Constraints
- **테스트는 마지막에 한 번 돌린다.** 사용자가 2026-12-01에 정했다.
  - Task 1·2는 테스트 코드를 쓰되 돌리지 않는다. 문법 확인(`node --check`)만 한다.
  - Task 3이 `npm test`, `npm run validate`, 시뮬레이션을 한 번 돌리고 실패를 고친다.
  - e2e(`npm run test:e2e`)는 돌리지 않는다.
- **커밋과 push:** 커밋은 사용자 요청 때만 하고, Co-Authored-By 줄은 넣지 않는다. push는 사용자가 한다.
- **엔진:** 엔진은 순수 함수다. 같은 판은 언제나 같은 줄을 고른다. 동점은 `restoreRng(run.rng)`로 가르고, 그 굴림은 판의 rng 상태를 바꾸지 않는다.
- **후일담 자리와 순서:** `그날` → `사람들` → `남은 것`.
  - `그날`에는 조건 없는 기본 줄이 끝난 방식마다 있어야 한다. 그래서 어떤 판이든 최소 한 줄이 나온다.
  - 나머지 두 자리는 맞는 줄이 있을 때만 나온다.
- **두 줄 시는 그대로 둔다.** 후일담은 그 아래에 작게, 기록에서도 두 문장 아래에 작게 보인다.
- **표지는 플레이어가 분명히 고른 선택에서만 세운다.** 후일담 줄은 그 선택을 떠올리게 쓴다. 표지 이름은 영어 kebab-case다.
- **글:** 한국어로, 짧고 담백하게, 어둡고 신화적으로 쓴다. 남의 작품을 가져오지 않는다. 템플릿 변수는 지금 마지막 문장과 같은 것(`{층}`, `{무기}`, `{주제 물건}` 등)만 쓴다.
- **저장 버전은 5 그대로다.** `ended.epilogue`는 끝난 판에만 있다. 옛 기록에 `epilogue`가 없으면 빈 것으로 본다.

## Review Focus
1. **아무 조건도 맞지 않는 판:** 처음 하는 판처럼 표지가 없는 판, 포기한 판, 1층에서 죽은 판에도 `그날` 한 줄이 나온다. → Task 1 `every end type gets at least the 그날 line`
2. **같은 판, 같은 줄:** 저장 뒤 다시 켜서 끝 화면을 다시 그려도 줄이 바뀌지 않는다. 고른 줄은 `ended`에 저장되고 다시 고르지 않는다. → Task 1 `the epilogue is chosen once and stored`
3. **옛 기록과 옛 끝난 판:** `epilogue`가 없는 기록과 끝난 판도 기록 화면과 끝 화면이 그대로 그려진다. → Task 1 `records and endings without an epilogue still draw`
4. **가장 높은 능력치가 동점:** 두 능력치가 같으면 둘 다 "가장 높은 능력치"로 친다. → Task 1 `topStat counts ties`
5. **표석 시작 판:** `start: "top"` 줄은 1층부터 내려온 판에만, `"deep"` 줄은 표석 시작에만 나온다. → Task 1 `start top and deep lines`

---

### Task 1: 후일담 엔진, 검사, 화면

**Files:**
- Create: `src/engine/epilogue.js`, `data/epilogues.json`(기본 줄만), `tests/engine/epilogue.test.js`, `tests/fixtures/story-min/epilogues.json`.
- Modify: `src/engine/story.js`(읽기, 검사), `src/engine/ending.js`(`endRun`), `src/engine/records.js`(`finalizeRecord`), `renderer/app.js`(`drawEnding`, `fillRecords`).
- Test: `tests/engine/epilogue.test.js`, `records.test.js`, `ending.test.js`, `story.test.js`, `tests/renderer/app.test.js`.

**Interfaces — Produces:**
- **데이터 모양 (`data/epilogues.json`):** 배열이다. 한 줄은 `{ "id": "kebab-id", "slot": "그날"|"사람들"|"남은 것", "when": { …선택 조건 }, "text": "글" }`이다.
  - `when`의 키(모두 선택):
    - `end`: `["death"|"escape"|"giveup", …]`
    - `minFloor`, `maxFloor`: 정수(실제 층, 1~100)
    - `start`: `"top"`(1층 시작) | `"deep"`(표석 시작)
    - `classId`: 직업 id
    - `topStat`: `"str"|"agi"|"per"|"wil"`(그 능력치가 가장 높거나 동점)
    - `flags`, `notFlags`: 표지 배열
    - `themeKept`: boolean
  - `loadStory`가 `story.epilogues`로 읽는다(파일이 없으면 `[]`).
- **`src/engine/epilogue.js`:**
  - `EPILOGUE_SLOTS = ['그날', '사람들', '남은 것']`
  - `WHEN_KEYS = ['end', 'minFloor', 'maxFloor', 'start', 'classId', 'topStat', 'flags', 'notFlags', 'themeKept']`
  - `matches(run, end, when) -> boolean`
  - `specificity(when) -> number`: 키 하나에 1점이고, `flags`·`notFlags`는 표지 개수만큼 점수다.
  - `pickEpilogue(story, run, end) -> string[]`:
    - 자리 순서대로, 맞는 줄 가운데 점수가 가장 높은 줄을 하나씩 고른다.
    - 동점이면 `restoreRng(run.rng)`의 굴림으로 고른다. 판의 rng는 바꾸지 않는다.
    - 글은 `fillTemplate(text, varsOf(story, run), TEMPLATE_FALLBACKS)`로 채운다. 마지막 문장과 같은 방식이다.
- **`endRun(story, run, end)`:** `ended: { end, first, last, epilogue: pickEpilogue(…) }`. 대화에는 마지막 문장만 남기고, 후일담은 대화에 넣지 않는다(끝 카드가 보여 준다).
- **`finalizeRecord`:** 기록에 `epilogue: run.ended.epilogue || []`를 더한다.
- **검사 (`validateStory`):**
  - id가 겹치지 않는다.
  - `slot`이 `EPILOGUE_SLOTS`에 있다.
  - `when`의 키가 `WHEN_KEYS`에 있다.
  - 값의 모양이 맞다: end 값, 정수 층, `minFloor ≤ maxFloor`, start 값, 있는 직업, 능력치 키, boolean.
  - `flags`·`notFlags`는 어떤 사건이 세우는 표지다(지금 `checkFlags`와 같은 규칙).
  - `checkText`(템플릿 변수)를 지난다.
  - 끝난 방식 셋마다 `그날` 자리에 `when`에 `end` 말고 다른 조건이 없는 줄이 하나 이상 있다.
- **화면 (`renderer/app.js`):**
  - `drawEnding`은 `first`, `last` 다음에 후일담 줄마다 `p.epilogue`를 붙인다.
  - `fillRecords`는 `last` 다음, 메타 줄 앞에 같은 줄을 붙인다.
  - 작은 글씨 스타일은 `index.html`(또는 지금 CSS가 있는 곳)에 `.epilogue` 한 줄로 둔다.
- **`data/epilogues.json`(이 작업에서는 기본 줄만):** `그날` 자리에 끝난 방식마다 조건 없는 줄 2개씩, 모두 6줄. Task 2가 나머지를 쓴다.

- [ ] **Step 1: 테스트를 쓴다**(돌리지 않는다).
  - `every end type gets at least the 그날 line`
  - `the most specific matching line wins`(조건 2개짜리가 1개짜리를 이긴다)
  - `ties are broken by the run's rng without changing it`
  - `topStat counts ties`
  - `start top and deep lines`
  - `minFloor and maxFloor bound by the real floor`
  - `flags and notFlags`
  - `themeKept`
  - `the epilogue is chosen once and stored`(`endRun` 뒤 `ended.epilogue`가 있다. `resumeRun`을 거쳐도 같다)
  - `a record keeps the epilogue`
  - `records and endings without an epilogue still draw`(화면)
  - 검사 오류: 모르는 slot, 모르는 when 키, 없는 표지, 없는 직업, `minFloor > maxFloor`, 끝난 방식 하나에 기본 `그날` 줄이 없음
- [ ] **Step 2:** 구현한다. 픽스처에 기본 줄 셋과 조건 줄 몇 개를 넣는다.
- [ ] **Step 3:** `node --check`로 바뀐 JS 파일의 문법만 확인한다. 테스트는 Task 3에서 돌린다.

### Task 2: 행적 표지와 후일담 글

**Files:** `data/events/*.json`(선택지에 `setFlag` 더하기), `data/epilogues.json`, `tests/engine/story-data.test.js`.

**Produces:**
- **새 행적 표지 12~16개:**
  - 1~5구역 길 사건의 선택지에 단다.
  - 플레이어가 분명히 고르는 행동이어야 한다: 살려 줌, 배신, 훔침, 지킴, 묻어 줌, 이름을 새김 같은 것.
  - 구역마다 2개 이상, 결이 다른 것(선행과 악행)이 섞여야 한다.
  - 기존 결과 글을 바꾸지 않는다. 그 선택의 결과(`outcome`/`success`)에 `{ "setFlag": "…" }`만 더한다.
  - 지금 있는 표지 12개도 후일담에 쓸 수 있다.
- **후일담 줄:** Task 1의 기본 6줄을 포함해 모두 40줄 안팎이다.
  - `그날`: 끝난 방식 × 깊이(1~10, 11~30, 31~50층) 줄
  - `사람들`: 행적 표지마다 1줄(표지 하나나 둘 조건), 직업마다 1줄, 가장 높은 능력치마다 1줄
  - `남은 것`: 주제 물건을 지켰는지와 끝난 방식 줄, 처음부터 내려온 판(`start: "top"`)과 표석 시작 줄
  - 줄마다 그 조건을 떠올리게 써야 한다. 표지 줄은 그 선택의 장면이나 대상을 다시 부른다.
- **데이터 테스트:**
  - `epilogues: 40ish lines, every slot used, every end type has a 그날 default`
  - `deed flags: 12+ new, set by a labeled choice, each used by an epilogue line`
  - `every flag an epilogue uses is set by some event`
- [ ] **Step 1:** 데이터 테스트를 쓴다(돌리지 않는다).
- [ ] **Step 2:** 표지와 글을 쓴다. 새 표지마다 어떤 사건의 어떤 선택에 달았는지 표로 보고한다.
- [ ] **Step 3:** JSON이 읽히는지 `node -e "require(…)"`로만 확인한다.

### Task 3: 한 번에 검증 — 테스트, 데이터 검사, 시뮬레이션

**Files:** `scripts/simulate.js`(후일담 통계만 더함), 실패를 고치는 데 필요한 파일.

**Produces:**
- `node scripts/simulate.js N`이 기존 출력에 더해 다음을 낸다.
  - 판마다 후일담 줄 수의 분포(1/2/3줄 비율)
  - 줄마다 나온 판의 비율
  - 한 번도 안 나온 줄과 1% 미만으로 나온 줄 목록
- [ ] **Step 1:** `npm test`, `npm run validate`를 처음으로 돌린다. 실패는 원인을 찾아 고치고, 고친 내용을 보고한다.
- [ ] **Step 2:** `simulate.js`에 후일담 통계를 더하고 `node scripts/simulate.js 1000`을 돌린다.
  - 한 번도 안 나온 줄은 조건을 고쳐 나오게 하거나, 왜 드문지 보고한다.
  - 목표: 판의 80% 이상이 2줄 이상을 받는다.
- [ ] **Step 3:** 마지막으로 `npm test`, `npm run validate`가 통과한다.
