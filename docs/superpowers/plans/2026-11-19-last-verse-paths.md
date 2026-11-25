# 마지막 문장 — 층마다 길 하나 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 사건마다 나오던 갈림길을 없애고, 층에 들어설 때만 길 두 개 중 하나를 골라 그 층의 사건 4개를 그 길에서 잇는다.

**Architecture:** `data/paths.json`의 길과 사건의 `path` 표시를 `loadStory`가 읽고 `validateStory`가 검사한다. `run.js`의 갈림길(`offerFork`)은 사건 대신 길 두 개를 내놓고, 사건 뽑기(`drawEvents`)는 `run.path`의 사건과 주제 사건만 본다. 사건이 끝난 뒤의 흐름(`proceed`)은 갈림길 대신 같은 길의 다음 사건을 바로 시작한다.

**Tech Stack:** Node(CommonJS) 엔진, `node --test`(엔진 `tests/engine`, 화면 `tests/renderer`). 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-19-last-verse-paths-design.md` (바꾸는 대상: `2026-11-19-last-verse-v2-design.md` 5.6)

## Global Constraints

- 브랜치 `v2-systems`의 지금 작업 트리 위에서 한다. 커밋은 사용자가 요청할 때만(`Co-Authored-By` 없음). push는 사용자가 한다.
- 테스트·시뮬레이션 실행은 사용자가 허락한 때만. 앱 창을 띄우는 `npm run test:e2e`는 실행하지 않는다(테스트 코드는 고친다).
- 층에 들어설 때(1층은 직업을 고른 직후, 2~5층은 계단참 상점을 떠난 직후)만 길을 고른다. 사건 사이에는 갈림길이 없다. 갈림길은 판당 최대 5번.
- 갈림길 선택지: `길 이름 — 한 줄 설명`. 진행자 글은 `lines.fork` 중 하나. 맨 위 막대: 갈림길에서 `갈림길`, 사건에서 사건 이름.
- 길에 들어서면 `sys` 한 줄 `— <길 이름> —`.
- 주제 물건 사건과 탈출 사건은 길이 없고, 어느 길에서든 나온다(탈출 사건은 5층 마지막 자리에만).
- 길 안에서 뽑기: 지금의 규칙(층, 조건, 주제, 이번 판에 나온 사건 제외, 가중치)을 고른 길의 사건 + 주제 사건에 적용. 안 나온 사건이 없으면 나왔던 사건을 다시 쓴다.
- 길이 하나뿐인 층은 갈림길 없이 그 길로 들어간다(길 이름 줄은 보인다).
- 저장: `Run.version` 3. 판에 `path`(지금 길 id 또는 null), 갈림길 상태는 `at.fork.paths: [id, id]`. 버전 2 저장은 새 판(기록은 남는다).
- 사건의 `hint` 필드와 그 검사·테스트를 없앤다.
- 길 이름·설명은 1차 이야기 규칙(한국어, 짧고 담백하게, 어둡고 신화적, 남의 작품을 가져오지 않음)을 따른다. 사건 글은 바꾸지 않는다.

## Review Focus

1. **갈림길에서 앱을 껐다 켬** — 같은 두 길이 다시 보인다. 길 안 사건 중간에 껐다 켜면 같은 길이 이어진다. → Task 1 `path fork and the current path survive a save round trip`
2. **한 길에서 사건을 다 써 버림**(같은 길을 여러 층에서, 또는 사건이 적은 길) — 막히지 않고 나왔던 사건을 다시 쓴다. → Task 1 `a path with no fresh events reuses its events`
3. **주제 물건을 잃은 뒤** — 주제 사건은 어느 길에서도 더는 나오지 않는다(지금 규칙 유지). → Task 1 `theme events appear on any path while the theme item is kept`
4. **5층의 네 번째 자리** — 고른 길과 상관없이 탈출 사건이 나온다. → Task 1 `floor 5 last slot draws an exit event whatever the path`
5. **v2 1단계 저장(버전 2)으로 켬** — 새 판으로 시작, 기록 유지. → Task 1 `resumeRun refuses a version 2 save`

---

## 데이터 형식

```jsonc
// data/paths.json — 배열
{ "id": "moss-field", "name": "이끼 들판", "floors": [1], "text": "젖은 빛이 바닥을 덮고 있다" }
// data/events/*.json — 주제·탈출이 아닌 사건마다
{ "id": "f1-...", "path": "moss-field", ... }
```

검사(`validateStory`): 길 id 중복 없음; `name`·`text`는 비지 않은 글, `text`에 `{` 없음; `floors`는 1~5 정수 배열; 층 1~5마다 길 1개 이상; 주제·탈출이 아닌 사건은 모두 있는 길을 가리키고 사건의 층이 길의 층 안에 든다; 주제·탈출 사건에는 `path`가 없다; 길마다 그 길의 각 층에 조건 없는 일반 사건이 `EVENTS_PER_FLOOR`(5층은 `EVENTS_PER_FLOOR - 1`) 이상. 기존 "층마다 조건 없는 일반 사건 4개 이상" 검사는 길 검사로 대체된다.

---

### Task 1: 엔진 — 길, 갈림길, 길 안 뽑기, 저장 v3

**Files:**
- Modify: `src/engine/story.js`(paths 읽기·검사, `hint` 검사 삭제), `src/engine/run.js`(`drawEvents`, `offerFork`, `proceed`, `descend`, `viewOf`, `choose`, `resumeRun`, `startRun`)
- Create: `tests/fixtures/story-min/paths.json`
- Modify(fixture): `tests/fixtures/story-min/events/min.json` — 1층에 조건 없는 일반 사건 3개를 더해 1층을 길 둘(각 4개)로, 2~5층은 길 하나씩. `f1-rusty-door`의 층을 `[1]`로. 주제·탈출이 아닌 모든 사건에 `path`. 픽스처 길 id: 1층 `f1-west`(`f1-rats` 포함)와 `f1-east`, 2~5층 `f2-way`~`f5-way`.
- Modify(tests): `growth.test.js`의 `version` 기대값 2 → 3, `records.test.js`의 옛 버전 테스트(버전 1·3) → 2·4.
- Test: `tests/engine/flow.test.js`(갈림길 테스트를 길 기준으로 다시 씀), `tests/engine/story.test.js`(픽스처 사건 수, 길 검사), 그리고 갈림길 옵션을 사건 id로 쓰던 테스트(`records.test.js`의 `run()`, `shop.test.js`·`variant.test.js`·`growth.test.js`의 시작 상태)

**Interfaces:**
- Produces (`story.js`): `story.paths: Path[]`(`paths.json`, 없으면 `[]`). `Path = { id, name, floors: number[], text }`.
- Produces (`run.js`):
  - `pathsFor(story, floor) -> Path[]` — 그 층의 길.
  - `offerFork(story, run, rng) -> Run` — 그 층의 길 중 서로 다른 둘을 무작위로(길이 둘 이상일 때) 골라 `at = { fork: { paths: [id, id] } }`, `gm` = `lines.fork` 중 하나. 길이 하나면 `enterPath`.
  - `enterPath(story, run, rng, pathId) -> Run` — `path = pathId`, `sys` `— <이름> —`, 길 안에서 다음 사건을 뽑아 `startEvent`.
  - `drawEvents(story, run, rng, n)` — 후보 = 지금의 조건 + (`e.path === run.path` 또는 `e.theme`) + 마지막 자리 규칙(5층 4번째는 탈출 사건만, 길 무시). `run.path`가 null이면 길을 따지지 않는다(테스트·옛 호출용).
  - `proceed` ④: 갈림길 대신 같은 길에서 다음 사건(`drawEvents(…,1)` → `startEvent`). `descend`는 `path = null`로 바꾼 뒤 `offerFork`.
  - `viewOf` 갈림길: 선택지 = 길마다 `{ label: '<이름> — <설명>' }`, `place = '갈림길'`.
  - `choose` 갈림길: `me` = 길 이름, `enterPath`.
  - `startRun`: `version: 3`, `path: null`. `resumeRun`: `version !== 3`이면 null; `run.path`는 null이거나 있는 길; `at.fork.paths`는 있는 길 둘.

- [ ] **Step 1: 실패하는 테스트 (flow.test.js 갈림길 부분을 다시 씀)**

```js
test('class pick lands on a fork between the two floor-1 paths', () => {
  const r = picked();
  assert.deepEqual([...r.at.fork.paths].sort(), ['f1-east', 'f1-west']);
  assert.match(viewOf(story, r).choices[0].label, /^.+ — .+$/);
  assert.equal(viewOf(story, r).header.place, '갈림길');
});
test('choosing a path names it and starts one of its events', () => {
  const out = choose(story, picked(), '1');
  const path = picked().at.fork.paths[0];
  assert.equal(out.path, path);
  assert.equal(out.transcript.at(-2).text, `— ${story.paths.find(p => p.id === path).name} —`);
  assert.equal(story.events.find(e => e.id === out.at.event).path, path);
});
test('events inside a path follow one another without a fork', () => {
  // 길 안 사건을 끝내면 at.fork가 아니라 같은 길의 다음 사건(at.event)이다
});
test('a floor with one path enters it without a fork', () => {
  // 2층(픽스처는 길 하나): 상점을 떠나면 갈림길 없이 '— <길> —' 다음 사건
});
test('floor 5 last slot draws an exit event whatever the path', () => {});
test('theme events appear on any path while the theme item is kept', () => {});
test('a path with no fresh events reuses its events', () => {});
test('path fork and the current path survive a save round trip', () => {});
test('resumeRun refuses a version 2 save', () => {});
test('forks per full run are at most one per floor', () => {
  // 시드 몇 개로 끝까지 진행: at.fork를 만난 횟수 ≤ 5
});
```
`story.test.js`: 길 검사 테스트 — 없는 길을 가리키는 사건, 층이 길 밖인 사건, 주제 사건에 `path`, 길에 사건이 모자람, 각각 오류 문장에 사건/길 id가 든다. 픽스처 사건 수 기대값을 30으로.

- [ ] **Step 2: 실패 확인 (허락 시)** — `node --test tests/engine/flow.test.js tests/engine/story.test.js`
- [ ] **Step 3: 구현** — 길 두 개 고르기와 갈림길 문장 고르기는 `restoreRng(run.rng)`로, 상태에 저장.
- [ ] **Step 4: 통과 확인 (허락 시)** — `npm test` 전체 PASS(이 Task에서 실제 `data/`는 아직 길이 없어 `story-data.test.js`의 검사·무작위 플레이 테스트는 실패할 수 있다 — Task 2에서 통과시킨다).
- [ ] **Step 5: 커밋 (요청 시)**

### Task 2: 데이터 — 길 10개와 사건 나누기, 화면 테스트, 밸런스 확인

**Files:**
- Create: `data/paths.json`
- Modify: `data/events/floor-1.json`~`floor-5.json`(사건마다 `path`, 이벤트 `hint` 3곳 삭제), `tests/engine/story-data.test.js`, `tests/renderer/app.test.js`, `tests/e2e/app.test.mjs`(실행하지 않음)

**Interfaces:**
- Consumes: Task 1의 데이터 형식과 검사, `story.paths`.
- Produces: 층마다 길 2개(모두 10개). 한 층의 두 길은 분위기가 뚜렷이 다르게(예: 물기 있는 곳 / 마른 곳, 사람의 흔적 / 짐승의 흔적). 여러 층에 걸친 사건(`floors: [1, 2]` 등)은 그 층들을 모두 가진 길에 넣거나, 사건의 `floors`를 한 층으로 줄이지 않고 길의 `floors`를 넓힌다(사건 글·층은 그대로).

- [ ] **Step 1: 실패하는 테스트** — `story-data.test.js`: `every floor offers two paths of distinct mood`(층마다 길 2개 이상, 이름 서로 다름), `every path can fill its floor without repeats`(길마다 각 층의 조건 없는 일반 사건 ≥ 4, 5층 ≥ 3). 렌더러: `the class pick leads to a fork between two paths`(선택지가 `이름 — 설명` 두 개 + `0. 가방 보기`), 전투로 들어가던 렌더러 테스트(`intoFight` 등)는 `over: { at: { event: 'f1-rats', step: 'a' }, usedEvents: ['f1-rats'], path: <f1-rats의 길> }`로 사건에 바로 들어가게 고친다.
- [ ] **Step 2: 실패 확인 (허락 시)** — `npm test`
- [ ] **Step 3: 작성** — `paths.json`과 사건 73개의 `path`.
- [ ] **Step 4: 통과 확인 (허락 시)** — `npm test` PASS, `npm run validate` 출력 없음, `node scripts/simulate.js 300`이 v2 5.12 기준(주력 판정 ±5%p, 계단참 금화 ≥ 쓸 만한 물건 값, 5층 전투 생존 ≥ 80%)을 유지. `simulate.js`의 갈림길 처리(`run.at.fork`)는 길 선택에 맞게 고친다(무작위 선택 그대로).
- [ ] **Step 5: 커밋 (요청 시)**
