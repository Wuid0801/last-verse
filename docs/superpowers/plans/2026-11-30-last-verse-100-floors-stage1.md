# 마지막 문장 — 100층 1단계(구조) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 5층짜리 판을 "10층 구역 × 한 층 한 사건" 구조로 바꾼다. 길 사건 4 → 쉼터 상인 → 길 사건 4 → 문(올라간다/내려간다) → 문 너머 상인. 지금 글은 1~5구역(50층)으로 옮기고, 넘은 문은 다음 판의 시작 자리(표석)가 된다.

**Architecture:**
- 구역 계산(`zoneOf`, `posOf`, `bottomZone`)은 `src/engine/story.js`에 두고, `FLOORS`·`EVENTS_PER_FLOOR`는 없앤다.
- 판의 흐름은 `run.js`의 `descend`(다음 층으로 내려가 그 층의 일을 시작)와 `proceed`(사건이 끝난 뒤)로 정리한다. 층의 할 일은 `pos`로 정한다.
- 문 선택과 시작 자리 고르기는 갈림길·레벨업처럼 `run.at`의 보통 선택지다.
- 표석은 기록의 `gate`에서 계산한다. 표석 시작의 레벨·금화는 `data/waypoints.json` 표에서 읽는다.
- 저장 버전은 5다.

**Tech Stack:** Node(CommonJS) 엔진, jsdom 화면 테스트, `node --test`. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-30-last-verse-100-floors-design.md` (1단계 = 5.1~5.4, 5.7, 5.9. 후일담 5.5와 보스 5.6은 이 계획 밖)

## Global Constraints
- **작업 규칙:**
  - 커밋은 사용자 요청 때만 하고, Co-Authored-By 줄은 넣지 않는다. push는 사용자가 한다.
  - `npm run test:e2e`는 돌리지 않는다. e2e 파일이 바뀐 이름에 걸리면 고치기만 한다.
  - 묶음마다 `npm test`, `npm run validate`, `node scripts/simulate.js`는 돌려도 된다(설계 5.9가 측정을 요구한다).
- **엔진:**
  - 엔진은 순수 함수로 새 객체를 돌려준다. 주사위는 `restoreRng(run.rng)`로 굴리고 상태를 저장한다.
  - 저장 `Run.version`은 5다. 버전 4 저장은 받지 않고 새 판이 된다. 기록은 남는다.
- **구역:**
  - `ZONE_SIZE = 10`, `zone = ceil(층/10)`, `pos = 층 − 10×(zone−1)`.
  - pos 1·6은 갈림길과 길 사건, 2~4·7~9는 같은 길의 사건, 5는 쉼터 상인(사건 없음), 10은 문 사건.
  - 문 사건이 끝나면 `내려간다`/`올라간다`를 묻는다. `내려간다`는 문 너머 상인 뒤 다음 구역 pos 1로 간다.
  - 맨 밑(`bottomZone` = 길 데이터의 가장 깊은 구역)의 문에서는 `올라간다`만 나온다.
- **화면 글:**
  - 선택지: `올라간다`, `내려간다`, `1층부터`, `N층부터`.
  - 질문: `어디서부터 내려갈까?`.
  - 장소 이름: `쉼터`, `문 너머`, `문`.
  - sys 줄: `— 쉼터 —`, `— 문 너머 —`.
- **끝난 방식:** `escape`의 저장 키는 그대로 두고, 화면 이름만 `탈출` → `귀환`으로 바꾼다. 사건 안의 `end`는 없앤다(검사 규칙이 거부한다).
- **이야기 글:** 한국어로 짧고 담백하게, 어둡고 신화적으로 쓴다. 남의 작품을 가져오지 않는다.

## Review Focus
1. **새 자리에서 저장하고 다시 켬:** 문 선택, 시작 자리 고르기, 쉼터·문 너머 상점, 두 번째 갈림길(`zonePaths`가 있음)에서 다시 켜도 같은 자리에서 이어진다. 버전 4 저장은 새 판이 된다. → Task 1·2 `… survives a save round trip`, `a version 4 save starts a new run`
2. **길이 적은 구역:** 길이 하나나 둘뿐이거나, 남은 길이 없는 구역에서도 갈림길이 멈추지 않는다(남은 길이 없으면 구역의 모든 길로, 하나면 바로 들어간다). → Task 1 `a zone with one path enters it twice without a fork`
3. **데이터보다 깊은 표석:** 기록의 `gate`가 50인데 맨 밑이 5구역이면 51층부터는 나오지 않는다. 표석이 맨 밑보다 깊으면 데이터가 있는 가장 깊은 표석으로 줄인다. → Task 2 `start options never point below the data`
4. **문에서 죽거나 포기함:** 이때는 `gate`가 바뀌지 않는다. `올라간다`로 끝내면 기록의 `gate`가 그 문의 층이고 끝난 방식은 `escape`다. → Task 1 `dying at the gate does not pass it`, Task 2 `a record keeps start and gate`
5. **옛 기록:** `start`나 `gate`가 없는 기록도 기록 화면에 그대로 보이고, 표석 계산에서는 0으로 친다. → Task 2 `old records count as gate 0`, Task 3 `records show the start floor only when deeper than 1`

---

### Task 1: 구역의 흐름 — 데이터 `zones`, 한 층 한 사건, 갈림길 두 번, 쉼터, 문, 저장 5

**Files:**
- Modify: `src/engine/story.js`, `src/engine/run.js`, `src/engine/shop.js`(쉼터·문 너머 이름).
- Modify data: `data/paths.json`, `data/events/*.json`, `data/lines.json`, 그리고 같은 변경을 `tests/fixtures/story-min/*`에도.
- Test: `tests/engine/story.test.js`, `flow.test.js`, `run-choose.test.js`, `run-start.test.js`, `shop.test.js`, `records.test.js`, `story-data.test.js`. 이 파일들의 층 전제는 구역으로 바꾼다. 테스트가 뜻하는 바는 그대로 두고 `floors` → `zones`로 읽는다.

**Interfaces — Produces:**
- **`story.js`:**
  - `ZONE_SIZE = 10`, `REST_POS = 5`, `GATE_POS = 10`.
  - `zoneOf(floor) -> number`, `posOf(floor) -> 1..10`, `bottomZone(story) -> number`(모든 길의 `zones` 중 가장 큰 값).
  - `FLOORS`·`EVENTS_PER_FLOOR`는 내보내지 않는다(쓰는 곳은 모두 고친다).
- **데이터 모양:**
  - 길과 사건의 `floors`는 `zones`가 된다(숫자 그대로).
  - 탈출 사건 4개는 `exit` 대신 `gate: true`, `zones: [1,2,3,4,5]`다. 이것은 임시이고, Task 4가 1~4구역 문 사건을 쓴 뒤 `[5]`로 좁힌다.
  - 그 사건들의 `{ "end": "escape" }` 18곳은 `null`(사건 끝)이 된다.
  - `lines.json`에 `gate` 문장 6개 이상을 넣는다(문 앞, 위아래로 갈린 계단).
- **검사 규칙 (`validateStory`):**
  - `zones`는 1 이상의 정수 배열이다.
  - 구역 1..bottom마다 길이 1개 이상, 문 사건이 1개 이상 있어야 한다.
  - 길마다 자기 구역에서 조건 없는 일반 사건이 4개 이상이어야 한다.
  - 문·주제·후속 사건에는 길이 없다.
  - 사건의 `next.end`는 오류다.
  - `lines.gate`가 비어 있으면 오류다.
- **Run v5:**
  - 필드: `start: 1`, `gate: 0`, `zonePaths: []`, `waypoint`(Task 2가 씀, 기본 0). `eventsOnFloor`는 없앤다.
  - `startRun(story, { seed, unlockedClassIds, waypoint = 0 })`.
- **흐름 (`run.js`):**
  - `pathsFor(story, zone)`.
  - `offerFork(story, run, rng)`: 후보는 구역의 길 − `zonePaths`이고, 비면 구역의 모든 길을 쓴다. 후보가 하나면 바로 `enterPath`, 둘 이상이면 무작위 두 개를 내놓는다.
  - `enterPath`: 길을 `zonePaths`에 더한다.
  - `descend(story, run, rng)`: 층 +1, `— 지하 N층 —`. pos 1이면 `zonePaths=[]`. pos 1·5·6·10이면 `path=null`. 그다음 pos에 따라 1·6 갈림길, 5 `openShop`, 10 문 사건 시작, 나머지는 `nextInPath`.
  - `proceed(story, run, rng)`(사건이 끝난 뒤, 레벨업 뒤):
    - `pendingLevels > 0`이면 레벨업.
    - pos 10이고 `gate < floor`이면 `offerGate`.
    - pos 10이고 `gate === floor`이면 `openShop`(문 너머).
    - 그 밖에는 `descend`.
  - `offerGate(story, run, rng)`: `gate = floor`로 두고 `at: { gate: true }`, `lines.gate` 한 줄을 말한다. 선택지는 `내려간다`(맨 밑이 아닐 때)와 `올라간다`. 고르면 `me` 줄을 남긴다. `올라간다`는 `endRun(…, 'escape')`, `내려간다`는 `openShop`.
  - `drawEvents`: `e.zones`에 지금 구역이 들어 있고, `!!e.gate === (pos === GATE_POS)`인 사건만 뽑는다.
  - `viewOf`: 문 선택의 장소는 `문`이고, 상점 장소는 pos 5면 `쉼터`, pos 10이면 `문 너머`다.
  - 상점 떠나기는 지금처럼 `descend`를 부른다.
- **`resumeRun`(v5):**
  - `start`는 1 또는 10k+1, `gate`는 0 또는 10의 배수 ≤ 층.
  - `zonePaths`는 지금 구역의 길 id 배열이어야 한다. `path`도 지금 구역의 길이어야 한다(`zones`).
  - `at.gate`는 pos 10이고 `gate === floor`일 때만 받는다.

- [ ] **Step 1 (테스트 먼저):**
  - `zoneOf/posOf` 표(1→1/1, 10→1/10, 11→2/1, 50→5/10).
  - `a zone runs 4 path events, a rest shop, 4 path events, then the gate`: 픽스처로 1구역을 끝까지 지나며, 층마다 사건 하나, pos 5에 상점(`— 쉼터 —`), pos 6에 두 번째 갈림길, pos 10에 문 사건이 나오는지 본다.
  - `the second fork never offers the path already taken`.
  - `a zone with one path enters it twice without a fork`.
  - `the gate offers 내려간다 and 올라간다, and only 올라간다 at the bottom`.
  - `올라간다 ends the run as escape at that floor`.
  - `내려간다 opens 문 너머 and leaving goes to the next zone's fork`.
  - `dying at the gate does not pass it`: 문 사건 싸움에서 죽으면 `gate`는 0 그대로다.
  - `the gate, the rest shop and the second fork survive a save round trip`.
  - `a version 4 save starts a new run`.
  - 검사 규칙: `zones` 오류, 구역에 문이 없음, 길의 사건이 4개 미만, 사건의 `end`, `lines.gate` 없음이 각각 오류로 나온다.
- [ ] **Step 2:** 실패를 확인한다.
- [ ] **Step 3:** 구현하고 데이터와 픽스처를 옮긴다. 픽스처에는 1~4구역 문 사건을 하나씩 짧게 넣고, 지금의 `f5-last-stair`는 5구역 문이 된다.
- [ ] **Step 4:** `npm test`, `npm run validate`가 통과한다. `scripts/simulate.js`는 Task 5에서 고친다(그때까지 돌리지 않는다. ledger에 남긴다).

### Task 2: 표석 — 기록의 시작·문, 시작 자리 고르기, 표석 시작, `fromTop`

**Files:**
- Modify: `src/engine/records.js`, `src/engine/run.js`, `src/engine/story.js`(검사), `main.js`.
- Create: `data/waypoints.json`, `tests/fixtures/story-min/waypoints.json`.
- Test: `tests/engine/records.test.js`, `run-start.test.js`, `run-choose.test.js`, `story.test.js`.

**Interfaces:**
- Consumes: Task 1의 `zoneOf`, `bottomZone`, `ZONE_SIZE`, `startRun(..., { waypoint })`, `proceed`, Run의 `start`·`gate`.
- Produces:
  - **`records.js`:**
    - `finalizeRecord`가 기록에 `start: run.start`, `gate: run.gate`를 더한다.
    - `deepestGate(records) -> number`: `gate`가 없는 기록은 0으로 친다.
  - **`main.js`:** `startRun(story, { seed, unlockedClassIds, waypoint: deepestGate(records) })`.
  - **`waypoints.json`:**
    - 모양은 `[{ "gate": 10, "level": 2, "gold": 13 }, …]`이고, 표석 10~40 네 줄이다.
    - 처음 값은 지금 시뮬레이션의 도착 레벨·금화에서 잡는다: 10→1.5/13, 20→2.6/20, 30→3.7/22, 40→4.5/25. 레벨은 반올림해 2/3/4/5다. Task 6이 다시 맞춘다.
    - `loadStory`가 `story.waypoints`로 읽는다.
    - 검사: 표석 10..(bottom−1)×10마다 한 줄씩 있어야 하고, level은 1 이상 정수, gold는 0 이상 정수다.
  - **`run.js`:**
    - `startOptions(story, run) -> number[]`:
      - `eff = min(run.waypoint, (bottomZone−1)×10)`.
      - 돌려주는 층은 `[1]`에 `eff−9`(eff ≥ 20일 때)와 `eff+1`(eff ≥ 10일 때)을 더한 것이다. 오름차순이다.
    - `beginDescent`: 직업 적용(능력치, 체력, 가방, 주제 물건 지님)은 지금 그대로 한다. 그 뒤 고를 층이 둘 이상이면 `at: { start: [층…] }`이고, gm 줄은 `어디서부터 내려갈까?`다. 선택지 글은 `1층부터`, `N층부터`다. 하나뿐이면 지금처럼 1층으로 간다.
    - `beginAt(story, run, startFloor)`:
      - `startFloor`가 1이면 지금의 1층 시작이다.
      - 그 밖에는 시작한 표석의 문 층 `g = startFloor − 1`에 선다: `floor = g`, `gate = g`(이미 넘은 문), `start = startFloor`.
      - 표의 `g` 줄을 따라 `level: 1`, `pendingLevels: L−1`, `gold: G`를 준다. 표지는 비어 있고 주제 물건은 지닌 채다.
      - sys `— 지하 g층, 문 너머 —` 뒤에 `proceed`를 부른다. 레벨업을 먼저 하고(pos 10이고 `gate === floor`), 그다음 문 너머 상점이 열린다.
    - `giveUp`은 `at.start`에서도 판을 그대로 돌려준다(아직 내려가지 않았다).
    - **사건 조건 `requires.fromTop: true`:**
      - `meets`는 `run.start === 1`일 때만 참이다.
      - 잠긴 선택지로도 보이지 않는다(`lockNote`가 빈 글).
      - `hasRequires`가 `fromTop`도 센다.
      - 검사 규칙은 `fromTop`으로 `true`만 받는다.
  - **`resumeRun`:** `at.start`는 `classId`가 있고 층이 0일 때, 목록이 `startOptions`와 같을 때만 받는다. `waypoint`는 0 이상의 10의 배수다.

- [ ] **Step 1 (테스트 먼저):**
  - `a record keeps start and gate`.
  - `old records count as gate 0`.
  - `no waypoint means no start question`.
  - `waypoint 30 offers 1층부터, 21층부터, 31층부터`.
  - `start options never point below the data`(픽스처 맨 밑 5구역, waypoint 50 → 41층까지).
  - `starting at 21 gives the table's level-ups and gold, then 문 너머, then floor 21's fork`.
  - `the start question survives a save round trip`.
  - `giving up at the start question changes nothing`.
  - `fromTop choices are hidden for a deep start and open for a run from floor 1`.
  - 검사: `waypoints`의 빠진 표석, `fromTop: false`가 오류로 나온다.
- [ ] **Step 2:** 실패를 확인한다.
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** `npm test`, `npm run validate`가 통과한다.

### Task 3: 깊이 공식, 상점 기준, 화면 이름

**Files:**
- Modify: `src/engine/run.js`(판정 경험치), `src/engine/growth.js`, `src/engine/status.js`·`combat.js`(독), `src/engine/shop.js`·`story.js`(진열 기준과 검사), `renderer/app.js`.
- Test: `tests/engine/growth.test.js`, `status.test.js`, `shop.test.js`, `story.test.js`, `tests/renderer/app.test.js`.

**Produces:**
- **경험치:** `CHECK_XP_PER_FLOOR`는 `CHECK_XP_PER_ZONE`(값 2)이 되고, 판정 성공 경험치는 `2 × zoneOf(floor)`다.
- **독:** `endOfRound(combat, zone, …)`가 구역을 받고, 독 피해는 `min(5, ceil(zone/2))`다.
- **진열 기준:** `shopZone(story, floor) = min(zoneOf(floor) + 1, bottomZone(story))`이고, `openShop`이 이 구역으로 진열한다.
  - 아이템 `shop`은 구역 범위이고 검사는 `2 ≤ from ≤ to ≤ bottomZone`이다.
  - 상인 진열 후보 검사는 구역 2..bottom마다 한다.
- **화면:**
  - `END_NAMES.escape`는 `귀환`이다.
  - 기록 줄은 `날짜 · 지하 N층 · 끝난 방식`이고, `start > 1`이면 끝에 ` · M층부터`를 붙인다.

- [ ] **Step 1 (테스트 먼저):**
  - `check success xp is 2 × zone`(층 11에서 4).
  - `poison by zone`(구역 1·5·10에서 1·3·5).
  - `the rest shop in zone 1 stocks zone 2 items and the bottom zone stocks its own`.
  - 검사: `shop` 범위가 bottom을 넘으면 오류.
  - 화면: `귀환`, `records show the start floor only when deeper than 1`.
- [ ] **Step 2:** 실패를 확인한다.
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** `npm test`, `npm run validate`가 통과한다.

### Task 4: 1~4구역 문 사건과 문지기, 도망 금지

**Files:**
- Modify: `src/engine/combat.js`(`noFlee`), `src/engine/story.js`(검사), `data/enemies.json`.
- Create: `data/events/gate.json`.
- Modify: `data/events/exit.json`(`zones: [5]`), `tests/engine/story-data.test.js`, `tests/engine/combat.test.js`.

**Produces:**
- **도망 금지:** 적의 `noFlee: true`이면 `combatChoices`가 `도망`을 내놓지 않는다. 검사 규칙은 `noFlee`에 boolean만 받는다.
- **문지기 4명:**
  - 1~4구역에 하나씩, `noFlee: true`다.
  - 그 구역 적보다 한 단계 세다. 체력과 공격은 그 구역 적의 위쪽 끝이다.
  - 특징 2개(1구역은 큰 일격·단단함·기절 없음, 지금 규칙과 같다), 경험치·금화는 그 구역 적의 1.5배다.
- **문 사건:**
  - 1~4구역마다 1~2개를 쓴다. 대개 문지기 싸움이다.
  - 그 구역 길에서 세우는 표지가 있으면 싸우지 않고 지나는 선택지를 하나 둔다. 지금 탈출 사건의 "이름을 전한다" 방식이다.
  - 판정은 그 구역의 목표값 범위에서, 글은 그 구역 길들의 분위기로 쓴다.
- **데이터 테스트:**
  - `zones 1-5 each have 3+ paths and 1+ gate event`
  - `gatekeepers are noFlee and stronger than their zone`
  - `old exit events are zone 5 gates only`

- [ ] **Step 1 (테스트 먼저):** `a noFlee foe offers no 도망`과 위 데이터 테스트 셋.
- [ ] **Step 2:** 실패를 확인한다.
- [ ] **Step 3:** 구현하고 글을 쓴다.
- [ ] **Step 4:** `npm test`, `npm run validate`가 통과한다.

### Task 5: 시뮬레이션 — 구역 표와 표석 실험

**Files:** Modify `scripts/simulate.js`.

**Produces:** `node scripts/simulate.js N`이 다음을 출력한다(지금 출력의 층별 표를 대신한다).
- **구역 표(1층에서 시작해 늘 `내려간다`):** 구역마다 다음 값을 낸다.
  - 도착 수와 도착 때 평균 레벨
  - 주력·비주력 판정 성공률
  - 쉼터 앞 금화
  - 싸움 평균 턴
  - 구역 하나의 고르는 횟수(사건 선택, 싸움 턴, 상점, 레벨업, 갈림길, 문)
- **구역 생존 실험(설계 5.9):** 1구역은 1층 시작, 2~5구역은 그 위 표석 시작이다. 그 구역 문에서 `올라간다`를 고른다. 구역마다 직업별·전체 생존률을 낸다.
- **처음부터 50층까지:** 1층에서 5구역 문까지 한 번에 가는 비율을 낸다.
- **유지하는 것:** 주제 사건을 만난 판(1~2구역, 4~5구역), 후속 사건, 길별 사망률. 5층 전투 실험은 5구역 전투 실험(41~49층)으로 옮긴다.
- **정책:** 지금 정책을 그대로 쓴다. 문에서는 실험에 따라 `내려간다`/`올라간다`를 고르고, 시작 자리는 실험이 정한다.

- [ ] **Step 1:** 출력을 바꾼다.
- [ ] **Step 2:** `node scripts/simulate.js 1000`의 결과를 ledger에 "100층 구조 첫 측정"으로 남긴다.
- [ ] **Step 3:** `npm test`가 통과한다.

### Task 6: 균형 — 설계 5.9의 목표 맞추기

**Files:** `src/engine/growth.js`(`XP_TO_NEXT`, `CHECK_XP_PER_ZONE`), `data/enemies.json`(`xp`, `gold`), `data/waypoints.json`. 그 밖의 사건 데이터는 건드리지 않는다(문 사건 수치는 예외).

**Targets** (설계 5.3, 5.9):
- **성장:** 구역 시작 평균 레벨은 1.0/1.5/2.6/3.7/4.5(±0.5)이고, 쉼터 앞 금화는 7.5/13.3/20.7/22.8/25(±25%)다.
- **구역 생존:** 구역마다 65~75%다.
- **판정 성공률:** 주력 판정 55~65%다.
- **싸움 평균 턴:** 구역 f가 지금 f층(2.6/3.7/5.5/6.7/9.2)보다 길지 않다.
- **구역 하나의 고르는 횟수:** 27~54회다.
- **주제 사건을 만난 판:** 1~2구역에서 90% 이상이다.
- **처음부터 50층까지 가는 비율:** 보고만 한다.

- [ ] **Step 1:** 수치를 조정하고 `node scripts/simulate.js 1000`으로 잰다. 3회를 넘기지 않는다. 남은 미달은 표로 남겨 사용자에게 넘긴다(전투 개편 Task 8과 같은 멈춤 규칙).
- [ ] **Step 2:** `npm test`, `npm run validate`가 통과한다. 설계 문서 5.9 아래에 "결과" 한 줄을 남긴다.
