# 마지막 문장 — 스테이지(길) 17개와 사건 확장 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 길을 10개에서 17개로 늘리고(1~2층 4개, 3~5층 3개), 길마다 조건 없는 일반 사건을 12개 이상으로 채워 일반 사건을 약 210개로 만든다.

**Architecture:** 엔진은 바꾸지 않는다(이미 "그 층의 길 중 두 개"를 뽑는다). 새 사건은 길마다 파일 하나(`data/events/path-<길 id>.json`)에 쓰고, 새 적은 `data/enemies.json`, 새 길은 `data/paths.json`에 더한다. 설계 5.2의 사건 모양 기준은 `tests/engine/story-data.test.js`의 길별 테스트(`STAGE_PATHS`에 이름을 올린 길만 검사)로 묶음마다 확인하고, 밸런스는 보강한 `scripts/simulate.js`로 잰다.

**Tech Stack:** 데이터 JSON, Node(CommonJS) 엔진, `node --test`. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-19-last-verse-stages-design.md` (6장이 길마다 줄거리 목록이다)

## Global Constraints

- 브랜치 `v2-systems`의 지금 작업 트리(커밋 안 됨) 위에서 한다. 커밋은 사용자가 요청할 때만(`Co-Authored-By` 없음). push는 사용자가 한다.
- 묶음마다 `npm run validate`, `npm test`, 시뮬레이션을 돌려도 된다. 앱 창을 띄우는 `npm run test:e2e`는 돌리지 않는다.
- 엔진(`src/engine/*`), 렌더러, 저장 형식(`version` 3)은 바꾸지 않는다. 기존 길 id·사건 id·적 id는 바꾸거나 지우지 않는다.
- 이야기 글: 한국어, 짧고 담백하게, 어둡고 신화적, 다른 작품의 문장·인물·고유 명칭·세계관을 가져오지 않는다. 주제 물건(등불·작은 종·빈 책·검은 알·흰 깃털·모래시계·봉한 편지·나무 가면·손거울·구리 반지·씨앗·작은 신발)을 일반 사건의 중심 물건으로 쓰지 않는다.
- 기존 데이터 기준을 지킨다: 층별 목표값 1층 10~13, 2층 11~14, 3층 12~15, 4층 13~16, 5층 14~17. 선택지 2~4개에 누구나 고를 수 있는 것 하나. 짧은 글. 금화를 쓰는 선택지는 그만큼의 `requires.gold`. 글 속 금화 개수 = 실제 값. 능력치 조건 선택지는 문턱 2 또는 3. 선택지 글에 `{` 없음.
- 사건 id: `f<층>-<영어 낱말들>`(kebab-case), 기존과 겹치지 않게. 새 사건은 모두 `"weight": 1`, `"theme": null`, `"exit": false`, 길 하나(`"path"`), 층 하나.
- 새 아이템은 소모품·열쇠로 합계 5개 이하, `shop` 필드 없음. 새 무기·방어구 없음.
- 새 적의 수치는 아래 층별 범위 안(층 = 그 적을 쓰는 사건의 층). 경험치·금화는 층마다 고정.

| 층 | hp | defense | attack.dc | attack.damage | xp | gold |
|---|---|---|---|---|---|---|
| 1 | 4~8 | 9~12 | 10~12 | 2~4 | 7 | 6 |
| 2 | 9~12 | 10~13 | 11~13 | 2~3 | 10 | 9 |
| 3 | 14~19 | 10~13 | 11~14 | 4~5 | 13 | 12 |
| 4 | 20~24 | 12~14 | 12~15 | 5 | 16 | 15 |
| 5 | 18~30 | 12~16 | 12~16 | 5~7 | 19 | 18 |

- 하위 작업(사건 쓰기)은 Sonnet을 먼저 쓴다.

## Review Focus

1. **업데이트 전에 저장한 판** — 길 id·사건 id·적 id·아이템 id가 그대로라 하던 판이 이어진다. → Task 1 `existing ids are kept`
2. **늘 잠겨 보이는 선택지** — 아이템이 필요한 선택지는 그 층까지 얻을 방법(직업 시작 물건, 그 층까지의 상점, 그 층 이하의 사건)이 있다. → Task 1 길별 테스트의 `required items are obtainable by then`
3. **주제 사건이 거의 안 나오는 판** — 사건이 늘어도 판의 주제 사건을 1~2층, 4~5층에서 만나는 비율이 지금 ±5%p. → Task 19 시뮬레이션 기준
4. **어느 길이 갈림길에 거의 안 나옴 / 확실히 죽는 길** — 17개 길 모두 들어간 판이 있고, 같은 층 길끼리 사망률 차이 10%p 이하(목표). → Task 19 시뮬레이션 기준
5. **새 사건에서 주제 물건 이름이 나옴** — 일반 사건 글에 주제 물건 이름이 섞이지 않는다. → Task 1 길별 테스트의 `no theme object names`

---

## 묶음 절차 (Task 2~18이 모두 따른다)

한 Task = 길 하나. Task마다 표에 길 id, 층, 새 사건 수(최소), 새 적, 시뮬레이션 여부가 있다. 줄거리는 설계 6장의 그 길 항목이다.

- [ ] **B1: 실패하는 테스트** — `tests/engine/story-data.test.js`의 `STAGE_PATHS`에 그 길 id를 더한다. 새 길이면 `data/paths.json`에 설계 6장 끝 표의 이름·설명으로 한 줄을 더한다(`floors: [층]`).
- [ ] **B2: 실패 확인** — `node --test tests/engine/story-data.test.js` → `stage <길 id>` 테스트가 FAIL(사건 수 부족 등). 새 길이면 `every path can fill its floor…`도 FAIL할 수 있다(검사가 길에 사건 4개 미만을 잡음).
- [ ] **B3: 적·아이템** — 표의 새 적을 `data/enemies.json` 끝에 더한다(Global Constraints의 층별 범위, `id` kebab-case 영어, `name` 한국어). 새 아이템이 꼭 필요하면 `data/items.json`에(전체 5개 이하).
- [ ] **B4: 사건 쓰기** — `data/events/path-<길 id>.json`(배열)에 새 사건을 쓴다. 형식은 기존 사건과 같다: `{ id, title, floors: [층], path, weight: 1, theme: null, exit: false, start, steps: { <id>: { text, choices: [{ label, requires?, check?: { stat, dc }, outcome | success+failure: { text, effects: [...], next: null | '<step id>' | { combat: '<enemy id>', then: '<step id>' | null } } }] } }, variants? }`. 설계 6장의 그 길 줄거리를 모두 쓰고, 5.2 기준(길 전체로 세는 것 포함)이 맞도록 〔모양〕을 고칠 수 있다. 변주는 새 사건의 약 4분의 1에(형식은 `data/events/floor-1.json`의 `f1-crawling-dead`). 하위 작업에 맡길 때 주는 것: 설계 3장 글 규칙, 5.2, 6장의 그 층 소개와 그 길 항목, 이 계획의 Global Constraints, 기존 사건 두세 개(같은 층) 견본.
- [ ] **B5: 통과 확인** — `npm run validate` → 출력 없음. `npm test` → 모두 PASS.
- [ ] **B6: 읽어 보기** — 6장 줄거리가 다 들어갔는지(바꾼 것은 ledger에 `Ruling:`), 글이 그 길 분위기인지, 같은 층 다른 길 사건과 겹치는 장면이 없는지, 새 표시(`setFlag`)를 같은 사건 안에서만 읽는지(다른 사건이 받는 새 표시는 만들지 않는다 — 설계 5.2).
- [ ] **B7 (표에 "시뮬레이션"이 있는 Task만):** `node scripts/simulate.js 500` → v2 5.12 기준(주력 판정 목표 ±5%p, 계단참 금화 ≥ 쓸 만한 물건 값, 5층 전투 생존 가방 평균 ≥ 80%) 유지. 결과를 ledger에.

---

### Task 1: 도구 — 시뮬레이션 보강, 기준 id 목록, 길별 테스트

**Files:**
- Modify: `scripts/simulate.js`
- Create: `tests/engine/stage-baseline.json`
- Modify: `tests/engine/story-data.test.js`

**Interfaces:**
- Produces: `STAGE_PATHS`(배열, `story-data.test.js` 안) — 이름을 올린 길마다 `stage <id>` 테스트가 생긴다. `tests/engine/stage-baseline.json` = `{ events: [기존 일반 사건 id 73개], enemies: [기존 적 id 15개], items: [기존 아이템 id], paths: [기존 길 id 10개] }`(지금 데이터에서 한 번 만들고 다시 만들지 않는다).
- Produces: `node scripts/simulate.js N` 출력에 더해지는 네 덩어리: ① 길마다 `들어간 횟수 · 그 길에서 죽은 비율(5층은 탈출 사건에서의 죽음 제외)` ② `주제 사건을 만난 판: 1~2층 x% · 4~5층 y%`(그 판의 `run.theme`과 같은 주제 사건이 시작된 판의 비율) ③ `후속 사건이 나온 판 z%`(사건에 `requires`가 붙은 일반 사건이 하나라도 시작된 판) ④ 5층 전투 생존을 5층에 닿은 판의 가방 최대 15개 평균과 최저로.

- [ ] **Step 1: 기준 id 목록 만들기** — 지금 `data/`를 `loadStory`로 읽어 위 형식으로 `stage-baseline.json`을 쓴다(일반 사건 = 주제·탈출이 아닌 사건 73개).

- [ ] **Step 2: 테스트 쓰기 (`story-data.test.js`)**
```js
const BASE = require('./stage-baseline.json');
const STAGE_PATHS = []; // 길 하나를 다 채울 때마다 그 길 id를 더한다(설계 5.1·5.2)

test('existing ids are kept', () => {
  for (const id of BASE.events) assert.ok(story.events.some(e => e.id === id), id);
  for (const id of BASE.enemies) assert.ok(story.enemies[id], id);
  for (const id of BASE.items) assert.ok(story.items[id], id);
  for (const id of BASE.paths) assert.ok(story.paths.some(p => p.id === id), id);
});

for (const pathId of STAGE_PATHS) test(`stage ${pathId}: shape rules (design 5.2)`, () => {
  const path = story.paths.find(p => p.id === pathId);
  assert.ok(path, 'path exists');
  const floor = path.floors[0];
  const evs = story.events.filter(e => e.path === pathId);
  const fresh = evs.filter(e => !BASE.events.includes(e.id));
  // 수와 모양 — 길 전체(기존 + 새)
  assert.ok(evs.filter(e => !e.requires).length >= 12, `plain ${evs.length}`);
  assert.ok(evs.some(e => Object.keys(e.steps).length >= 3), 'a 3-step event');
  assert.ok(evs.filter(e => choicesOf(e).some(c => c.check)).length >= 0.8 * evs.length, 'checks 80%+');
  assert.deepEqual([...new Set(evs.flatMap(e => choicesOf(e).filter(c => c.check).map(c => c.check.stat)))].sort(), [...STATS].sort());
  const fights = evs.filter(e => outcomesOf(e).some(o => o.next && o.next.combat)).length / evs.length;
  assert.ok(fights >= 0.25 && fights <= 0.35, `fights ${fights.toFixed(2)}`);
  assert.ok(evs.flatMap(choicesOf).filter(c => (c.requires?.gold || 0) > 0).length >= 2, 'gold-spending choices 2+');
  assert.ok(evs.filter(e => effectsOf(e, 'addItem').length).length >= 2, 'item-giving events 2+');
  assert.ok(evs.flatMap(choicesOf).some(c => (c.requires?.items || []).length), 'an item-requiring choice');
  // 새 사건만
  assert.ok(fresh.filter(e => Object.keys(e.steps).length >= 2).length >= 0.5 * fresh.length, 'new: half multi-step');
  const res = o => o && [o.effects, o.next]; // 글은 빼고 결과(효과·다음)만 비교한다
  for (const e of fresh) for (const s of Object.values(e.steps)) {
    const results = s.choices.map(c => JSON.stringify([c.check?.stat, res(c.outcome), res(c.success), res(c.failure)]));
    assert.equal(new Set(results).size, results.length, `${e.id}: every choice leads somewhere different`);
  }
  // Review Focus 5: no theme object names
  const THEME_NAMES = Object.values(story.items).filter(i => i.kind === 'theme').map(i => i.name);
  for (const e of fresh) for (const name of THEME_NAMES) assert.ok(!JSON.stringify(e).includes(name), `${e.id}: ${name}`);
  // Review Focus 2: required items are obtainable by then
  const obtainable = new Set([
    ...Object.values(story.classes).flatMap(c => c.items),
    ...Object.values(story.items).filter(i => i.shop && i.shop[0] <= floor).map(i => i.id),
    ...story.events.filter(e => e.floors.some(f => f <= floor)).flatMap(e => effectsOf(e, 'addItem')),
  ]);
  for (const c of evs.flatMap(choicesOf)) for (const id of c.requires?.items || []) assert.ok(obtainable.has(id), `${id} by floor ${floor}`);
  // 새 길은 자기 적이 하나 이상
  const foes = e => outcomesOf(e).filter(o => o.next && o.next.combat).map(o => o.next.combat);
  if (!BASE.paths.includes(pathId)) {
    const others = new Set(story.events.filter(e => e.path !== pathId).flatMap(foes));
    assert.ok(evs.flatMap(foes).some(id => !others.has(id)), 'an enemy of its own');
  }
});

test('new enemies stay inside their floor band', () => {
  const BAND = { 7: [4, 8, 9, 12, 10, 12, 2, 4], 10: [9, 12, 10, 13, 11, 13, 2, 3], 13: [14, 19, 10, 13, 11, 14, 4, 5], 16: [20, 24, 12, 14, 12, 15, 5, 5], 19: [18, 30, 12, 16, 12, 16, 5, 7] };
  const GOLD = { 7: 6, 10: 9, 13: 12, 16: 15, 19: 18 };
  for (const e of Object.values(story.enemies).filter(e => !BASE.enemies.includes(e.id))) {
    const b = BAND[e.xp];
    assert.ok(b, `${e.id}: xp must be 7/10/13/16/19`);
    assert.equal(e.gold, GOLD[e.xp], e.id);
    assert.ok(between(e.hp, b[0], b[1]) && between(e.defense, b[2], b[3]) && between(e.attack.dc, b[4], b[5]) && between(e.attack.damage, b[6], b[7]), e.id);
  }
});
```
(`choicesOf`·`outcomesOf`·`effectsOf`·`between`·`STATS`는 파일에 이미 있다. 새 `test`들은 그 정의들보다 아래에 둔다.)

그리고 기존 `every floor offers two paths with distinct names, ids and Korean text`에서 `assert.equal(paths.length, 2, …)`를 `assert.ok(paths.length >= 2, …)`로, `assert.notEqual(paths[0].name, paths[1].name)`을 `assert.equal(new Set(paths.map(p => p.name)).size, paths.length)`로 바꾼다(정확한 수는 Task 19).

- [ ] **Step 3: 실행** — `node --test tests/engine/story-data.test.js` → PASS(`STAGE_PATHS`가 비어 길별 테스트는 아직 없다). 확인용으로 `STAGE_PATHS = ['grave-lane']`로 잠깐 돌려 FAIL(`plain 7`)이 나는지 보고 되돌린다.

- [ ] **Step 4: `simulate.js` 보강** — Interfaces의 ①~④를 출력한다. 기존 출력 줄은 그대로 둔다(그 아래에 더한다). ④는 지금의 `bags[0]` 한 줄을 대신한다.

- [ ] **Step 5: 기준값 기록** — `node scripts/simulate.js 1000`을 돌려 ①~④와 기존 줄을 ledger에 "기준값(작업 전)"으로 적는다. Task 19가 ②·③을 이 값과 비교한다.

- [ ] **Step 6: 전체** — `npm test` → 모두 PASS.

---

### Task 2~18: 길 묶음

순서는 설계 5.5(매 판 지나는 1~2층 먼저). 각 Task는 묶음 절차 B1~B7을 따른다. "새 사건"은 설계 6장 그 길의 줄거리 수이며, 길 전체가 조건 없는 일반 사건 12개 이상이 되는 최소 수이기도 하다.

| Task | 길 id | 층 | 새/기존 길 | 새 사건(최소) | 새 적 (`id` 예시 — 이름은 6장) | 시뮬레이션 |
|---|---|---|---|---|---|---|
| 2 | `rain-culvert` | 1 | 새 | 12 | 거머리 떼 `leech-swarm`, 불어 터진 짐승 `bloated-beast` | |
| 3 | `root-hollow` | 1 | 새 | 12 | 뿌리 벌레 `root-grub`, 굴 파는 것 `burrower` | |
| 4 | `dead-market` | 2 | 새 | 12 | 빚쟁이 망령 `debt-shade`, 소매치기 무리 `cutpurse-gang` | |
| 5 | `kiln-row` | 2 | 새 | 12 | 흙 인형 `clay-doll`, 가마 불씨 `kiln-wisp` | |
| 6 | `grave-lane` | 1 | 기존 | 5 | — | |
| 7 | `dead-shaft` | 1 | 기존 | 6 | — | 시뮬레이션 (1층 완료) |
| 8 | `chain-hall` | 2 | 기존 | 5 | — | |
| 9 | `tallow-road` | 2 | 기존 | 7 | 심지 도둑 `wick-thief` | 시뮬레이션 (2층 완료) |
| 10 | `fungal-garden` | 3 | 새 | 12 | 정원지기 `garden-keeper`, 포자 덩굴 `spore-vine` | |
| 11 | `frost-hall` | 4 | 새 | 12 | 서리 시체 `frost-corpse`, 흰 늑대 `white-wolf` | |
| 12 | `sunken-spire` | 5 | 새 | 12 | 탑지기 `spire-warden`, 메아리 `echo` | |
| 13 | `mourning-gallery` | 3 | 기존 | 6 | — | |
| 14 | `stone-gut` | 3 | 기존 | 6 | 돌 깎는 것 `stone-carver` | 시뮬레이션 (3층 완료) |
| 15 | `drowned-way` | 4 | 기존 | 5 | 검은 물뱀 `black-eel` | |
| 16 | `rust-hunt` | 4 | 기존 | 4 | — | 시뮬레이션 (4층 완료) |
| 17 | `pale-pasture` | 5 | 기존 | 5 | 목자의 개 `shepherd-dog` | |
| 18 | `bone-court` | 5 | 기존 | 5 | 뼈 근위병 `bone-guard` | 시뮬레이션 (5층 완료) |

길마다 더 지킬 것:
- `mourning-gallery`(Task 13), `pale-pasture`(Task 17): 같은 층에서 사망률이 가장 높은 길이라(설계 6장) 새 사건의 싸움 비율을 낮게 잡는다. 길 전체 25% 하한은 지킨다.
- `dead-market`(Task 4): 저울 장수는 특정 아이템을 조건으로 하는 선택지 몇 개로 만든다(설계 6장).
- `frost-hall`(Task 11): 추위를 섬기는 사제의 "체온을 바친다"는 `hp` 음수 + `xp` 양수 효과로 만든다.

**Interfaces (Task 2~18 공통):**
- Consumes: Task 1의 `STAGE_PATHS`와 길별 테스트, `stage-baseline.json`.
- Produces: `data/events/path-<길 id>.json`, `data/enemies.json`의 새 적, (새 길) `data/paths.json`의 한 줄.

---

### Task 19: 마무리 — 길 수, 주제·후속 사건 빈도, 길별 위험도

**Files:**
- Modify: `tests/engine/story-data.test.js`, `data/events/theme-*.json`(`weight`만), 후속 사건의 앞 사건(`weight`만), 필요하면 기존 사건·적의 숫자
- Modify: `docs/superpowers/specs/2026-11-19-last-verse-stages-design.md`(결과 한 줄)

**Interfaces:**
- Consumes: Task 1의 시뮬레이션 출력 ①~④와 기준값, Task 2~18의 데이터.

- [ ] **Step 1: 실패하는 테스트**
```js
test('stage totals: 4/4/3/3/3 paths, all 17 checked, 205+ general events, variants, few new items', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(f => story.paths.filter(p => p.floors.includes(f)).length), [4, 4, 3, 3, 3]);
  assert.deepEqual([...STAGE_PATHS].sort(), story.paths.map(p => p.id).sort());
  assert.ok(story.events.filter(e => !e.theme && !e.exit).length >= 205);
  const fresh = story.events.filter(e => !e.theme && !e.exit && !BASE.events.includes(e.id));
  assert.ok(fresh.filter(e => (e.variants || []).length >= 2).length >= 30, 'variants on about a quarter of new events');
  const newItems = Object.values(story.items).filter(i => !BASE.items.includes(i.id));
  assert.ok(newItems.length <= 5 && newItems.every(i => !i.shop && ['consumable', 'key'].includes(i.kind)));
});
```
- [ ] **Step 2: 확인** — `node --test tests/engine/story-data.test.js` → 앞선 Task들이 다 끝났으면 PASS, 아니면 빠진 것이 FAIL로 보인다(빠진 것을 채운다).
- [ ] **Step 3: 후속 사건 앞 사건의 `weight`** — 사건에 붙은 `requires.flags`가 읽는 표시를 세우는 일반 사건(지금 7쌍)의 `weight`를 3으로 올린다.
- [ ] **Step 4: 시뮬레이션과 맞추기** — `node scripts/simulate.js 1000`. 기준:
  - v2 5.12(주력 판정 ±5%p, 계단참 금화, 5층 전투 생존 가방 평균 ≥ 80%).
  - ② 주제 사건을 만난 판의 비율(1~2층, 4~5층)이 Task 1 기준값 ±5%p. 아니면 `theme-*.json`의 `weight`를 올리거나 내린다(모든 주제 사건에 같은 값).
  - ① 17개 길 모두 들어간 횟수 > 0. 같은 층 길끼리 사망률 차이 10%p 이하(목표). 넘으면 새 사건을 고치거나 기존 사건·적의 숫자만(층별 범위 안) 고친다. 두 번 맞춰도 넘으면 숫자를 ledger와 최종 보고에 남기고 멈춘다.
  - ③ 후속 사건이 나온 판의 비율을 기준값과 함께 보고한다(유지 목표 아님).
- [ ] **Step 5: 전체** — `npm run validate` 출력 없음, `npm test` 모두 PASS.
- [ ] **Step 6: 설계 문서에 결과 한 줄** — 설계 1장 "지금" 아래에 "작업 뒤" 한 줄(길 17개, 일반 사건 수, 1층 사건 하나가 한 판에 나올 확률, 시뮬레이션 핵심 숫자).
