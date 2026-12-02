# 마지막 문장 — 100층 4단계(8~9구역) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 71~90층(8·9구역)을 연다. 3단계와 같은 모양으로 길 6개(구역마다 3개, 길마다 사건 12개), 문 사건, 적과 문지기, 장비 한 단계, 주제 사건, 깊은 층 후일담 줄을 넣고, 수치를 맞춘다.

**Architecture:** 엔진은 바꾸지 않는다. 데이터에 8·9구역 길이 생기면 맨 밑은 9구역이 되고, 70층 문에서 `내려간다`가 열린다.

**Tech Stack:** JSON 데이터, `node --test`, `scripts/simulate.js`.

**Spec:** `docs/superpowers/specs/2026-11-30-last-verse-100-floors-design.md` 5.8의 4단계 행. 3단계 계획 `docs/superpowers/plans/2026-12-01-last-verse-100-floors-stage3.md`과 같은 방식이다.

## Global Constraints
- **검증은 한 번만:** 테스트와 검증은 마지막 작업(Task 9)에서 한 번만 돌린다(사용자 규칙). Task 1~8은 `node -e "require(…)"`로 JSON이 읽히는지만 확인한다. e2e는 돌리지 않는다.
- **커밋:** 커밋은 사용자 요청 때만 하고 Co-Authored-By 줄은 넣지 않는다. push는 사용자 몫이다.
- **엔진:** 엔진 코드는 바꾸지 않는다.
- **동시 작업 규칙:**
  - 구현자는 자기 작업의 새 파일만 만든다.
  - 보조 스크립트는 작업 번호를 붙여 이름 짓는다(`gen-s4-task-N.js`).
  - 남이 만든 스크립트는 실행하지 않는다.
- **구역과 길:**

| 구역 | 층 | 분위기 | 길 id (이름) |
|---|---|---|---|
| 8 | 71~80 | 땅의 피와 침묵, 머리 없이 기도하는 자들 | `bleeding-vein`(피 흐르는 광맥), `still-pool`(고요한 못), `headless-abbey`(목 없는 수도원) |
| 9 | 81~90 | 돌에 그린 하늘, 잊힌 이름의 무덤, 왕좌로 오르는 마지막 계단 | `painted-sky`(그려진 하늘), `grave-of-names`(이름의 무덤), `last-stair`(마지막 계단) |

- **길마다 사건 12개:** `path`는 그 길, `zones`는 그 구역이다. 사건 id 접두는 `f8-<길 약칭>-`과 `f9-<길 약칭>-`이고, 표지 접두는 길 약칭이다(`vein-`, `pool-`, `abbey-`, `sky-`, `names-`, `stair-`).
- **길의 모양 (1~5구역 기준, 3단계보다 엄격):** 길마다 아래를 모두 둔다.
  - 판정이 있는 사건 80% 이상
  - 싸움이 있는 사건 25~40%
  - 세 단계짜리 사건 1개 이상
  - 여러 단계 사건이 절반 이상
  - 금화를 쓰는 선택지 1개 이상(`requires.gold`와 그만큼의 금화 효과)
  - 아이템이 필요한 선택지 1개 이상(`requires.items`)
  - 그 길에만 나오는 적 1마리 이상(Task 1의 적 표에서)
  - 표지를 세우는 선택지
  - 능력치 조건 선택지(`requires.stats` 2~3)
  - 아이템 보상
  - 단계마다 조건 없이 고를 수 있는 선택지 하나 이상
- **판정 목표값:** 8구역 16~18, 9구역 17~19. 주제 사건은 16~19.
- **적 (출발값):**
  - 8구역 5마리: 체력 22~27, 방어 14~16, 공격 목표 14~17, 피해 6~7, 경험치 28, 금화 13.
  - 9구역 5마리: 체력 24~29, 방어 15~17, 공격 목표 15~17, 피해 6~8, 경험치 31, 금화 14.
  - 특징은 1~2개이고, 기존 `data/traits.json`에서 고른다.
  - 길마다 그 길 전용 적이 하나 이상 되도록 6마리 이상을 길에 나눠 준다.
  - 문지기는 8·9구역에 하나씩이다. `noFlee: true`, 그 구역 수치의 위쪽 끝, 방어 +1, 경험치·금화는 1.5배(올림).
- **문 사건:**
  - 파일은 `data/events/gate-zone8.json`, `data/events/gate-zone9.json`(새 파일)이다.
  - 같은 구역 다른 길에서 세우는 표지로 우회할 수 있고, 판정 선택지와 문지기 싸움이 있다. 끝은 `next: null`이다.
  - 맨 밑이라고 말하지 않는다. 5단계에서 100층까지 이어진다.
- **장비:**
  - 새 무기 3개: 피해 6, 상점 `[8, 9]`, 힘·민첩·감지 하나씩, `verb`가 있다.
  - 새 소모품 2개: 상점 `[8, 9]`.
  - 방어구는 만들지 않는다. `black-scale`·`warden-mantle`의 상점 범위 끝을 9로 늘린다.
  - `antidote`, `bandage`, `white-honey`, 열쇠 5종의 상점 범위 끝을 9로 늘린다.
- **표석:** `data/waypoints.json`에 `gate` 70 → 레벨 8, 금화 32와 80 → 레벨 9, 금화 34를 넣는다. Task 9에서 조정한다.
- **글:** 한국어로, 짧고 담백하게, 어둡고 신화적으로 쓴다. 남의 작품을 가져오지 않는다.
  - 결과 글과 효과가 맞아야 한다. 받는다고 쓴 물건은 실제로 주고, 쓴다고 쓴 물건은 `removeItem`으로 없앤다.
  - 장면에 없는 것을 쓰는 선택지는 만들지 않는다.

## Review Focus
1. **70층 문에서 내려간다:** 70층 문 → 문 너머(진열 있음) → 71층 갈림길로 이어진다. → Task 9 `floor 70 gate leads down to zone 8`
2. **9구역이 맨 밑:** 90층 문에서는 `올라간다`만 나온다. 표석 70·80에서 시작할 수 있다. → Task 9 `zone 9 is the bottom for now`
3. **표지의 짝:** 문을 우회하는 표지는 같은 구역 길이 세운다. 요구되는 표지는 모두 어딘가에서 세워진다. → Task 9 데이터 테스트
4. **길 모양:** 8·9구역 길이 1~5구역 기준을 그대로 지킨다(3단계처럼 예외를 두지 않는다). → Task 9 데이터 테스트
5. **후일담 깊이:** 71~90층에서 끝난 판에 맞는 `그날` 줄이 나온다. → Task 8, 검증은 Task 9

---

### Task 1: 뼈대 — 길, 적, 문지기, 장비, 표석, 7구역 문 글 확인
**Files:** `data/paths.json`, `data/enemies.json`, `data/items.json`, `data/waypoints.json`.
**Produces:**
- 길 6개, 적 10마리 이상, 문지기 2명, 장비, 상점 범위, 표석 행.
- 보고서에 적 표를 남긴다(id, 이름, 구역, 수치, 특징, 그 적이 전용으로 나올 길).
- 7구역 문(`data/events/gate-zone7.json`)이 맨 밑이라고 말하는지 확인하고, 그렇다면 그 글만 고친다.
- [ ] Step 1: 데이터를 쓴다. 길 표와 적 표를 보고서에 넣는다.
- [ ] Step 2: 바꾼 JSON이 읽히는지 확인한다.

### Task 2~7: 길 하나씩 — 사건 12개
- Task 2 `bleeding-vein`, Task 3 `still-pool`, Task 4 `headless-abbey`와 8구역 문 사건(`gate-zone8.json`)
- Task 5 `painted-sky`, Task 6 `grave-of-names`, Task 7 `last-stair`와 9구역 문 사건(`gate-zone9.json`)

**Files:** `data/events/path-<길 id>.json`(새 파일). Task 4·7은 자기 문 파일도 만든다.
**Produces (길마다):**
- 사건 12개. Global Constraints의 "길의 모양"을 모두 지킨다.
- 싸움은 그 구역 적만 쓰고, Task 1 표에서 그 길 전용으로 정한 적을 반드시 쓴다.
- 지금 길 파일(`data/events/path-sunken-spire.json`, `path-ash-archive.json`)의 모양과 글맛을 따른다.
- [ ] Step 1: 사건을 쓴다. 보고서에 사건 표(id, 제목, 판정 목표값, 싸움 적, 세우는/쓰는 표지, 주는 아이템, 금화·아이템 조건)와 "길의 모양" 점검표를 넣는다.
- [ ] Step 2: JSON이 읽히는지 확인한다.

### Task 8: 주제 사건과 깊은 층 후일담
**Files:** `data/events/theme-<주제>.json` 12개, `data/epilogues.json`.
**Produces:**
- **주제 사건:** 주제마다 사건 하나(`zones`는 한 구역)를 넣는다. 3단계에서 6구역에 넣은 주제는 9구역에, 7구역에 넣은 주제는 8구역에 넣는다.
  - 8구역: seed, mirror, ring, egg, feather, hourglass
  - 9구역: lantern, letter, bell, book, mask, shoe
  - 장면은 그 구역의 장소에 두고, 싸움 적은 그 구역의 적이다.
  - 그 물건으로 여는 선택지가 있고, 물건을 잃는 선택은 대가가 분명하다.
  - 여러 줄 JSON으로 쓴다.
- **후일담:** `그날` 줄을 깊이 71~90층 × 끝난 방식 3으로 넣는다(`minFloor: 71`, `maxFloor: 90`). 모두 3줄이다.
- [ ] Step 1: 쓴다.
- [ ] Step 2: JSON이 읽히는지 확인한다.

### Task 9: 한 번에 검증과 균형
**Files:** `tests/engine/story-data.test.js`, `tests/engine/flow.test.js`, 균형을 위한 8·9구역 적 수치와 표석 70·80 행, 실패를 고치는 데 필요한 파일.
**Produces:**
- **데이터 테스트를 9구역까지 넓힌다:**
  - 8·9구역 길에는 1~5구역 기준을 그대로 적용한다(3단계의 6·7구역 최소값은 그대로 둔다).
  - 판정 목표값 표와 적 수치 범위를 넓힌다.
  - 후일담 줄 수 상한(지금 48)을 새 줄 수에 맞춰 올린다.
- **흐름 테스트:** `floor 70 gate leads down to zone 8`, `zone 9 is the bottom for now`.
- [ ] Step 1: `npm test`와 `npm run validate`를 처음 돌린다. 실패마다 원인을 찾아 고치고(데이터, 또는 옛 구역 수를 전제한 테스트), 원인과 고친 것을 보고한다. 단언을 약하게 만들어 통과시키지 않는다.
- [ ] Step 2: `node scripts/simulate.js 1000`으로 8·9구역 적 수치와 표석 70·80 행만 조정한다. 3회를 넘기지 않는다. 목표는 3단계와 같다.
  - 구역 시작 레벨이 앞 구역보다 0.5~1.0 높다.
  - 주력 판정 55~65%.
  - 구역 생존 80~90%.
  - 구역당 선택 20~30.
  - 싸움 평균 턴 12 이하.
  - 1~7구역 수치는 나빠지지 않는다.
- [ ] Step 3: 마지막으로 `npm test`, `npm run validate`가 통과한다. 설계 문서 5.8 표 아래에 "4단계 결과" 한 줄을 적는다.
