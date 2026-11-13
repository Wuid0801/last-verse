# 마지막 문장 (Last Verse) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 화면 위에 떠서 메신저처럼 판타지 던전 TRPG를 진행하고, 키 하나로 작업 표시줄로 숨는 Windows 위젯 게임 'Last Verse'를 만든다.

**Architecture:** 게임 규칙은 Electron 메인 프로세스에서 도는 순수 CommonJS 모듈(`src/engine/`)이고, 화면(`renderer/`)은 메인이 보내 준 '보기 모델(View)'만 그린다. 이야기는 `data/` 아래 JSON 파일이며 코드와 분리된다. 창 동작은 `stock-widget-v1/main.js`의 검증된 처리 방식을 옮겨 쓴다.

**Tech Stack:** Electron ^44.10.0, electron-store ^8.2.0(CommonJS), electron-builder ^26.18.1, playwright-core ^1.56.0(개발용, e2e), Node 내장 테스트 러너(`node --test`). 렌더러는 순수 HTML/CSS/JS(클래식 스크립트).

**Spec:** `docs/superpowers/specs/2026-11-11-last-verse-design.md`

## Global Constraints

- 프로젝트 루트: `C:\Users\혜성\Desktop\project\last-verse`. 앱 이름(작업 표시줄·창 제목·productName): `Last Verse`. appId: `com.wuid0801.last-verse`.
- 커밋: 사용자가 요청할 때만 한다(설계 3장). 사용자가 Task마다 커밋하라고 허락했을 때만 각 Task의 커밋 단계를 실행하고, 아니면 건너뛴다. 브랜치 `v1`에서만 하고 push는 하지 않는다. 커밋 메시지에 `Co-Authored-By` 줄을 넣지 않는다(사용자 선호).
- 주사위가 굴러가는 장면은 이번 범위 밖이다. 판정 계산(엔진)과 판정 줄 그리기(렌더러의 함수 하나)만 나눠 둔다.
- 창: 기본 340×520, 최소 280×380, `frame:false`, `transparent:true`, `alwaysOnTop:true` + `setAlwaysOnTop(true,'screen-saver')`, `hasShadow:false`, 평소 `skipTaskbar:true`, `contextIsolation:true`, `nodeIntegration:false`.
- 평소 불투명도 74%, 마우스를 올리면 100%.
- 숨기기 키: 창 안에서 `Esc`, 전역 `CommandOrControl+Alt+L`(같은 키로 다시 열기). 등록 실패 시 경고만 남긴다.
- 화면 공유·캡처 차단(`setContentProtection`) 기본 켬, 설정에서 끌 수 있음, 값은 저장.
- 소리·알림·작업 표시줄 깜빡임·애니메이션 없음. 숨기기/열기는 즉시.
- B3 색: 바탕 `#09090a`, 테두리 `#222024`, 기본 글자 `#cfc6b5`, 진행자 말풍선 바탕 `#151418`·글자 `#ddd3c0`·왼쪽 2px 선 `#7a6440`, 내 말풍선 바탕 `#0f0e11`·글자 `#b9b0a0`·오른쪽 2px 선 `#3f3a46`, 판정 줄 글자 `#b8954f`·테두리 `#2c2830`, 성공 막대 `#3f6b4d`·글자 `#86b493`, 실패 막대 `#8a3f3f`·글자 `#cc8585`. 글꼴 `"Batang","Noto Serif KR",Georgia,serif`.
- 규칙 상수: 층 수 `FLOORS = 5`, 층당 사건 수 `EVENTS_PER_FLOOR = 4`, 가방 `BAG_SIZE = 6`(주제 물건은 별도 칸). 판정 `d20 + 보정 ≥ 목표값`, 자연 1/20 특수 규칙 없음.
- 능력치 키와 이름: `str` 힘, `agi` 민첩, `per` 감지, `wil` 의지. 보정 범위 -1~+3.
- 이야기 글은 한국어. 짧고 담백하게, 어둡고 신화적인 분위기. 다른 작품·게임의 문장·캐릭터·고유 명칭·세계관을 가져오지 않는다(구조와 재미의 원리만 참고).

## Review Focus

1. **전투 도중 숨기고 앱을 껐다 켜기** — 같은 적, 같은 남은 체력, 같은 대화가 그대로 돌아와야 한다. (Task 9 e2e `resumes mid-combat after restart`)
2. **숨긴 뒤 단축키 대신 작업 표시줄 버튼을 눌러 열기** — 덮개가 걷히고 작업 표시줄 버튼이 다시 사라져야 한다. (Task 8 `restore event uncovers and hides taskbar button`, Task 9 e2e `taskbar restore uncovers`)
3. **오래된 선택지 번호가 들어오는 경우**(빠른 연타, 숨기는 중 입력) — 지금 선택지에 없는 id는 아무 일도 일으키지 않아야 한다. (Task 5 `ignores unknown choice id`)
4. **이야기 데이터를 고친 뒤 예전 저장 판을 여는 경우**(없는 사건 id 등) — 판은 새로 시작하되 기록은 그대로 남아야 한다. (Task 7 `resumeRun returns null for missing event`, Task 8 `records survive broken run file`)
5. **템플릿 변수가 비어 있는 경우**(무기 없음, 만난 적 없음) — '맨손', '어둠' 같은 대체어가 들어가고 `{무기}`가 그대로 보이면 안 된다. (Task 2 `fills missing vars with fallback`, Task 7 `ending without weapon`)

---

## File Structure

```
last-verse/
  package.json                 스크립트·의존성·빌드 설정
  main.js                      앱 수명주기, IPC 연결(얇게)
  preload.js                   렌더러에 노출할 api
  index.html                   화면 뼈대
  renderer/style.css           B3 스타일
  renderer/app.js              View 그리기, 키 입력, 덮개, 패널
  src/engine/rng.js            시드 고정 난수
  src/engine/check.js          판정·확률·판정 줄 문자열
  src/engine/korean.js         조사 처리·템플릿 채우기
  src/engine/story.js          이야기 읽기·검증
  src/engine/run.js            판 진행(시작·선택·층·보기 모델)
  src/engine/combat.js         전투 턴
  src/engine/ending.js         마지막 문장 고르기
  src/engine/records.js        기록·해금·판 마무리
  src/store.js                 electron-store 3개 파일(run/records/config)
  src/window.js                창 생성·숨기기·단축키·캡처 차단
  scripts/validate-story.js    이야기 검증 CLI
  data/classes.json  items.json  enemies.json  openings.json  endings.json
  data/events/*.json           사건(층별·주제별 파일)
  build/icon.svg  icon.ico  make-icon.cjs
  tests/engine/*.test.js       엔진 단위 테스트(node --test)
  tests/fixtures/story-min/    엔진 테스트용 작은 이야기
  tests/e2e/*.test.mjs         실제 앱 테스트(playwright-core)
  docs/manual-checks.md        자동화하지 못하는 확인 목록
```

## 이야기 데이터 형식 (모든 Task가 따른다)

```jsonc
// data/classes.json — 배열
{ "id": "sellsword", "name": "용병", "stats": { "str": 3, "agi": 1, "per": 0, "wil": 0 },
  "hp": 22, "items": ["short-sword", "potion"], "unlockAfterRuns": 0 }

// data/items.json — 배열. kind: "weapon" | "consumable" | "key" | "theme"
{ "id": "short-sword", "name": "짧은 검", "kind": "weapon", "damage": 1, "stat": "str" }
{ "id": "potion", "name": "물약", "kind": "consumable", "heal": 6 }
{ "id": "lantern", "name": "등불", "kind": "theme" }

// data/enemies.json — 배열
{ "id": "cave-rat", "name": "굴쥐 떼", "hp": 5, "defense": 10, "attack": { "dc": 11, "damage": 2 } }

// data/openings.json — 배열. 주제마다 하나 이상
{ "id": "lantern-1", "theme": "lantern", "themeItem": "lantern", "text": "등불 하나를 들고 계단을 내려갔다." }

// data/endings.json — 배열. end: "death" | "escape" | "giveup", kept: 주제 물건을 지켰는가
{ "theme": "lantern", "end": "death", "kept": true,
  "text": "등불은 지하 {층}층에서 꺼졌고, 내려간 발소리만 남았다." }

// data/events/*.json — 배열
{
  "id": "f1-rusty-door", "title": "녹슨 철문", "floors": [1, 2], "weight": 3,
  "theme": null,          // 주제 사건이면 "lantern" 등. 그 주제이고 주제 물건을 지닌 판에서만 뽑힌다
  "exit": false,          // true면 마지막 층(5층)의 마지막 사건으로만 쓰인다
  "requires": { "flags": [], "notFlags": [], "items": [], "stats": { "per": 2 }, "gold": 3 },   // 생략 가능. stats는 그 보정값 이상, gold는 그 금화 이상일 때만
  "start": "door",
  "steps": {
    "door": {
      "text": "녹슨 철문. 문틈으로 무언가 긁는 소리가 난다.",
      "choices": [
        { "label": "자물쇠를 딴다", "requires": { "items": ["lockpick"] },
          "check": { "stat": "agi", "dc": 12 },
          "success": { "text": "딸깍. 문이 열린다.", "effects": [{ "gold": 3 }], "next": "inside" },
          "failure": { "text": "핀이 부러진다.", "effects": [{ "removeItem": "lockpick" }], "next": null } },
        { "label": "물러선다",
          "outcome": { "text": "발소리를 죽이고 돌아선다.", "effects": [], "next": null } }
      ]
    },
    "inside": { "text": "...", "choices": [ /* ... */ ] }
  }
}
```

- `next`: 같은 사건의 step id(문자열), `null`(사건 끝), `{ "combat": "<enemyId>", "then": "<stepId>" | null }`, `{ "end": "escape" }`.
- `effects`(배열의 각 원소는 키 하나): `hp`(증감), `maxHp`(증감), `gold`(증감), `addItem`, `removeItem`, `setFlag`, `clearFlag`, `loseThemeItem: true`.
- 판정이 있는 선택지는 `success`와 `failure`, 없는 선택지는 `outcome`을 가진다.
- 글에 쓰는 변수: `{층}`, `{무기}`, `{마지막 적}`, `{주제 물건}`, `{금화}`. 조사가 붙으면 `{무기:을/를}`처럼 쓴다(쓸 수 있는 쌍: `은/는`, `이/가`, `을/를`, `와/과`, `으로/로`).

---

### Task 1: 프로젝트 뼈대, 난수, 판정

**Files:**
- Create: `package.json`, `.gitignore`, `src/engine/rng.js`, `src/engine/check.js`
- Test: `tests/engine/rng.test.js`, `tests/engine/check.test.js`

**Interfaces:**
- Produces:
  - `createRng(seed: number) -> { next(): number /* [0,1) */, state(): number }` — mulberry32, 상태는 uint32 하나.
  - `restoreRng(state: number) -> Rng` (같은 객체 형태)
  - `successChance(mod: number, dc: number) -> number` — 0~100 정수(%). `(21 - (dc - mod)) / 20`을 0~1로 자른 뒤 ×100.
  - `rollCheck(rng: Rng, mod: number, dc: number) -> { roll, mod, total, dc, success }` — `roll = 1 + floor(rng.next() * 20)`.
  - `formatRoll(r) -> string` — `⬢ 13 + 2 = 15 · 목표 12 · 성공`, 보정이 음수면 `⬢ 13 - 1 = 12 · 목표 12 · 성공`, 실패면 `· 실패`.

- [ ] **Step 1: 저장소와 패키지 만들기**

```bash
cd /c/Users/혜성/Desktop/project/last-verse
git init -b main && git checkout -b v1
npm init -y
npm install electron-store@^8.2.0
npm install -D electron@^44.10.0 electron-builder@^26.18.1 playwright-core@^1.56.0
```
`package.json`: `"main": "main.js"`, `"productName": "Last Verse"`, scripts `"start": "electron ."`, `"test": "node --test \"tests/engine/*.test.js\""`, `"test:e2e": "node --test --test-concurrency=1 \"tests/e2e/*.test.mjs\""`, `"validate": "node scripts/validate-story.js data"` (Node 22의 `--test`는 글롭 패턴을 받는다). `.gitignore`: `node_modules/`, `dist/`, `.superpowers/`.

- [ ] **Step 2: 실패하는 테스트 작성**

```js
// tests/engine/rng.test.js
test('same seed gives same sequence', () => {
  const a = createRng(42), b = createRng(42);
  assert.deepEqual([a.next(), a.next(), a.next()], [b.next(), b.next(), b.next()]);
});
test('restoreRng continues where state left off', () => {
  const a = createRng(7); a.next(); const s = a.state();
  const want = a.next();
  assert.equal(restoreRng(s).next(), want);
});
// tests/engine/check.test.js
test('successChance', () => {
  assert.equal(successChance(2, 12), 55);
  assert.equal(successChance(0, 20), 5);
  assert.equal(successChance(0, 21), 0);
  assert.equal(successChance(0, 25), 0);
  assert.equal(successChance(3, 2), 100);
});
test('rollCheck success when total >= dc', () => {
  const rng = { next: () => 0.6 }; // roll 13
  assert.deepEqual(rollCheck(rng, 2, 15), { roll: 13, mod: 2, total: 15, dc: 15, success: true });
});
test('formatRoll', () => {
  assert.equal(formatRoll({ roll: 13, mod: 2, total: 15, dc: 12, success: true }), '⬢ 13 + 2 = 15 · 목표 12 · 성공');
  assert.equal(formatRoll({ roll: 13, mod: -1, total: 12, dc: 14, success: false }), '⬢ 13 - 1 = 12 · 목표 14 · 실패');
});
```

- [ ] **Step 3: 실행해 실패 확인** — `npm test` → FAIL(모듈 없음)
- [ ] **Step 4: `rng.js`, `check.js` 구현** (CommonJS `module.exports`)
- [ ] **Step 5: 실행해 통과 확인** — `npm test` → PASS
- [ ] **Step 6: 커밋** — `git add -A && git commit -m "feat(engine): 시드 난수와 d20 판정"`

---

### Task 2: 한국어 조사와 템플릿

**Files:**
- Create: `src/engine/korean.js`
- Test: `tests/engine/korean.test.js`

**Interfaces:**
- Produces:
  - `withJosa(word: string, pair: string) -> string` — pair는 `'은/는' | '이/가' | '을/를' | '와/과' | '으로/로'`. 마지막 글자의 받침으로 고른다. `으로/로`는 받침이 없거나 'ㄹ' 받침이면 `로`. 한글이 아닌 마지막 글자는 받침 없음으로 본다.
  - `fillTemplate(text: string, vars: Record<string,string>, fallbacks?: Record<string,string>) -> string` — `{키}`와 `{키:쌍}`을 바꾼다. 키에 공백 허용(`{마지막 적}`). 값이 없으면 `fallbacks[키]`, 그것도 없으면 빈 문자열.
  - `TEMPLATE_FALLBACKS = { '무기': '맨손', '마지막 적': '어둠', '주제 물건': '빈손' }`

- [ ] **Step 1: 실패하는 테스트**

```js
test('josa by final consonant', () => {
  assert.equal(withJosa('등불', '을/를'), '등불을');
  assert.equal(withJosa('검', '이/가'), '검이');
  assert.equal(withJosa('도끼', '이/가'), '도끼가');
  assert.equal(withJosa('물', '으로/로'), '물로');      // ㄹ 받침
  assert.equal(withJosa('창', '으로/로'), '창으로');
});
test('fillTemplate with josa and spaced key', () => {
  assert.equal(fillTemplate('{무기:을/를} 놓쳤다. {마지막 적}만 남았다.', { '무기': '짧은 검', '마지막 적': '굴쥐 떼' }),
    '짧은 검을 놓쳤다. 굴쥐 떼만 남았다.');
});
test('fills missing vars with fallback', () => {
  assert.equal(fillTemplate('{무기:으로/로} 버텼다.', {}, TEMPLATE_FALLBACKS), '맨손으로 버텼다.');
});
```

- [ ] **Step 2: 실패 확인** — `npm test`
- [ ] **Step 3: 구현** — 한글 음절 받침: `(code - 0xAC00) % 28`, 0이면 받침 없음, 8이면 'ㄹ'.
- [ ] **Step 4: 통과 확인** — `npm test`
- [ ] **Step 5: 커밋** — `feat(engine): 한국어 조사와 템플릿 채우기`

---

### Task 3: 이야기 읽기와 검증

**Files:**
- Create: `src/engine/story.js`, `scripts/validate-story.js`, `tests/fixtures/story-min/` (classes·items·enemies·openings·endings·`events/min.json`)
- Test: `tests/engine/story.test.js`

**Interfaces:**
- Produces:
  - `loadStory(dir: string) -> Story` — `Story = { classes: Record<id,Class>, items: Record<id,Item>, enemies: Record<id,Enemy>, events: Event[], openings: Opening[], endings: Ending[] }`. `events/` 아래 모든 `.json` 배열을 합친다. 없는 파일·폴더는 빈 배열로 본다(이야기를 Task 11~15에서 나눠 채우는 동안에도 읽을 수 있게).
  - `validateStory(story: Story) -> string[]` — 오류 문장 목록(없으면 빈 배열). 각 문장은 사건 id나 파일 위치를 포함한다.
  - CLI `node scripts/validate-story.js <dir>` — 오류를 한 줄씩 출력하고 오류가 있으면 종료 코드 1.
- 픽스처 `story-min`: 직업 2개(하나는 `unlockAfterRuns: 1`), 무기·물약·열쇠·주제 아이템, 적 1종, 주제 1개(`lantern`) 첫 문장 1개, 마지막 문장 6개(죽음/탈출/포기 × 지킴/잃음), 1~5층 각각 조건 없는 일반 사건 5개(합 25개, 전체에 판정·전투·아이템 획득·표시 남기기·표시 조건이 한 번 이상), 주제 사건 1개(주제 물건 잃기 포함), 탈출 사건 1개 — 모두 27개. 이후 엔진 Task의 테스트가 이 픽스처를 쓴다.

- [ ] **Step 1: 픽스처와 실패하는 테스트**

```js
test('loads fixture', () => {
  const s = loadStory(FIXTURE);
  assert.ok(s.classes.sellsword && s.events.length === 27);
});
test('fixture is valid', () => assert.deepEqual(validateStory(loadStory(FIXTURE)), []));
test('reports broken references', () => {
  const s = loadStory(FIXTURE);
  s.events[0].steps[s.events[0].start].choices[0].outcome = { text: 'x', effects: [{ addItem: 'nope' }], next: 'missing-step' };
  const errs = validateStory(s);
  assert.ok(errs.some(e => e.includes('nope')));
  assert.ok(errs.some(e => e.includes('missing-step')));
});
```
검증 규칙(각각 오류 문장을 낸다): 없는 step/아이템/적/직업 아이템 참조, `check` 있는데 `success`/`failure` 없음, 판정 없는데 `outcome` 없음, 알 수 없는 능력치·effect 키·템플릿 변수·조사 쌍, step에서 어떤 길로도 사건이 끝나지 않는 고리, 1~5층 각각에 조건 없는 일반 사건이 `EVENTS_PER_FLOOR` 미만, 5층에 `exit` 사건 없음, 첫 문장의 주제마다 `death/escape/giveup × kept true/false` 6조합 중 빠진 마지막 문장, 첫 문장의 `themeItem`이 `kind:"theme"` 아이템이 아님, 중복 id.

- [ ] **Step 2: 실패 확인** — `npm test`
- [ ] **Step 3: `story.js`·CLI 구현** — 상수 `FLOORS`, `EVENTS_PER_FLOOR`, `BAG_SIZE`, `STATS = ['str','agi','per','wil']`도 `story.js`에서 내보낸다(상수용 파일을 따로 두지 않는다).
- [ ] **Step 4: 통과 확인** — `npm test`, `node scripts/validate-story.js tests/fixtures/story-min` → 출력 없음, 종료 코드 0
- [ ] **Step 5: 커밋** — `feat(engine): 이야기 데이터 읽기와 검증`

---

### Task 4: 판 시작, 직업 고르기, 사건 뽑기, 보기 모델

**Files:**
- Create: `src/engine/run.js`
- Test: `tests/engine/run-start.test.js`

**Interfaces:**
- Consumes: `createRng/restoreRng`, `fillTemplate`, `loadStory`, 상수(Task 3).
- Produces:
  - `Run`(JSON으로 저장 가능한 객체):
    `{ version: 1, rng: number, theme, openingId, themeItem, themeItemKept, classId, stats, hp, maxHp, gold, bag: string[], flags: string[], floor, eventsOnFloor, usedEvents: string[], at: At, lastFoe: string|null, transcript: Entry[], ended: null | { end, first, last }, recorded: false }`
  - `At = { pick: 'class' } | { event: id, step: id } | { combat: { enemy: id, hp: number, then: string|null, event: id, itemMenu: boolean } } | { drop: { item: id, then: Next } } | { done: true }` (`Next`는 데이터 형식의 `next` 값)
  - `Entry = { who: 'gm' | 'me' | 'roll' | 'sys', text: string }`
  - `startRun(story, { seed: number, unlockedClassIds: string[] }) -> Run` — 첫 문장을 시드로 고르고, transcript에 `gm` 첫 문장과 `gm` `누구로 내려갈까?`를 넣고, `at = { pick: 'class' }`.
  - `viewOf(story, run) -> View` — `View = { header: { floor, place, hp, maxHp }, transcript: Entry[], choices: Choice[], ended: Run['ended'] }`, `Choice = { id: string, label: string, chance: { success: number, failure: number } | null }`. 선택지 id는 `'1'`부터, 판이 진행 중이고 직업 고르기가 아니면 마지막에 `{ id: '0', label: '가방 보기', chance: null }`. `place`는 지금 사건의 `title`(직업 고르기 때는 `'계단 위'`). `requires`를 만족하지 않는 선택지는 보이지 않으며, 번호는 보이는 선택지에 1부터 차례로 붙는다.
  - `drawEvent(story, run, rng) -> Event | null` — (내보내서 테스트) 후보 = 지금 층이 `floors`에 있고, `requires`를 만족하고, `theme`이 null이거나 (run.theme과 같고 run.themeItemKept), 이번 판에 안 나왔고, `exit`가 아닌 사건. 5층의 마지막(4번째) 사건이면 `exit: true` 사건만 후보. 가중치 무작위. 후보가 없으면 이미 나온 사건까지 허용, 그래도 없으면 null.

- [ ] **Step 1: 실패하는 테스트**

```js
test('startRun shows opening and class pick', () => {
  const r = startRun(story, { seed: 1, unlockedClassIds: ['sellsword'] });
  assert.equal(r.transcript[0].who, 'gm');
  assert.deepEqual(viewOf(story, r).choices.map(c => c.label), ['용병']);
});
test('same seed, same opening and same first event', () => { /* 두 번 시작해 고른 뒤 transcript 비교 */ });
test('drawEvent respects floors, requires, theme and used', () => { /* 픽스처 사건으로 각각 확인 */ });
test('floor 5 last slot draws only exit events', () => { /* run.floor=5, eventsOnFloor=3 */ });
test('bag choice is always last with id 0', () => { /* 고른 뒤 view.choices.at(-1) */ });
test('choice chance uses stat modifier', () => {
  // 픽스처의 check {stat:'agi', dc:12}, 직업 agi 1 → { success: 50, failure: 50 }
});
```

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현** — 시작·뽑기·보기 모델만. 직업 고르기 처리는 Task 5의 `choose`가 맡는다. 진행자 글은 `fillTemplate(text, varsOf(story, run), TEMPLATE_FALLBACKS)`로 채운다. `varsOf(story, run) -> { 층, 무기, 마지막 적, 주제 물건, 금화 }`(무기 = 가방의 weapon 중 damage가 가장 큰 것의 이름)를 함께 내보낸다.
- [ ] **Step 4: 통과 확인**
- [ ] **Step 5: 커밋** — `feat(engine): 판 시작과 사건 뽑기`

---

### Task 5: 선택 처리 — 판정, 효과, 가방, 층 진행

**Files:**
- Modify: `src/engine/run.js`
- Create: `src/engine/ending.js`, `src/engine/combat.js`(`startCombat`만. 나머지는 Task 6)
- Test: `tests/engine/run-choose.test.js`, `tests/engine/ending.test.js`

**Interfaces:**
- Produces (`src/engine/ending.js`) — 판 끝 처리가 이 Task의 테스트에 필요해 여기서 만든다:
  - `pickEnding(story, run, end: 'death'|'escape'|'giveup') -> string` — `theme`, `end`, `kept === run.themeItemKept`가 맞는 마지막 문장 중 하나를 `restoreRng(run.rng).next()`로 고르고(판이 끝나므로 난수 상태는 저장하지 않는다), `fillTemplate`로 채운다.
  - `endRun(story, run, end) -> Run` — `ended = { end, first: <첫 문장>, last: <마지막 문장> }`, `at = { done: true }`, `gm` 마지막 문장. `viewOf`는 판이 끝나면 선택지 `[{ id: '1', label: '새 판', chance: null }]`만 준다(새 판 시작은 Task 9의 메인 프로세스가 맡는다. `choose`는 판이 끝난 run을 그대로 돌려준다).
- Produces (`src/engine/combat.js`) — 사건의 `next: { combat }`로 들어가는 입구만 여기서 만든다:
  - `startCombat(story, run, enemyId, then, eventId) -> Run` — `at = { combat: { enemy, hp: enemy.hp, then, event, itemMenu: false } }`, `lastFoe = enemy.name`, `gm` `<적 이름>이/가 앞을 막는다.`(조사는 `withJosa`)
- Produces: `choose(story, run, choiceId: string) -> Run` — 원래 run을 바꾸지 않고 새 run을 돌려준다. 지금 `viewOf`의 선택지에 없는 id면 run을 그대로 돌려준다.
  - 직업 고르기: 능력치·체력·시작 아이템 적용, 주제 물건 지급(`themeItemKept: true`), `sys` `— 지하 1층 —`, 첫 사건 뽑아 `gm`.
  - `'0'`(가방 보기): `gm` 한 줄 추가, `at`은 그대로. 형식: `힘 +3 · 민첩 +1 · 감지 +0 · 의지 +0 / 체력 18/22 · 금화 12 / 주제 물건: 등불 / 가방(2/6): 짧은 검, 물약` (주제 물건을 잃었으면 `주제 물건: 없음`).
  - 일반 선택: `me` 줄(선택지 이름) → 판정이 있으면 `roll` 줄(`formatRoll`) → 결과 글 `gm` → effects 적용 → `next`로 이동.
  - effects 적용 후 체력 ≤ 0이면 판 끝(`death`, Task 7의 `endRun` 호출).
  - `addItem`인데 가방이 `BAG_SIZE`개면 `at = { drop: { item, then: next } }`로 멈추고 `gm` `가방이 가득 찼다. 무엇을 버릴까?`. 이때 선택지는 가방 아이템마다 `버린다: <이름>`과 마지막에 `<새 아이템 이름>을/를 두고 간다`.
  - 사건이 끝나면(`next: null`) `eventsOnFloor + 1`. 4개가 되면 `floor + 1`, `sys` `— 지하 N층 —`. 5층의 4번째 사건이 끝나면 판 끝(`escape`). `{ end: 'escape' }`도 판 끝. `{ combat }`은 Task 6의 `startCombat` 호출.
  - 판정 결과는 `roll` 줄로 transcript에 먼저 저장된다(화면 표시는 렌더러 몫). 판정 계산과 표시는 섞지 않는다.

- [ ] **Step 1: 실패하는 테스트**

```js
test('ignores unknown choice id', () => {
  const r = afterPick(); assert.equal(choose(story, r, '9'), r);
});
test('check writes me, roll, gm lines in order', () => { /* who 순서 ['me','roll','gm'] */ });
test('same seed and same choices reproduce the same transcript', () => {});
test('bag full asks what to drop, then continues to stored next', () => {});
test('flags gate later events', () => { /* setFlag 후 requires.flags 사건이 후보가 됨 */ });
test('floor advances after EVENTS_PER_FLOOR events', () => {});
test('hp <= 0 ends run with death', () => {});
test('finishing floor 5 ends run with escape', () => {});
test('bag view does not advance', () => { /* at 동일, gm 줄 하나 추가 */ });
test('combat next enters combat with lastFoe set', () => {});
// tests/engine/ending.test.js
test('ending matches theme, end and kept', () => {});
test('ending without weapon', () => { /* {무기} → '맨손', 글에 '{'가 남지 않음 */ });
test('losing theme item switches ending to kept:false', () => {});
test('ended run shows only new-run choice', () => {});
```
이 Task의 테스트는 seed로 판을 끝까지 돌리기보다, 필요한 위치(`floor`, `eventsOnFloor`, `at`)를 직접 넣은 run으로 시작해도 된다.

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현** — 전투 안의 진행(`at.combat`일 때의 `viewOf`·`choose`)은 Task 6이 넣는다.
- [ ] **Step 4: 통과 확인**
- [ ] **Step 5: 커밋** — `feat(engine): 선택 처리와 층 진행`

---

### Task 6: 전투

**Files:**
- Modify: `src/engine/combat.js`(Task 5가 `startCombat`만 넣어 두었다), `src/engine/run.js`
- Test: `tests/engine/combat.test.js`

**Interfaces:**
- Consumes: `rollCheck`, `formatRoll`, `successChance`(Task 1), `startCombat(story, run, enemyId, then, eventId) -> Run`·`endRun(story, run, end) -> Run`(Task 5). `at.combat = { enemy, hp, then, event, itemMenu }`.
- Produces:
  - `combatChoices(story, run) -> Choice[]` — `공격`(chance: 공격 능력치 vs `enemy.defense`), `방어`(chance: 민첩+5 vs `enemy.attack.dc`), `아이템`(가방에 consumable이 있을 때만, chance null), `도망`(chance: 민첩 vs `enemy.attack.dc`).
  - `combatTurn(story, run, action: 'attack'|'defend'|'item'|'flee'|{ item: id }) -> Run` — 내 행동 → (끝나지 않았으면) 적 행동 한 번.
    - 공격: 무기 = 가방의 weapon 중 damage 최대, 능력치 = 무기 `stat` 또는 `str`. 성공 시 적 체력 `- (2 + 무기 damage)`.
    - 방어: 이번 턴 적 공격 회피 판정에 +5.
    - 아이템: 고르면 `itemMenu: true`가 되어 선택지가 가방의 consumable 목록과 마지막 `돌아간다`로 바뀐다(이때는 턴이 지나지 않는다). 아이템을 쓰면(`{ item: id }`) `heal`만큼 회복(최대 체력까지)하고 아이템이 사라지고 `itemMenu: false`, 그다음 적이 행동한다. `돌아간다`는 `itemMenu: false`로만 되돌린다.
    - 도망: 성공하면 전투와 사건이 끝난다(`next: null` 처리). 실패하면 적이 행동한다.
    - 적 행동: 민첩(+방어 보너스) vs `attack.dc` 회피 판정, 실패 시 체력 `- attack.damage`.
    - 적 체력 ≤ 0이면 `gm` 승리 문장 후 `then`으로 이동(없으면 사건 끝). 내 체력 ≤ 0이면 `death`.
  - `run.js`의 `choose`와 `viewOf`는 `at.combat`일 때 이 함수들을 쓴다.

- [ ] **Step 1: 실패하는 테스트** — `attack hit reduces enemy hp by 2 + weapon damage`, `defend adds 5 to dodge`, `item heals up to maxHp and removes item`, `flee success ends event`, `enemy defeat moves to then`, `death in combat ends run`, `combat choices show chances` (각 확률을 `successChance`로 계산한 값과 비교)
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인**
- [ ] **Step 5: 커밋** — `feat(engine): 턴제 전투`

---

### Task 7: 마지막 문장, 기록, 해금, 포기, 이어 하기

**Files:**
- Create: `src/engine/records.js`
- Modify: `src/engine/run.js`(`giveUp`, `resumeRun`)
- Test: `tests/engine/records.test.js`

**Interfaces:**
- Consumes: `endRun(story, run, end) -> Run`(Task 5, `src/engine/ending.js`), `startRun`·`viewOf`(Task 4).
- Produces:
  - `giveUp(story, run) -> Run` — 진행 중일 때만 `endRun(..., 'giveup')`.
  - `resumeRun(story, saved: unknown) -> Run | null` — 버전이 1이 아니거나 참조(직업, 첫 문장, 사건·step, 적, 아이템)가 이야기에 없으면 null.
  - `Record = { first, last, end, floor, date: string /* ISO */ }`
  - `finalizeRecord(records: Record[], run: Run, now: Date) -> { records, run }` — `run.ended && !run.recorded`일 때만 기록을 맨 앞에 추가하고 `recorded: true`.
  - `unlockedClassIds(story, records) -> string[]` — `unlockAfterRuns <= records.length`.

- [ ] **Step 1: 실패하는 테스트** — `giveUp ends with giveup`, `giveUp on ended run changes nothing`, `finalizeRecord adds once`, `unlocks after N runs`, `resumeRun returns run for valid save`, `resumeRun returns null for missing event`, `resumeRun returns null for wrong version`
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인**
- [ ] **Step 5: 커밋** — `feat(engine): 마지막 문장과 기록`

---

### Task 8: 저장소와 창 동작 모듈

**Files:**
- Create: `src/store.js`, `src/window.js`
- Test: `tests/engine/store.test.js`, `tests/engine/window.test.js` (가짜 객체로 Electron 없이)

**Interfaces:**
- Produces:
  - `openStores(dir: string, StoreClass = require('electron-store')) -> { run: Store, records: Store, config: Store }` — 파일 이름 `run`, `records`, `config`(각각 `cwd: dir`). 읽다 JSON이 깨졌으면 그 파일을 `<name>.broken-<timestamp>.json`으로 옮기고 빈 상태로 연다(stock-widget `main.js` 110~120행의 처리 방식. 단 그쪽의 Notification 안내는 옮기지 않고 `console.warn`만 남긴다). config 기본값 `{ settings: { captureProtection: true }, bounds: null }`.
  - `reachable(bounds, displays) -> boolean` — stock-widget `main.js`의 `reachable`과 같은 기준(위쪽 30px 막대가 작업 영역과 가로 40px·세로 20px 이상 겹침).
  - `HOTKEY = 'CommandOrControl+Alt+L'`
  - `applySettings(win, settings)` — `win.setContentProtection(settings.captureProtection !== false)`.
  - `hideToTaskbar(win, waitCovered: () => Promise<void>, timeoutMs = 150) -> Promise<void>` — `win.webContents.send('ui:cover')` → `waitCovered()`와 timeout 중 먼저 끝나는 것 → `win.setSkipTaskbar(false)` → `win.minimize()`.
  - `showFromTaskbar(win)` — 최소화돼 있으면 `restore()`, `show()`, `focus()`, `setAlwaysOnTop(true, 'screen-saver')`, `setSkipTaskbar(true)`, `webContents.send('ui:uncover')`.
  - `toggleVisible(win, waitCovered)` — 보이고 최소화 아님 → `hideToTaskbar`, 아니면 `showFromTaskbar`.
  - `registerHotkey(globalShortcut, onPress) -> boolean` — 실패 시 `console.warn` 한 줄.
  - `createMainWindow({ BrowserWindow, screen, bounds, settings, onBounds }) -> BrowserWindow` — Global Constraints의 창 설정, `title: 'Last Verse'`, 저장 위치가 `reachable`이면 그 자리(생성 후 `setBounds`로 다시 잡기), 아니면 OS 기본 위치. `applySettings` 호출, 외부 페이지 이동·새 창 막기. `moved`·`resized`에서 `onBounds(win.getBounds())`. `restore`(작업 표시줄 버튼으로 열린 경우)에서 `setSkipTaskbar(true)`와 `webContents.send('ui:uncover')`.

- [ ] **Step 1: 실패하는 테스트**

```js
test('records survive broken run file', () => { /* 임시 폴더에 깨진 run.json + 정상 records.json → records 유지, run.broken-*.json 생성 */ });
test('captureProtection defaults to true', () => {});
test('reachable rejects off-screen bounds', () => {
  const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
  assert.equal(reachable({ x: 3000, y: 100, width: 340, height: 520 }, displays), false);
  assert.equal(reachable({ x: 100, y: 100, width: 340, height: 520 }, displays), true);
});
test('hideToTaskbar covers before minimizing', async () => { /* 가짜 win의 호출 순서 ['send:ui:cover','setSkipTaskbar:false','minimize'] */ });
test('hideToTaskbar minimizes on timeout when renderer never answers', async () => {});
test('showFromTaskbar uncovers and hides taskbar button', () => {});
test('applySettings turns content protection off when disabled', () => {});
test('restore event uncovers and hides taskbar button', () => {
  // 가짜 BrowserWindow로 createMainWindow → 등록된 'restore' 핸들러 호출 → 호출 기록에 'setSkipTaskbar:true', 'send:ui:uncover'
});
```

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현** — stock-widget `main.js`의 `reachable`·`createWindow`(136~221행, 고배율 `setBounds` 되먹임 주석 포함), `win:minimize`(405행), `registerToggle`·단일 실행(1869~1925행)을 읽고 같은 처리를 옮긴다.
- [ ] **Step 4: 통과 확인**
- [ ] **Step 5: 커밋** — `feat(app): 저장소와 창 동작 모듈`

---

### Task 9: 메인 프로세스와 화면

**Files:**
- Create: `main.js`, `preload.js`, `index.html`, `renderer/style.css`, `renderer/app.js`
- Test: `tests/e2e/app.test.mjs`

**Interfaces:**
- Consumes: Task 3~8의 모든 Produces.
- Produces (IPC, `preload.js`가 `window.api`로 노출):
  - `api.view() -> Promise<View>`, `api.choose(id: string) -> Promise<View>`, `api.newRun() -> Promise<View>`, `api.giveUp() -> Promise<View>`
  - `api.records() -> Promise<Record[]>`, `api.settings() -> Promise<Settings>`, `api.setSettings(patch) -> Promise<Settings>`
  - `api.hide()`(보내기만), `api.close()`
  - `api.onCover(cb)`, `api.onUncover(cb)`, `api.covered()`(덮개를 그린 뒤 보내기)
- 메인 동작: 시작 시 이야기 디렉터리는 `process.env.LAST_VERSE_STORY || path.join(__dirname, 'data')`, 시드는 `Number(process.env.LAST_VERSE_SEED) || Date.now() >>> 0`. 저장된 판을 `resumeRun`, null이면 `startRun`. `choose`마다 `finalizeRecord` 후 run·records를 바로 저장. `'1'` 선택이 '새 판'이면 새 판 시작. `onBounds`로 받은 창 위치·크기를 `config.bounds`에 저장. 단일 실행 잠금, 렌더러가 죽으면 다시 띄우기, 설치본에서 메뉴 없애기, 권한 요청 거절, `app.setAppUserModelId('com.wuid0801.last-verse')`, 알림·소리 없음.
- 화면 동작:
  - 맨 위 막대(끌어서 이동): 왼쪽 `지하 N층 · <place>`, 오른쪽 `체력 hp/maxHp`, 버튼 `기록`·`설정`·`숨기기`·`닫기`.
  - 대화: `gm` 왼쪽 말풍선, `me` 오른쪽 말풍선, `roll` 가운데 판정 줄, `sys` 가운데 흐린 줄. 새 글이 오면 맨 아래로 스크롤.
  - 선택지: `id. label`, chance가 있으면 아래에 `성공 N%` 막대 `실패 M%`.
  - 키: `1`~`9`는 같은 id 선택, `0`은 가방 보기, `Esc`는 패널이 열려 있으면 닫고 아니면 `api.hide()`. 덮개가 떠 있는 동안 입력은 무시.
  - 덮개: `onCover` → 바탕색 화면 가운데 금색(`#b8954f`) 마침표 하나만 보이게 하고, `requestAnimationFrame` 두 번 뒤 `api.covered()`. `onUncover` → 원래 화면.
  - 판이 끝나면 첫 문장과 마지막 문장을 위아래로 나란히 보이고 선택지는 `1. 새 판`만.
  - 기록 패널: 최신순 두 문장 쌍, 아래에 날짜·내려간 층·끝난 방식(`죽음`/`탈출`/`포기`).
  - 설정 패널: '화면 공유·캡처에서 숨기기' 켜기/끄기, '이번 판 포기'.
  - 불투명도: `body`에 `--idle-opacity: .74`, `:hover`에서 1(stock-widget `renderer/settings.js`의 `--idle-opacity` 방식).

- [ ] **Step 1: 실패하는 e2e 테스트** (playwright-core `_electron.launch`, 매 테스트 임시 `--user-data-dir`, `LAST_VERSE_STORY=tests/fixtures/story-min`, `LAST_VERSE_SEED=1`)

```js
test('starts with opening and class pick', async () => { /* 첫 gm 말풍선과 선택지 '1. 용병' */ });
test('number key chooses and shows chance bars', async () => { /* '1' → 1층 사건, 판정 선택지에 '성공'·'실패' 글자 */ });
test('Esc covers then minimizes', async () => { /* 덮개 요소 보임 → electronApp.evaluate로 isMinimized() true, skipTaskbar 해제 */ });
test('taskbar restore uncovers', async () => { /* Esc로 숨김 → electronApp.evaluate로 win.restore() → 덮개 요소 안 보임, 대화가 다시 보임 */ });
test('resumes mid-combat after restart', async () => { /* 전투까지 진행 → 앱 종료 → 같은 user-data-dir로 재실행 → 같은 적 이름과 대화 */ });
test('game over shows first and last line and records them', async () => {});
test('capture protection setting persists', async () => { /* 끄고 재실행 → 설정 패널 체크 해제 상태 */ });
```

- [ ] **Step 2: 실패 확인** — `npm run test:e2e`
- [ ] **Step 3: 구현**
- [ ] **Step 4: 통과 확인** — `npm test && npm run test:e2e`
- [ ] **Step 5: 직접 실행 확인** — 아직 `data/`가 비어 있으므로 `LAST_VERSE_STORY=tests/fixtures/story-min`을 주고 `npm start`로 띄워 B3 색, 막대 끌기, 마우스 올림 불투명도, `Ctrl+Alt+L`로 숨기기/열기를 눈으로 확인
- [ ] **Step 6: 커밋** — `feat(app): 메인 프로세스와 메신저 화면`

---

### Task 10: 아이콘, 설치 파일, 수동 확인 목록

**Files:**
- Create: `build/icon.svg`, `build/make-icon.cjs`, `build/icon.ico`, `docs/manual-checks.md`
- Modify: `package.json` (build 설정, `dist` 스크립트)

**Interfaces:**
- Consumes: stock-widget `build/make-icon.cjs`(같은 방식으로 svg → ico), `package.json`의 `build` 설정 형태.

- [ ] **Step 1: 아이콘** — `icon.svg`: 바탕 `#09090a` 둥근 사각형, 가운데 아래쪽에 금색(`#b8954f`) 원형 마침표 하나. `make-icon.cjs`로 `icon.ico` 생성.
- [ ] **Step 2: 빌드 설정** — `appId: com.wuid0801.last-verse`, `productName: Last Verse`, `win.target: nsis`, `icon: build/icon.ico`, `files`에서 `tests/**`, `docs/**`, `*.md`, `.superpowers/**` 제외, `data/**` 포함. 스크립트 `"dist": "node build/make-icon.cjs && electron-builder --win"`.
- [ ] **Step 3: 설치 파일 확인** — `npm run dist` → `dist/` 안에 설치 파일이 생기는지까지만 확인한다. 설치는 사용자 PC에 흔적을 남기므로 하지 않는다(설치 후 작업 표시줄 이름 `Last Verse`, 금색 마침표 아이콘 확인은 수동 확인 목록에 넣는다).
- [ ] **Step 4: `docs/manual-checks.md` 작성** — 항목마다 확인 방법과 기대 결과를 쓰고, 결과 칸은 사용자가 채우도록 비워 둔다. 항목:
  - 숨긴 뒤 작업 표시줄 버튼에 마우스 → 미리보기에 덮개(마침표)만 보임
  - Teams 화면 공유(전체 화면) → 창이 빠짐 / 설정 끄면 보임
  - Windows 캡처 도구(Win+Shift+S) → 창이 빠짐 / 설정 끄면 찍힘
  - 엑셀에 초점을 둔 채 `Ctrl+Alt+L` → 숨기기·열기
  - 다른 프로그램이 `Ctrl+Alt+L`을 쓰는 경우 → 경고만 남고 앱은 동작
  - 화면 배율 150%에서 위치·크기 유지, 외부 모니터를 뗀 뒤 실행 시 기본 위치
- [ ] **Step 5: 커밋** — `chore(build): 아이콘과 설치 파일, 수동 확인 목록`

---

### Task 11: 이야기 — 직업, 아이템, 적

**Files:**
- Create: `data/classes.json`, `data/items.json`, `data/enemies.json`
- Test: `tests/engine/story-data.test.js`(이 Task에서 만들고 이후 Task가 항목을 더한다)

- [ ] **Step 1: 실패하는 분량 테스트** — `loadStory('data')` 기준: 직업 5개(시작 3개 `unlockAfterRuns: 0`, 해금 2개 `3`과 `8`), 일반 아이템(`kind !== 'theme'`) 20종 이상(무기 6 이상, consumable 6 이상, key 3 이상), 적 15종 이상(1~5층 난이도가 고르게: 체력 4~30, 방어 9~16, 공격 dc 10~16).
- [ ] **Step 2: 실패 확인** — `npm test`
- [ ] **Step 3: 작성** — 직업마다 능력치 합 4~5(각 -1~+3), 체력 16~24, 시작 아이템 2개. 이름은 어둡고 신화적인 분위기의 한국어. Global Constraints의 참고 범위를 지킨다.
- [ ] **Step 4: 통과 확인** — `npm test`
- [ ] **Step 5: 커밋** — `content: 직업·아이템·적`

### Task 12: 이야기 — 첫 문장과 마지막 문장

**Files:**
- Create: `data/openings.json`, `data/endings.json`, 주제 아이템 12종을 `data/items.json`에 추가
- Modify: `tests/engine/story-data.test.js`

- [ ] **Step 1: 실패하는 테스트** — 주제 12개(서로 다름), 주제마다 첫 문장 1개 이상과 `kind: 'theme'` 아이템 1개, 마지막 문장 72개 이상(주제 12 × end 3 × kept 2, 빠진 조합 없음), 모든 마지막 문장이 첫 문장에 '답하는' 연결 고리로 주제 물건이나 첫 문장의 핵심 낱말을 다시 쓴다(테스트: 마지막 문장에 그 주제 아이템 이름 또는 `{주제 물건}`이 들어 있음).
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 작성** — 설계 4.6의 예시(등불) 어조를 기준으로. 변수 `{층}`, `{무기}`, `{마지막 적}`, `{주제 물건}`을 섞어 쓰고 조사는 `{키:쌍}`으로.
- [ ] **Step 4: 통과 확인** — `npm test`, `npm run validate`(사건이 아직 없으므로 '층 사건 부족'·'탈출 사건 없음' 오류만 남아야 한다. 그 밖의 오류는 0개)
- [ ] **Step 5: 커밋** — `content: 첫 문장과 마지막 문장`

### Task 13: 이야기 — 일반 사건 1~3층

**Files:**
- Create: `data/events/floor-1.json`, `floor-2.json`, `floor-3.json`
- Modify: `tests/engine/story-data.test.js`

- [ ] **Step 1: 실패하는 테스트** — 1~3층 각각, 그 층에 나올 수 있는 조건 없는 일반 사건 12개 이상. 1~3층 사건 전체에서: 판정 선택지가 있는 사건 80% 이상, 전투로 이어지는 사건 25% 이상, 표시(`setFlag`)를 남기는 사건 5개 이상과 그 표시를 조건으로 쓰는 사건 5개 이상, 아이템을 얻는 사건 6개 이상.
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 작성** — 사건마다 `title`, 선택지 2~4개, 판정 목표값은 층에 맞게(1층 10~13, 3층 12~15). 글은 2~3문장 이내.
- [ ] **Step 4: 통과 확인** — `npm test`, `npm run validate`(4~5층 '층 사건 부족'·'탈출 사건 없음' 오류만 남아야 한다. 그 밖의 오류는 0개)
- [ ] **Step 5: 커밋** — `content: 일반 사건 1~3층`

### Task 14: 이야기 — 일반 사건 4~5층과 탈출 사건

**Files:**
- Create: `data/events/floor-4.json`, `floor-5.json`, `exit.json`
- Modify: `tests/engine/story-data.test.js`

- [ ] **Step 1: 실패하는 테스트** — 4~5층 각각 조건 없는 일반 사건 12개 이상, `exit: true` 사건 3개 이상(모두 5층), 일반 사건 총합(1~5층) 60개 이상.
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 작성** — 목표값 4층 13~16, 5층 14~17. 탈출 사건은 판의 마지막 장면답게 쓴다.
- [ ] **Step 4: 통과 확인** — `npm test && npm run validate`
- [ ] **Step 5: 커밋** — `content: 일반 사건 4~5층과 탈출`

### Task 15: 이야기 — 주제 물건 사건

**Files:**
- Create: `data/events/theme-<주제>.json` 12개
- Modify: `tests/engine/story-data.test.js`

- [ ] **Step 1: 실패하는 테스트** — 주제마다 `theme`이 그 주제인 사건 3개 이상(총 36개 이상), 그중 주제마다 하나 이상은 `loseThemeItem` 효과가 있는 선택지를, 하나 이상은 주제 물건이 있어야 열리는 선택지(`requires.items`에 주제 아이템)를 가진다. 층 범위가 1~5층에 고르게 퍼진다.
- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 작성** — 주제 물건을 지키거나 잃는 선택이 실제 대가(체력·아이템·표시)와 엮이게 쓴다.
- [ ] **Step 4: 통과 확인** — `npm test && npm run validate`
- [ ] **Step 5: 실제 데이터로 판 끝까지 돌려 보기** — `story-data.test.js`에 `random playthroughs end cleanly`를 더한다: 시드 1~30마다 `startRun` → 판이 끝날 때까지 `viewOf`의 선택지 중 '0'이 아닌 것을 시드 난수로 골라 `choose`(전투 포함, 최대 2000번). 모든 판이 `ended`에 이르고, transcript와 두 문장 어디에도 `{`가 남지 않아야 한다. 몇 판의 첫 문장·마지막 문장 쌍을 보고서에 적는다.
- [ ] **Step 6: 커밋** — `content: 주제 물건 사건`
