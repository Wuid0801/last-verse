# 마지막 문장 — 100층 3단계(6~7구역) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 51~70층(6·7구역)을 연다. 길 6개(구역마다 3개, 길마다 사건 12개), 문 사건, 적과 문지기, 장비 한 단계, 주제 사건, 깊은 층 후일담 줄을 넣고, 수치를 맞춘다.

**Architecture:** 엔진은 바꾸지 않는다. 1단계 구조상 데이터에 6·7구역 길이 생기면 맨 밑이 7구역이 되고, 5구역 문에서 `내려간다`가 열린다. 그래서 이 단계는 데이터와 그 데이터 테스트, 균형 조정뿐이다.

**Tech Stack:** JSON 데이터, `node --test`, `scripts/simulate.js`.

**Spec:** `docs/superpowers/specs/2026-11-30-last-verse-100-floors-design.md` 5.8 3단계 행. 5.3 성장 곡선도 이어 간다.

## Global Constraints
- **테스트와 검증은 마지막 작업(Task 9)에서 한 번만 돌린다(사용자 규칙).**
  - Task 1~8은 데이터를 쓰고 `node -e "require(…)"`로 JSON이 읽히는지만 확인한다.
  - 작업 중간에는 데이터 검사가 실패해도 된다. 예를 들어 길은 있는데 사건이 아직 없는 경우다.
  - e2e는 돌리지 않는다.
- **커밋:** 사용자 요청 때만 하고, Co-Authored-By 줄은 넣지 않는다. push는 사용자가 한다.
- **엔진 코드는 바꾸지 않는다.** 바꿔야 할 것 같으면 NEEDS_CONTEXT로 멈춘다.
- **구역과 길:**

| 구역 | 층 | 분위기 | 길 id (이름) |
|---|---|---|---|
| 6 | 51~60 | 잊힌 왕국의 밑바닥, 굳은 신앙과 잠든 군대 | `salt-cathedral`(소금 성당), `sleeping-barracks`(잠든 병영), `hanging-orchard`(매달린 과수원) |
| 7 | 61~70 | 빛 없는 바다와 불탄 이름들, 비어 있는 왕좌 | `starless-shore`(별 없는 기슭), `ash-archive`(재의 서고), `hollow-throne-road`(빈 왕좌의 길) |

- **길마다:** 일반 사건 12개(`path` 그 길, `zones` 그 구역), 사건 id 접두는 `f6-`·`f7-`다.
- **판정 목표값:** 6구역 15~17, 7구역 16~18. 사건의 80% 이상에 판정이 있고, 25% 이상에 싸움이 있다. 지금 데이터 테스트의 비율과 같다.
- **적:**
  - 6구역 5마리: 체력 22~34, 방어 13~17, 공격 목표 14~17, 피해 7~9, 경험치 22, 금화 11.
  - 7구역 5마리: 체력 25~38, 방어 14~18, 공격 목표 15~18, 피해 8~10, 경험치 25, 금화 12.
  - 특징은 1~2개이고, 기존 `data/traits.json`의 것을 쓴다.
  - 문지기는 6·7구역에 하나씩이고 `noFlee: true`다. 수치는 그 구역의 위쪽 끝이고 방어는 +1이다. 경험치·금화는 그 구역 적의 1.5배다.
  - 이 수치는 출발점이다. Task 9가 시뮬레이션으로 조정한다.
- **문 사건:** 6·7구역에 하나씩, `data/events/gate.json`에 더한다. 그 구역 길에서 세우는 표지로 싸우지 않고 지나는 선택지를 하나 둔다. 글은 "여기가 맨 밑"이라고 말하지 않는다(4단계에서 더 깊어진다).
- **5구역 문 글:** `data/events/exit.json`의 문 사건 4개가 "더 내려갈 곳이 없다"처럼 맨 밑이라고 말하는 곳을 고친다. 아래로 이어지는 계단이 있다는 글로 바꾸고, 선택지와 효과는 그대로 둔다.
- **장비 한 단계:**
  - 새 무기 3개: 피해 5, 상점 `[6, 7]`. 힘·민첩·감지 무기 하나씩이고 `verb`가 있다.
  - 새 소모품 2개: 상점 `[6, 7]`.
  - 방어구는 상한(3) 때문에 새로 만들지 않는다. `black-scale`·`warden-mantle`의 상점 범위를 `[4, 7]`로 늘린다.
  - `antidote`, `bandage`, 열쇠 5종, `white-honey`의 상점 범위 끝을 7로 늘린다. 상인마다 구역 2~7에서 진열 후보가 3개 이상이어야 한다.
- **표석 표:** `data/waypoints.json`에 `gate` 50과 60 줄을 더한다. 처음 값은 50 → 레벨 6, 금화 28; 60 → 레벨 7, 금화 30이다. Task 9가 조정한다.
- **글:** 한국어로, 짧고 담백하게, 어둡고 신화적으로 쓴다. 남의 작품을 가져오지 않는다. 템플릿 변수는 지금 사건이 쓰는 것만 쓴다.

## Review Focus
1. **5구역 문에서 내려감:** 이제 50층 문에서 `내려간다`가 나오고, 문 너머 상인 뒤 51층 갈림길로 간다. 6구역 진열이 빈 상점이 되지 않는다. → Task 9 `floor 50 gate leads down to zone 6`
2. **7구역이 맨 밑:** 70층 문에서는 `올라간다`만 나오고, 표석 60에서 시작할 수 있다. → Task 9 `zone 7 is the bottom for now`
3. **표지의 짝:** 6·7구역 문을 우회하는 표지는 같은 구역 길 사건이 세운다. 사건이 요구하는 표지는 모두 어딘가에서 세워진다. → Task 9 데이터 테스트
4. **후일담 깊이:** 51~70층에서 죽거나 귀환한 판에 그 깊이에 맞는 `그날` 줄이 나온다. 50층까지의 줄이 51층 이후에 잘못 나오지 않는다. → Task 8, 검증은 Task 9
5. **주제 물건이 깊은 곳에서도 이어짐:** 6·7구역에서도 주제 사건을 만날 수 있다. → Task 9 시뮬레이션 수치

---

### Task 1: 뼈대 — 길, 적, 문지기, 장비, 표석, 5구역 문 글
**Files:** `data/paths.json`, `data/enemies.json`, `data/items.json`, `data/waypoints.json`, `data/events/exit.json`.
**Produces:**
- 길 6개: id, 이름, `zones`, `text`는 갈림길에 보이는 한 줄 냄새·소리 묘사다(지금 길과 같은 모양).
- 적 10마리와 문지기 2명: id는 영어 kebab-case, 이름은 한국어다. Task 2~7이 이 id를 쓴다. 보고서에 표로 남긴다(id, 이름, 구역, 수치, 특징).
- 위 장비와 상점 범위 변경, 표석 50·60 줄, 5구역 문 글 고침.
- [ ] Step 1: 데이터를 쓴다. 적 표와 길 표를 보고서에 넣는다.
- [ ] Step 2: 바꾼 JSON을 `node -e "require(…)"`로 읽어 본다.

### Task 2~7: 길 하나씩 — 사건 12개
- Task 2 `salt-cathedral`
- Task 3 `sleeping-barracks`
- Task 4 `hanging-orchard`, 그리고 6구역 문 사건
- Task 5 `starless-shore`
- Task 6 `ash-archive`
- Task 7 `hollow-throne-road`, 그리고 7구역 문 사건

**Files:** `data/events/path-<길 id>.json`(새 파일). Task 4·7은 `data/events/gate.json`도 바꾼다.
**Produces (길마다):**
- 사건 12개. 사건마다 단계 1~3개, 단계마다 선택지 2~4개이고, 그중 조건 없이 고를 수 있는 선택지가 하나 이상 있다.
- 판정·싸움 비율과 판정 목표값은 Global Constraints를 따른다.
- 싸움은 Task 1의 그 구역 적만 쓴다.
- 길마다 아래를 한 개 이상 둔다.
  - 표지를 세우는 선택지
  - 능력치 조건 선택지(`requires.stats`, 값 2~3)
  - 아이템을 주는 결과(지금 아이템 또는 Task 1의 새 장비)
- 표지를 세우는 선택지는 플레이어가 분명히 고르는 행동이다. 2단계 후일담 원칙과 같다.
- 지금 길 파일(`data/events/path-sunken-spire.json` 등)의 모양과 글맛을 따른다.
- [ ] Step 1: 사건을 쓴다. 보고서에 사건 id·제목·판정/싸움 여부를 표로 넣는다.
- [ ] Step 2: JSON이 읽히는지 확인한다.

### Task 8: 주제 사건과 깊은 층 후일담
**Files:** `data/events/theme-<주제>.json` 12개, `data/epilogues.json`.
**Produces:**
- 주제마다 6·7구역 사건 하나(`zones: [6, 7]`, `theme` 그 주제)를 둔다. 모두 12개다.
  - 지금 주제 사건처럼 그 물건으로 여는 선택지가 있다.
  - 물건을 잃을 수 있는 선택은 대가가 분명하다.
- 후일담 `그날` 줄을 깊이 51~70층 × 끝난 방식 3으로 넣는다(`minFloor: 51`, `maxFloor: 70`). 모두 3줄이다.
- [ ] Step 1: 쓴다.
- [ ] Step 2: JSON이 읽히는지 확인한다.

### Task 9: 한 번에 검증과 균형
**Files:**
- 데이터 테스트 `tests/engine/story-data.test.js`
- 검사·흐름 테스트 `tests/engine/flow.test.js`
- 균형을 위한 `data/enemies.json`·`data/waypoints.json`의 수치, 6·7구역 사건의 판정 목표값
- 실패를 고치는 데 필요한 파일

**Produces:**
- **데이터 테스트를 1~5구역에서 1~7구역으로 넓힌다:**
  - 구역마다 길 3개 이상, 문 사건 1개 이상
  - 판정·싸움 비율
  - 적 수치가 그 구역 범위 안에 있음
  - 새 무기에 `verb`가 있음
  - 상인 진열
- **흐름 테스트:** `floor 50 gate leads down to zone 6`, `zone 7 is the bottom for now`.
- [ ] Step 1: `npm test`와 `npm run validate`를 처음 돌린다. 실패는 원인을 찾아 고친다(데이터나 테스트). 각 실패의 원인과 고친 것을 보고한다.
- [ ] Step 2: `node scripts/simulate.js 1000`을 돌린다. 6·7구역이 아래 목표에 맞도록 6·7구역 적 수치, 판정 목표값, 표석 50·60 줄만 조정한다. 3회를 넘기지 않는다.
  - 구역 시작 평균 레벨: 5구역보다 0.5~1.0 높게
  - 주력 판정: 55~65%
  - 구역 생존: 80~90%(표석 시작 기준)
  - 구역당 선택: 20~30
  - 싸움 평균 턴: 12 이하
  - 4~5구역의 수치가 나빠지지 않음
- [ ] Step 3: 마지막으로 `npm test`, `npm run validate`가 통과한다. 설계 문서 5.8 표 아래에 "3단계 결과" 한 줄을 적는다.
