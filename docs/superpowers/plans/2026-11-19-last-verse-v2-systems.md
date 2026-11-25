# 마지막 문장 2차 1단계(시스템) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 판 안의 성장(경험치·레벨업·능력치 쓰임새), 방어구, 계단참 상점, 갈림길, 사건 변주를 넣고, 기존 이야기의 숫자를 새 성장 곡선에 맞춘다.

**Architecture:** 게임 규칙은 지금처럼 `src/engine/`의 순수 함수(입력을 바꾸지 않고 새 Run을 돌려준다)로 만든다. 사건이 끝난 뒤의 흐름(탈출 → 레벨업 → 상점 → 다음 층 → 갈림길)은 `run.js`의 `proceed` 하나가 맡고, 성장·상점·변주는 새 모듈 `growth.js`·`shop.js`·`variant.js`로 나눈다. 화면은 View의 기존 모양(`choices`·`locked`·`foe`·`sheet`)을 넓혀 쓰므로 렌더러 변경은 작다.

**Tech Stack:** Node(CommonJS) 엔진, Electron 앱, 테스트는 `node --test`(엔진: `tests/engine`, 화면: `tests/renderer`(jsdom)). 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-19-last-verse-v2-design.md` (5장이 이 계획의 범위다. 6장 2단계 이야기는 범위 밖.)

## Global Constraints

- 프로젝트 루트: `C:\Users\혜성\Desktop\project\last-verse`. 바탕은 커밋되지 않은 2026-11-16 변경이 들어간 지금의 작업 트리다.
- **테스트와 시뮬레이션 실행은 사용자가 허락한 때만 한다.** 앱 창을 띄우는 `npm run test:e2e`는 이 계획에서 실행하지 않는다(테스트 코드는 고친다). 실행 허락이 없으면 "실패 확인/통과 확인" 단계는 실행하지 않고 보고에 "실행 대기"로 적는다.
- **커밋은 사용자가 요청할 때만.** 커밋 메시지에 `Co-Authored-By` 줄을 넣지 않는다. push는 사용자가 한다. 각 Task의 "커밋" 단계는 요청이 있을 때만 한다.
- 판 길이는 그대로: `FLOORS = 5`, `EVENTS_PER_FLOOR = 4`. 갈림길과 상점은 사건 수에 들어가지 않는다.
- 레벨: 매 판 레벨 1, 경험치 0에서 시작. 레벨업마다 최대 체력 +3, 현재 체력 +3, 능력치 하나 +1. 능력치 보정 상한 +6, 하한 -1.
- 의지: 보정 1당 최대 체력 +2(0 이하는 보너스 없음). 의지가 오를 때 그 자리에서 최대 체력 +2, 현재 체력 +2. 직업을 고를 때 시작 의지만큼 더한다.
- 감지: 전투 첫 턴의 공격 판정에 감지 보정을 더한다(무기 능력치가 감지일 때는 더하지 않는다). 상점 사는 값을 감지 1당 5%, 최대 30% 깎는다.
- 방어구: 받는 피해 감소 1~3. 전투에서 적에게 맞을 때만 적용, 최소 1은 받는다. 가방 안의 가장 좋은 것을 자동으로 쓴다.
- 상점: 1→2층부터 4→5층까지 계단참마다 한 번. 진열 3~4개, 들어설 때 정해 저장. 파는 값 = 정한 값의 절반(내림). 주제 물건은 팔 수 없다. 가방이 가득하면 살 수 없다(잠긴 선택지 "가방이 가득하다"). 사고파는 동안 턴은 지나지 않는다.
- 사건이 끝난 뒤의 순서: ① 판이 끝났으면(죽음·탈출·포기) 바로 끝 화면, 남은 레벨업은 버린다 ② 레벨업(오른 만큼 차례로) ③ 그 층의 네 번째 사건이었다면 계단참 상점(1~4층) → 다음 층 표시 ④ 갈림길 → 사건. 첫 갈림길은 직업을 고른 직후다.
- 갈림길: 후보 두 개를 지금의 뽑기 규칙(층·조건·주제·이번 판에 나온 것 제외·가중치)으로 서로 다르게 뽑는다. 안 나온 사건이 하나뿐이면 나왔던 사건으로 한 자리를 채운다. 쓸 수 있는 사건이 하나뿐이면 갈림길 없이 간다. 5층 마지막 자리는 탈출 사건 두 개 사이의 갈림길. 선택지 글은 사건의 `hint`, 없으면 `title`.
- 변주: 사건이 시작될 때 하나를 골라 이름(id)으로 저장. 적·보상 아이템·금화 양·진행자 글 한두 구절을 묶음으로 바꾼다. 판정 목표값과 선택지 구성은 바꾸지 않는다.
- 저장: `Run.version`은 2. 버전 1 저장은 `resumeRun`이 `null`을 돌려준다(새 판). 기록·해금은 그대로 남는다.
- 화면: 새 창 없음. 레벨업·상점·갈림길은 대화 안 선택지. 상단 막대(층·장소·체력)는 그대로. `0. 가방 보기`는 레벨업·상점·갈림길에서도 열리고 회복 아이템을 쓸 수 있다(싸움 중만 빼고).
- 이야기 글: 한국어, 짧고 담백하게, 어둡고 신화적인 분위기, 다른 작품의 문장·인물·고유 명칭·세계관을 가져오지 않는다. 선택지 글에는 `{…}`를 쓰지 않는다.

## Review Focus

1. **레벨업·상점·갈림길 화면에서 앱을 껐다 켜기** — 같은 화면, 같은 진열, 같은 두 갈래로 이어진다(다시 굴리지 않는다). → Task 2 `fork and level-up states survive a save round trip`, Task 4 `shop stock survives a save round trip`
2. **5층 마지막 사건에서 레벨이 오르며 탈출** — 레벨업 화면 없이 끝 화면이 나온다. → Task 2 `escape at the end of floor 5 skips a pending level-up`
3. **모든 능력치가 상한(+6)인데 레벨이 오름** — 체력만 오르고 막히지 않고 다음으로 넘어간다. → Task 1 `level-up with every stat capped raises hp only`, Task 2 `a level-up with nothing to choose continues on its own`
4. **가방이 가득하거나 금화가 모자란 채 상점** — 살 수 없는 물건은 이유와 함께 잠기고, 팔고 나면 다시 살 수 있다. → Task 4 `full bag locks buying until something is sold`
5. **업데이트 전(버전 1) 저장으로 앱을 켬** — 새 판으로 시작하고 기록은 남는다. → Task 1 `resumeRun refuses a version 1 save`

---

## File Structure

```
src/engine/growth.js    새: 경험치·레벨 상수와 함수, 의지 보너스
src/engine/shop.js      새: 상인·진열·값·사고팔기
src/engine/variant.js   새: 변주 고르기와 $foe/$item/$gold 풀기, {변주} 구절
src/engine/run.js       고침: Run v2, proceed/갈림길/레벨업 상태, viewOf·choose·resumeRun 확장
src/engine/combat.js    고침: 첫 턴 감지, 방어구, 쓰러뜨릴 때 경험치·금화
src/engine/story.js     고침: merchants.json·lines.json 읽기, 새 필드 검사
src/engine/korean.js    고침: 템플릿 변수 '변주'
renderer/app.js, style.css  고침: 가방 팝업(레벨·경험치·방어구), 상점 금화 표시
data/merchants.json     새: 상인 3~4명
data/lines.json         새: 갈림길 문장, 레벨업 문장
data/items.json, enemies.json, events/*.json  고침: 값·상점 범위·방어구·경험치·금화·목표값, 변주 시범 3개
scripts/simulate.js     새: 밸런스 확인용 시뮬레이션(실행은 허락 시)
tests/engine/growth.test.js, shop.test.js, variant.test.js, flow.test.js  새
tests/fixtures/story-min/merchants.json, lines.json  새 (+ items/enemies/events 보강)
```

## 데이터 형식 추가 (모든 Task가 따른다)

```jsonc
// data/items.json — 기존 필드에 더한다
{ "id": "iron-blade", "name": "쇠 장검", "kind": "weapon", "damage": 3, "stat": "str", "price": 12, "shop": [2, 4] }
{ "id": "leather-coat", "name": "가죽 덧옷", "kind": "armor", "armor": 1, "price": 9, "shop": [2, 3] }
// price: 주제 아이템을 뺀 모든 아이템에 필수(정수 ≥ 1). shop: [from, to] — 계단참에서 '들어갈 층'이 이 범위면 진열될 수 있다. 없으면 진열되지 않는다.

// data/enemies.json — 기존 필드에 더한다
{ "id": "ash-moths", "name": "잿빛 나방 떼", "hp": 6, "defense": 10, "attack": { "dc": 11, "damage": 3 }, "xp": 4, "gold": 2 }

// data/merchants.json — 배열
{ "id": "smith", "name": "외눈 대장장이", "text": "모루 소리가 멎는다. 외눈이 가방부터 훑는다.", "kinds": ["weapon", "armor"] }

// data/lines.json — 객체
{ "fork": ["통로가 둘로 갈린다.", "..."], "levelUp": ["몸이 어둠에 익는다.", "..."] }

// data/events/*.json — 사건에 더한다
{ "id": "f1-...", "hint": "물소리 나는 통로",            // 갈림길 선택지 글(없으면 title)
  "variants": [ { "id": "moths", "weight": 1, "foe": "ash-moths", "item": "lamp-oil", "gold": 3, "phrase": "잿빛 날개가 벽을 덮고 있다" } ],
  "steps": { "a": { "text": "{변주}. ...", "choices": [ { "label": "맞선다", "outcome": { "text": "...", "effects": [{ "gold": "$gold" }, { "addItem": "$item" }], "next": { "combat": "$foe", "then": null } } } ] } } }
// 새 effect: { "xp": 정수 ≥ 0 }
```

---

### Task 1: 성장 기초 — 경험치·레벨·의지 보너스·저장 v2

**Files:**
- Create: `src/engine/growth.js`
- Modify: `src/engine/run.js` (`startRun`, `beginDescent`, `applyEffects`, `resumeRun`), `src/engine/story.js` (`EFFECT_KEYS`에 `xp`, 값 검사)
- Test: `tests/engine/growth.test.js`, `tests/engine/records.test.js`(버전 테스트 고침)

**Interfaces:**
- Produces (`growth.js`):
  - `STAT_CAP = 6`, `STAT_FLOOR = -1`, `LEVEL_HP = 3`, `WIL_HP = 2`
  - `XP_TO_NEXT: number[]` — `XP_TO_NEXT[L]` = 레벨 L에서 L+1로 가는 데 필요한 경험치(L ≥ 1). 값은 이 Task에서 임시로 정하고 Task 8에서 맞춘다.
  - `CHECK_XP_PER_FLOOR: number` — 판정 성공 한 번의 경험치 = 이 값 × 층.
  - `gainXp(run, amount) -> Run` — `xp`를 더하고, 넘칠 때마다 `pendingLevels`를 1씩 올린다(`xp`는 다음 레벨 기준으로 남은 만큼).
  - `canRaise(run, stat) -> boolean` — 보정이 `STAT_CAP` 미만이면 true.
  - `levelUp(run, stat | null) -> Run` — `level + 1`, `pendingLevels - 1`, `maxHp/hp + LEVEL_HP`, `stat`이 있으면 그 보정 +1, 그 능력치가 `wil`이고 새 값이 1 이상이면 `maxHp/hp + WIL_HP`. `stat`이 null이면 체력만.
  - `wilBonus(wil) -> number` — `WIL_HP × max(0, wil)`.
- Produces (`run.js`): Run에 `version: 2`, `level: 1`, `xp: 0`, `pendingLevels: 0`, `variant: null`. `beginDescent`의 시작 체력 = 직업 체력 + `wilBonus(시작 의지)`. effect `{ xp: n }`은 `gainXp`로 처리.

- [ ] **Step 1: 실패하는 테스트**

```js
// tests/engine/growth.test.js
test('gainXp carries over and counts every level reached', () => {
  const r = gainXp({ level: 1, xp: 0, pendingLevels: 0 }, XP_TO_NEXT[1] + XP_TO_NEXT[2] + 1);
  assert.deepEqual([r.pendingLevels, r.xp], [2, 1]);
});
test('levelUp raises hp by 3 and the chosen stat by 1', () => {
  const r = levelUp({ level: 1, pendingLevels: 1, hp: 10, maxHp: 20, stats: { str: 3, agi: 0, per: 0, wil: 0 } }, 'str');
  assert.deepEqual([r.level, r.pendingLevels, r.hp, r.maxHp, r.stats.str], [2, 0, 13, 23, 4]);
});
test('raising wil to 1 or more adds 2 more max hp; from -1 to 0 adds none', () => {
  const at = wil => levelUp({ level: 1, pendingLevels: 1, hp: 10, maxHp: 20, stats: { str: 0, agi: 0, per: 0, wil } }, 'wil');
  assert.deepEqual([at(0).maxHp, at(-1).maxHp], [25, 23]);
});
test('level-up with every stat capped raises hp only', () => {
  const capped = { str: 6, agi: 6, per: 6, wil: 6 };
  assert.ok(['str', 'agi', 'per', 'wil'].every(s => !canRaise({ stats: capped }, s)));
  assert.deepEqual(levelUp({ level: 9, pendingLevels: 1, hp: 30, maxHp: 40, stats: capped }, null).stats, capped);
});
test('class pick adds the starting wil bonus', () => {
  const s = structuredClone(story);
  s.classes.sellsword.stats.wil = 2; // 용병 체력 22
  const r = beginDescent(s, startRun(s, { seed: 1, unlockedClassIds: ['sellsword'] }), 'sellsword');
  assert.deepEqual([r.hp, r.maxHp], [26, 26]);
});
test('xp effect feeds gainXp, and a new run starts at level 1 with version 2', () => {
  const r = startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] });
  assert.deepEqual([r.version, r.level, r.xp, r.pendingLevels, r.variant], [2, 1, 0, 0, null]);
  // 픽스처 사건 하나의 결과에 { xp: XP_TO_NEXT[1] }을 넣은 복제 이야기에서 그 결과를 고르면 pendingLevels가 1이 된다
});
test('resumeRun refuses a version 1 save', () => {
  assert.equal(resumeRun(story, { ...roundTrip(run()), version: 1 }), null);
});
```
`records.test.js`의 `resumeRun returns null for wrong version`은 `version: 1`(옛 형식)과 `version: 3`을 확인하도록 바꾼다.

- [ ] **Step 2: 실패 확인 (허락 시)** — `node --test tests/engine/growth.test.js tests/engine/records.test.js` → FAIL(모듈 없음)
- [ ] **Step 3: 구현** — `growth.js`는 순수 함수만. `story.js`: `EFFECT_KEYS`에 `xp`, `{ xp }`는 정수 ≥ 0만 허용. `resumeRun`은 `version !== 2`면 null.
- [ ] **Step 4: 통과 확인 (허락 시)** — `npm test` 전체 → PASS
- [ ] **Step 5: 커밋 (요청 시)** — `feat(engine): 경험치·레벨·의지 보너스, 저장 v2`

---

### Task 2: 사건 흐름 — 사건이 끝난 뒤, 레벨업 화면, 갈림길

**Files:**
- Modify: `src/engine/run.js`, `src/engine/combat.js`(승리·도망 뒤 `advance` → `endEvent` 경로만), `src/engine/story.js`(`lines.json` 읽기·검사, 사건 `hint` 검사)
- Create: `data/lines.json`, `tests/fixtures/story-min/lines.json`
- Test: `tests/engine/flow.test.js`; 기존 테스트 고침: `tests/engine/run-start.test.js`, `run-choose.test.js`, `ending.test.js`, `records.test.js`, `combat.test.js`, `story-data.test.js`, `tests/renderer/app.test.js`, `tests/e2e/app.test.mjs`(실행하지 않음)

**Interfaces:**
- Consumes: Task 1의 `gainXp`, `levelUp`, `canRaise`, `CHECK_XP_PER_FLOOR`.
- Produces (`run.js`):
  - `drawEvents(story, run, rng, n: 1|2) -> Event[]` — 서로 다른 후보 최대 n개(Global Constraints의 갈림길 규칙). `drawEvent(story, run, rng)`는 `drawEvents(…, 1)[0] ?? null`로 남긴다.
  - `startEvent(story, run, rng, eventId) -> Run` — `usedEvents`에 넣고 `at = { event, step: start }`, 시작 글을 `gm`으로. (Task 5가 여기서 변주를 고른다.)
  - `offerFork(story, run, rng) -> Run` — 후보 2개면 `at = { fork: { options: [id, id] } }`와 `lines.fork` 중 하나를 `gm`으로, 1개면 바로 `startEvent`.
  - `endEvent(story, run, rng) -> Run` — `eventsOnFloor + 1` 뒤 `proceed`.
  - `proceed(story, run, rng) -> Run` — ① 층 4번째이고 5층이면 `endRun(…, 'escape')` ② `pendingLevels > 0`이면 레벨업 상태 ③ 층 4번째면 `descend`(Task 4가 여기 상점을 끼운다) ④ 아니면 `offerFork`.
  - `descend(story, run, rng) -> Run` — `floor + 1`, `eventsOnFloor = 0`, `sys` `— 지하 N층 —`, `offerFork`.
  - 레벨업 상태: `at = { levelUp: true }`, `sys` `— 레벨 N —`(N = 오를 레벨), `gm` = `lines.levelUp` 중 하나 + ` 최대 체력 +3. 무엇을 기를까?`. 올릴 수 있는 능력치가 하나도 없으면 그 자리에서 `levelUp(run, null)` 하고 `proceed`.
  - `advance`의 `next: null`과 전투의 승리·도망 뒤 처리는 모두 `endEvent`를 거친다.
  - 판정 성공마다 `gainXp(run, CHECK_XP_PER_FLOOR × floor)`.
  - `beginDescent`는 `sys` `— 지하 1층 —` 뒤 `offerFork`.
  - View: 갈림길 `place = '갈림길'`, 선택지 = 후보마다 `hint ?? title`. 레벨업 `place = ''`, 선택지 = 올릴 수 있는 능력치마다 `{ label: '힘 +1', note: '지금 +3' }`(능력치 순서 힘·민첩·감지·의지), 상한인 능력치는 `locked`에 `{ label: '힘 +1', note: '상한 +6' }`. 두 상태 모두 `0. 가방 보기`가 붙고 `useBlock`은 회복 아이템을 허용한다.
  - `resumeRun`: `at.fork`는 두 사건이 모두 있어야, `at.levelUp`은 `pendingLevels > 0`이어야 받아들인다.
- Produces (`story.js`): `loadStory`가 `lines.json`을 `story.lines`(없으면 `{ fork: [], levelUp: [] }`)로 읽는다. 검사: `fork`·`levelUp` 각각 1개 이상, 글 검사(템플릿 변수). 사건 `hint`는 있으면 비지 않은 문자열이고 `{`가 없어야 한다.

- [ ] **Step 1: 실패하는 테스트**

```js
// tests/engine/flow.test.js
test('class pick lands on a fork between two different events', () => {
  const r = beginDescent(story, fresh(), 'sellsword');
  assert.equal(r.at.fork.options.length, 2);
  assert.notEqual(r.at.fork.options[0], r.at.fork.options[1]);
  assert.deepEqual(viewOf(story, r).choices.map(c => c.id), ['1', '2', '0']);
  assert.equal(viewOf(story, r).header.place, '갈림길');
});
test('a fork choice starts that event, and the fork does not count as an event', () => {});
test('only one candidate means no fork', () => {});
test('floor 5 last slot forks between two exit events', () => {});
test('event end with enough xp opens the level-up screen before the next fork', () => {});
test('level-up choice applies and continues to the fork; two levels ask twice', () => {});
test('capped stats are listed as locked with 상한 +6', () => {});
test('a level-up with nothing to choose continues on its own', () => {});
test('escape at the end of floor 5 skips a pending level-up', () => {
  const r = { ...inEvent('f5-last-stair', { floor: 5, eventsOnFloor: 3 }), pendingLevels: 1 };
  const out = choose(story, r, '1');
  assert.equal(out.ended.end, 'escape');
});
test('fork and level-up states survive a save round trip', () => {
  for (const r of [forkRun, levelUpRun]) assert.deepEqual(resumeRun(story, JSON.parse(JSON.stringify(r))), r);
});
test('a successful check gives xp by floor', () => {});
test('the bag popup can use a potion at a fork and at a level-up', () => {});
```
기존 테스트 중 "직업을 고르면 첫 사건에 들어간다"를 전제한 것(`run-start.test.js`의 descend 계열, `run-choose.test.js`의 `afterPick`, `ending.test.js`·`records.test.js`의 `run()`, 렌더러·e2e의 "1(용병) → 1(맞선다)")은 갈림길을 한 번 고르거나 `at`을 직접 넣도록 고친다. 렌더러 테스트의 시드 8 전투 경로는 갈림길에서 '굴쥐 떼' 쪽을 고르도록 바꾼다.

- [ ] **Step 2: 실패 확인 (허락 시)** — `node --test tests/engine/flow.test.js` → FAIL
- [ ] **Step 3: 구현** — 레벨업 문장·갈림길 문장은 `restoreRng(run.rng)`로 고르고 상태를 저장한다(다시 열어도 같은 문장).
- [ ] **Step 4: 통과 확인 (허락 시)** — `npm test` 전체 → PASS. `npm run validate` → 출력 없음(`data/lines.json` 포함).
- [ ] **Step 5: 커밋 (요청 시)** — `feat(engine): 갈림길과 레벨업 화면`

---

### Task 3: 전투 — 첫 턴 감지, 방어구, 쓰러뜨릴 때 경험치·금화

**Files:**
- Modify: `src/engine/combat.js`, `src/engine/run.js`(`sheetOf`), `src/engine/story.js`(적 `xp`·`gold`, 아이템 `armor` 검사), `tests/fixtures/story-min/items.json`·`enemies.json`
- Test: `tests/engine/combat.test.js`

**Interfaces:**
- Consumes: Task 1 `gainXp`; Task 2 `endEvent`.
- Produces:
  - 전투 상태에 `firstTurn: true`(시작 때). 공격·방어·도망·아이템 사용 한 번이 지나면 false. 아이템 메뉴 열기·돌아가기는 바꾸지 않는다.
  - `attackOf`의 보정 = 무기 능력치 보정 + (`firstTurn` 이고 무기 능력치가 `per`가 아니면 감지 보정). 공격 선택지의 확률도 같은 값으로 보인다.
  - `bestArmor(story, run) -> Item | null` (run.js에서 내보냄) — 가방의 `kind: 'armor'` 중 `armor` 최대.
  - 적의 공격이 맞으면 피해 = `max(1, attack.damage - (bestArmor?.armor ?? 0))`. 반격·사건 효과에는 적용하지 않는다.
  - 적을 쓰러뜨리면(공격이든 반격이든 한 곳에서): `gm` `<적>이/가 쓰러졌다.`, `sys` `경험치 +X · 금화 +Y`, `gainXp`, 금화 더하기, 그다음 `then` 단계 또는 `endEvent`.
  - `sheetOf`: 방어구에 `note: '받는 피해 -N'`, 착용 중인 방어구도 `using: true`.
  - 검사: 적마다 `xp`·`gold` 정수 ≥ 0 필수. `kind: 'armor'`는 `armor` 정수 1~3 필수.

- [ ] **Step 1: 실패하는 테스트** — `perception joins the first attack only, and not twice for a perception weapon`, `the first-turn bonus ends after one turn but not after opening the item menu`, `armor cuts enemy damage to a minimum of 1`, `armor does not soften event damage or my counter`, `a kill by attack or by counter gives the enemy xp and gold once`, `the sheet marks the worn armor`
- [ ] **Step 2: 실패 확인 (허락 시)** — `node --test tests/engine/combat.test.js`
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인 (허락 시)** — `npm test`, `npm run validate`(실제 적에 `xp`·`gold`가 없어 실패한다면, 이 Task에서 실제 `data/enemies.json`에 임시 값 `xp: 층×3`, `gold: 층×2`를 넣는다. 수치는 Task 8에서 맞춘다.)
- [ ] **Step 5: 커밋 (요청 시)** — `feat(engine): 감지 첫 공격, 방어구, 처치 보상`

---

### Task 4: 상점

**Files:**
- Create: `src/engine/shop.js`, `data/merchants.json`(임시 상인 1명, Task 7에서 채움), `tests/fixtures/story-min/merchants.json`
- Modify: `src/engine/run.js`(`proceed`에 상점, `viewOf`·`choose`·`resumeRun`·`useBlock`), `src/engine/story.js`(merchants 읽기·검사, `price`·`shop` 검사), `tests/fixtures/story-min/items.json`(가격·상점 범위·방어구 몇 개)
- Test: `tests/engine/shop.test.js`

**Interfaces:**
- Consumes: Task 2 `proceed`, `descend`.
- Produces (`shop.js`, `run.js`를 함수 안에서 늦게 require한다):
  - `SHOP_STOCK = 4`, `SHOP_STOCK_MIN = 3`, `PER_DISCOUNT = 0.05`, `MAX_DISCOUNT = 0.3`
  - `buyPrice(story, run, itemId) -> number` — `ceil(price × (1 - min(MAX_DISCOUNT, PER_DISCOUNT × max(0, per))))`
  - `sellPrice(story, itemId) -> number` — `floor(price / 2)`
  - `stockFor(story, merchant, floor) -> Item[]` — `kinds`에 들고 `shop` 범위에 `floor`가 든 아이템
  - `openShop(story, run, rng) -> Run` — 상인을 고르고(이번 판에 아직 안 나온 상인 우선) 진열 `min(SHOP_STOCK, 후보 수)`개를 서로 다르게 고른다. `at = { shop: { merchant, stock: [itemId…], selling: false } }`, `sys` `— 계단참 —`, `gm` 상인 `text`. 판에 `merchantsMet: []`를 더해 기록한다.
  - `shopView(story, run) -> { choices, locked }` — 사는 화면: 진열품마다 `{ label: 이름, note: 'N닢 · 효과' }`(효과는 가방 팝업의 note와 같은 글), 살 수 없으면 `locked`(`금화 N 필요` 또는 `가방이 가득하다`), 그다음 `판다`(팔 물건이 있을 때), `떠난다`. 파는 화면: 가방 물건마다 `{ label: '판다: 이름', note: 'N닢' }`, `돌아간다`.
  - `shopChoose(story, run, n) -> Run` — 사기: 금화 빼고 가방에 넣고 진열에서 빼기, `me` 이름, `sys` `<이름>을/를 샀다. 금화 -N`. 팔기: 가방에서 빼고 금화 더하기, `sys` `<이름>을/를 팔았다. 금화 +N`. 떠나기: `me` `떠난다`, `descend`.
  - `proceed` ③: 1~4층의 네 번째 사건 뒤에는 `openShop`(떠날 때 `descend`).
  - View: 상점 `place = '계단참'`, `view.gold` = 현재 금화(상점 밖에서는 null).
  - `resumeRun`: 상인과 진열 아이템이 모두 있어야 받아들인다.
  - 검사: 주제 아이템이 아닌 모든 아이템에 `price` 정수 ≥ 1. `shop`은 `[from, to]`, 2 ≤ from ≤ to ≤ 5. 상인 id 중복 없음, `kinds`는 알려진 종류(`weapon`·`armor`·`consumable`·`key`), 글 검사, 그리고 상인마다 들어갈 층 2~5 각각에 진열 후보가 `SHOP_STOCK_MIN` 이상.

- [ ] **Step 1: 실패하는 테스트** — `the fourth event of floors 1-4 opens a shop; floor 5 does not`, `prices use the perception discount up to 30 percent and sell for half`, `buying moves gold and the item, and removes it from the stock`, `full bag locks buying until something is sold`, `not enough gold is shown as locked with the amount`, `leaving the shop goes down a floor and offers a fork`, `shop stock survives a save round trip`, `the bag popup can use a potion in the shop`, `the theme item is never offered for sale`
- [ ] **Step 2: 실패 확인 (허락 시)** — `node --test tests/engine/shop.test.js`
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인 (허락 시)** — `npm test`, `npm run validate`(실제 아이템에 값이 없으면 이 Task에서 임시 값과 상점 범위를 넣어 통과시킨다. 수치는 Task 7·8에서.)
- [ ] **Step 5: 커밋 (요청 시)** — `feat(engine): 계단참 상점`

---

### Task 5: 사건 변주

**Files:**
- Create: `src/engine/variant.js`
- Modify: `src/engine/run.js`(`startEvent`에서 고르기, `$foe`·`$item`·`$gold` 풀기, `varsOf`의 `변주`, `resumeRun`), `src/engine/korean.js`(`TEMPLATE_VARS`에 `변주`, 대체어 `''`), `src/engine/story.js`(변주 검사), `tests/fixtures/story-min/events/min.json`(변주가 있는 사건 하나)
- Test: `tests/engine/variant.test.js`

**Interfaces:**
- Consumes: Task 2 `startEvent`.
- Produces (`variant.js`):
  - `pickVariant(event, rng) -> string | null` — 변주가 있으면 가중치(`weight`, 기본 1)로 하나의 id, 없으면 null.
  - `variantOf(story, run) -> Variant | null` — `run.variant = { event, id }`가 지금 사건의 것이면 그 변주.
  - `resolve(story, run, value) -> value` — `'$foe'`·`'$item'`·`'$gold'`는 지금 변주의 `foe`·`item`·`gold`로, 그 밖에는 그대로.
  - `run.js`: `startEvent`가 `run.variant`를 정한다. 효과의 `addItem`·`gold`, `next.combat`을 쓰기 전에 `resolve`. `varsOf`에 `'변주'` = 변주의 `phrase`(없으면 '').
  - `resumeRun`: `run.variant`가 있으면 그 사건과 그 id의 변주가 있어야 한다.
  - 검사: 사건 안 변주 id 중복 없음; `foe`는 있는 적, `item`은 있는 주제 아닌 아이템, `gold`는 정수 ≥ 0; 사건이 `$foe`·`$item`·`$gold`·`{변주}`를 쓰면 변주가 있어야 하고 모든 변주가 그 키(`foe`·`item`·`gold`·`phrase`)를 가져야 한다; 변주 없는 사건은 `$…`·`{변주}`를 쓸 수 없다.

- [ ] **Step 1: 실패하는 테스트** — `an event with variants picks one at start and keeps it`, `$foe, $item and $gold resolve to the chosen variant`, `{변주} fills with the phrase and is empty outside variant events`, `a save pointing at a removed variant starts a new run`, `the validator checks every variant and every use`
- [ ] **Step 2: 실패 확인 (허락 시)** — `node --test tests/engine/variant.test.js`
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인 (허락 시)** — `npm test`, `npm run validate`
- [ ] **Step 5: 커밋 (요청 시)** — `feat(engine): 사건 변주`

---

### Task 6: 화면 — 가방 팝업, 상점 금화, 새 상태의 화면 테스트

**Files:**
- Modify: `renderer/app.js`, `renderer/style.css`, `src/engine/run.js`(`sheetOf`)
- Test: `tests/renderer/app.test.js`, `tests/engine/run-choose.test.js`(`sheet lists …` 기대값에 새 필드)

**Interfaces:**
- Consumes: Task 1 `XP_TO_NEXT`, 방어구 `using`·`note`(Task 3), `view.gold`(Task 4), 갈림길·레벨업·상점 선택지(Task 2·4).
- Produces: `sheetOf`에 `level`, `xp`, `xpToNext`(= `XP_TO_NEXT[level]`)를 더한다. 가방 팝업 직업 줄 아래에 `레벨 N · 경험치 X/Y`(Y = `xpToNext`). 상점에 있을 때 선택지 영역 오른쪽 아래에 `금화 N`(`.gold`). 그 밖의 화면은 기존 선택지·잠긴 선택지·덧붙임 그리기로 그대로 보인다.

- [ ] **Step 1: 실패하는 테스트 (jsdom)** — `the class pick leads to a fork and a number picks a path`, `a level-up screen lists stats with their current value and locks capped ones`, `the shop lists prices, shows gold at the bottom right, and locks what cannot be bought`, `the bag popup shows level, xp and the worn armor`
- [ ] **Step 2: 실패 확인 (허락 시)** — `node --test tests/renderer/app.test.js`
- [ ] **Step 3: 구현** — 색은 B3 팔레트 안에서(`#b8954f` 금색 계열을 금화에).
- [ ] **Step 4: 통과 확인 (허락 시)** — `npm test`
- [ ] **Step 5: 커밋 (요청 시)** — `feat(ui): 레벨·방어구·상점 금화 표시`

---

### Task 7: 실제 데이터 — 값, 방어구, 상인, 문장, 변주 시범

**Files:**
- Modify: `data/items.json`, `data/enemies.json`, `data/merchants.json`, `data/lines.json`, `data/events/*.json`(변주 시범 3개, `hint` 몇 개)
- Test: `tests/engine/story-data.test.js`

**Interfaces:**
- Consumes: Task 3~5의 데이터 형식과 검사.
- Produces:
  - 방어구 6개 이상: 받는 피해 -1(들어갈 층 2~3), -2(3~4), -3(4~5)에 각 2개 이상.
  - 상점용 무기·회복 아이템을 더해, 상인마다 들어갈 층 2~5 각각에 진열 후보 3개 이상.
  - 모든 일반 아이템에 값. 값의 기준: 그 층 등급의 "쓸 만한 물건"이 계단참 하나에서 모을 금화 정도(Task 8에서 조정).
  - 상인 3~4명(이름·등장 문장·종류). 1차 이야기 규칙을 지킨다.
  - `lines.json`: 갈림길 문장 6개 이상, 레벨업 문장 6개 이상.
  - 기존 사건 3개에 변주 2~3개씩(서로 다른 적·보상·구절). 사건 글은 `{변주}` 자리만 바꾼다.

- [ ] **Step 1: 실패하는 분량 테스트** — `story-data.test.js`에 `armor tiers`, `every merchant can stock three items for floors 2 to 5`, `lines have at least six fork and six level-up sentences`, `three events carry two or more variants`
- [ ] **Step 2: 실패 확인 (허락 시)** — `node --test tests/engine/story-data.test.js`
- [ ] **Step 3: 작성**
- [ ] **Step 4: 통과 확인 (허락 시)** — `npm test`, `npm run validate` → 출력 없음
- [ ] **Step 5: 커밋 (요청 시)** — `content: 값·방어구·상인·문장·변주 시범`

---

### Task 8: 밸런스 — 시뮬레이션과 수치 맞추기

**Files:**
- Create: `scripts/simulate.js`
- Modify: `src/engine/growth.js`(`XP_TO_NEXT`, `CHECK_XP_PER_FLOOR`), `data/enemies.json`, `data/items.json`(값), `data/events/*.json`(판정 목표값, 금화 보상, 금화 조건), `data/classes.json`(필요하면 체력)
- Test: `tests/engine/story-data.test.js`(마지막 단계의 무작위 플레이 테스트가 여전히 통과해야 한다)

**Interfaces:**
- Produces: `node scripts/simulate.js [판 수]` — 직업마다, 주력 능력치(직업의 가장 높은 능력치)를 정해 레벨업 때마다 그것을 올리고, 사건에서는 성공률이 가장 높은 선택지를, 전투에서는 공격(체력이 1/3 아래면 회복 아이템)을, 상점에서는 무기·방어구를 먼저 사는 "주력 플레이"로 시드를 바꿔 가며 돌린다. 출력:
  - 층별: 도착 판 비율, 평균 레벨, 주력/비주력 판정 성공률 평균, 계단참 도착 때 평균 금화와 그 층 쓸 만한 물건 값.
  - 5층 전투 생존률(체력 가득에서 시작한 5층 전투만 따로), 5층 탈출률.
- 합격 기준(설계 5.12): 5.9 표의 성공률이 ±5%p 안, 5층 전투 생존 80% 이상, 계단참마다 평균 금화 ≥ 그 층 쓸 만한 물건 하나 값.
- 조정 방법: 기존 사건의 금화 보상과 금화 조건은 같은 배율로 일괄 조정한 뒤 어색한 곳만 손본다. 적의 체력·방어·피해, 판정 목표값은 자유롭게 다시 매긴다(글은 바꾸지 않는다). `requires.gold`가 실제 금화 지출보다 작아지지 않게 한다(데이터 테스트가 막는다).

- [ ] **Step 1: 시뮬레이션 스크립트 작성** — 엔진 함수(`startRun`·`viewOf`·`choose`·`useItem`)만 써서 앱 없이 돈다.
- [ ] **Step 2: 처음 결과 기록 (허락 시)** — `node scripts/simulate.js 300` 출력을 보고서에 붙인다.
- [ ] **Step 3: 수치 조정** — 합격 기준에 들 때까지. 바꾼 값과 이유를 보고서에 적는다.
- [ ] **Step 4: 확인 (허락 시)** — `node scripts/simulate.js 300` 합격, `npm test` PASS, `npm run validate` 출력 없음.
- [ ] **Step 5: 커밋 (요청 시)** — `balance: 2차 성장 곡선에 맞춘 수치`
