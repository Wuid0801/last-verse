# 마지막 문장 — 전투 개편 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 피해가 주사위에 따라 달라지고(스침·보통·깊이·치명타), 강타·직업 기술·디버프 5종·적 특징·해독약/붕대가 들어간 전투로 바꾼다.

**Architecture:** `src/engine/combat.js`를 중심으로, 판정 단계는 순수 함수(`tierOf`, `damageFor`), 상태는 새 `src/engine/status.js`, 기술과 적 특징은 데이터(`data/skills.json`, `data/traits.json`)를 작은 효과 어휘로 읽어 실행한다. 전투 상태는 `run.at.combat`에 담기고 저장 버전은 4. 화면은 View의 `foe`/`status`와 가방 팝업의 전투 줄만 더한다.

**Tech Stack:** Node(CommonJS) 엔진, jsdom 화면 테스트, `node --test`. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-25-last-verse-combat-design.md`

## Global Constraints
- 커밋은 사용자 요청 때만(Co-Authored-By 없음), push는 사용자. `npm run test:e2e`는 돌리지 않는다. 묶음마다 `npm test`·`npm run validate`·시뮬레이션은 돌려도 된다(이 작업의 승인된 설계 5.7이 시뮬레이션 측정을 요구).
- 엔진은 순수 함수(새 객체를 돌려줌), 주사위는 `restoreRng(run.rng)`로 굴리고 상태에 저장(다시 굴리기 없음).
- 저장 `Run.version` 4. 버전 3 저장은 새 판(기록은 남음).
- 한 턴에 대화에 늘어나는 줄은 지금(내 행동, 주사위, 결과, 적 주사위, 결과)보다 많아야 한 줄. 상태 피해·재생은 턴 끝 한 줄로 묶는다.
- 글은 한국어, 짧고 담백하게, 어둡고 신화적. 남의 작품을 가져오지 않는다.
- 상태 id와 이름: `poison` 독, `bleed` 출혈, `weak` 약화, `slow` 둔화, `stun` 기절. 기본 지속 3/3/2/2/1턴. 다시 걸리면 지속만 새로 채움(쌓이지 않음). 싸움이 끝나면 모두 풀림.
- 피해 단계: 차이(합계−목표) 0~2 스침 ×½, 3~7 보통 ×1, 8+ 깊이 ×1.5, 치명 범위 눈 ×2(방어 무시하고 맞음), 눈 1은 언제나 빗나감. 배율 뒤 올림, 최소 1. **기본 피해 = 2 + 무기 피해 + ⌊힘 ÷ 2⌋**(명중은 무기 능력치). 치명 범위 = 20 − ⌊감지 ÷ 4⌋ 이상.
- 적의 공격: 내가 `d20 + 회피` ≥ 적 공격 목표값이면 피함. 눈 20은 언제나 피함, 눈 1은 적의 치명타(×2). 못 피한 차이 `목표 − 합계 − 1`이 0~2면 ×½, 3~7 ×1, 8+ ×1.5. 그다음 방어력 빼기(최소 1).
- 회피 = 민첩(방어 중 +5). 저항: 나에게 걸리는 디버프 확률을 의지 1마다 5%p 낮춤(최소 10%).

## Review Focus
1. **상태가 걸린 채 저장하고 다시 켬** — 적·나의 상태, 쿨타임, 겨누기, 예고 중인 큰 일격이 그대로 이어진다. → Task 3·4·5의 `… survives a save round trip`
2. **턴 끝 상태 피해로 죽음** — 독으로 내가 죽으면 죽음 엔딩, 출혈로 적이 죽으면 승리(경험치·금화). → Task 3 `status damage at round end can end the fight either way`
3. **기절한 나** — 선택지는 `몸을 가누려 애쓴다` 하나, 가방 보기는 그대로. → Task 3 `a stunned player gets one choice`
4. **도망·승리 뒤 상태가 사건으로 새지 않음** — 싸움이 끝나면 상태가 없다. → Task 3 `statuses end with the fight`
5. **보이는 피해 범위와 실제 피해가 다름** — 선택지의 `피해 a~b`는 약화·강타·기술 배율을 반영한 스침~깊이 범위다. → Task 2·4 `the shown damage range matches the tiers`

---

### Task 1: 기준값 — 시뮬레이션에 전투 지표 더하기
**Files:** Modify `scripts/simulate.js`.
**Produces:** `node scripts/simulate.js N` 출력에 ① 싸움 한 번의 평균 턴 수(층별) ② 5층 전투 실험을 **공격만** 정책으로 한 줄(지금의 `fightLab`이 이미 `choices[0]`=공격을 누르므로 이름만 붙인다). 기존 줄은 그대로.
- [ ] Step 1: ①② 출력 추가. `node scripts/simulate.js 1000` 결과(기존 줄 + ①②)를 ledger에 "전투 개편 전 기준값"으로.
- [ ] Step 2: `npm test` 통과.

### Task 2: 판정 단계와 피해, 전투 능력치
**Files:** Modify `src/engine/combat.js`, `src/engine/run.js`(`sheetOf`에 전투 값), `renderer/app.js`(가방 팝업 전투 줄). Test `tests/engine/combat.test.js`, `tests/renderer/app.test.js`.
**Produces (combat.js):**
- `tierOf({ roll, total, dc }, critMin) -> 'miss'|'graze'|'normal'|'deep'|'crit'` — 내 공격용.
- `dodgeTierOf({ roll, total, dc }) -> 'dodge'|'graze'|'normal'|'deep'|'crit'` — 적 공격을 피하는 판정용(내 눈 20 dodge, 눈 1 crit).
- `TIER_MULT = { graze: 0.5, normal: 1, deep: 1.5, crit: 2 }`, `damageFor(tier, base) -> number`(올림, 최소 1, miss/dodge는 0).
- `attackOf(story, run) -> { mod, base, critMin }`(기본 피해·치명 범위는 Global Constraints).
- 결과 글의 단계 낱말: 스친다 / (무기 `verb`, 없으면 "벤다") / 깊이 + verb / 치명타!
- 선택지 note: 공격 `명중 N% · 피해 a~b`(a=스침, b=깊이).
- `sheetOf`의 `combat`: `{ hit, damage: [a, b], evade, crit: critMin, resist, armor }` → 가방 팝업 한 줄 `명중 +3 · 피해 3~8 · 회피 +1 · 치명 19~20 · 방어 2`.
- [ ] Step 1 (테스트 먼저): `tierOf` 표 테스트(차이 0/2/3/7/8, 눈 1, 치명 범위 눈, 감지 4·8에서 critMin 19·18), `dodgeTierOf` 표 테스트, `damageFor` 올림·최소 1, `the shown damage range matches the tiers`(선택지의 a~b가 `damageFor('graze'|'deep', base)`), 힘이 민첩 무기의 피해도 키움, 적 공격이 단계별 배율 뒤 방어력을 빼고 최소 1, 화면: 가방 팝업에 전투 줄.
- [ ] Step 2: 실패 확인 → Step 3: 구현 → Step 4: `npm test` 통과.

### Task 3: 상태 다섯 가지, 기절, 저장 버전 4
**Files:** Create `src/engine/status.js`. Modify `src/engine/combat.js`, `src/engine/run.js`(`startRun` version 4, `resumeRun`, `viewOf`), `renderer/app.js`. Test `tests/engine/status.test.js`(새), `tests/engine/combat.test.js`, `tests/engine/records.test.js`, `tests/renderer/app.test.js`.
**Produces (status.js):**
- `STATUSES = { poison: { name: '독', turns: 3 }, bleed: { name: '출혈', turns: 3 }, weak: { name: '약화', turns: 2 }, slow: { name: '둔화', turns: 2 }, stun: { name: '기절', turns: 1 } }`.
- `applyStatus(statuses, id, turns?) -> statuses`(새로 채움, 쌓지 않음), `resistChance(base, wil) -> number`(Global Constraints).
- `endOfRound(combat, floor, acted) -> { combat, lines }` — 지속 1 줄이기, 독 피해(층별 `Math.min(3, Math.ceil(floor / 2))`, 방어 무시), 출혈 피해 2(그 차례에 공격·강타·공격하는 기술을 쓴 쪽만; 적은 공격한 턴), 재생(Task 5)까지 한 줄 `독 −2 · 적 출혈 −2`.
- 전투 상태: `at.combat.foeStatus`, `at.combat.meStatus` = `{ [id]: 남은 턴 }`.
- 효과: 약화 = 주는 피해 × ½(올림), 둔화(나) = 회피 −3, 둔화(적) = 적 방어 −3, 기절 = 다음 차례 건너뜀. 내가 기절이면 `combatChoices`가 `{ label: '몸을 가누려 애쓴다', action: 'stunned' }` 하나만(가방 보기는 그대로).
- View: `foe.statuses: [{ name, turns }]`, `status: [{ name, turns }]`(내 상태). 화면: 적 줄 `… · 체력 14/20 · 출혈 2`, 내 상태 줄 `나 · 독 2`(있을 때만).
- [ ] Step 1 (테스트 먼저): 상태마다 효과·지속·새로 채움, `resistChance(50, 3) === 35`·최소 10, `a stunned player gets one choice`, 기절한 적은 차례를 건너뜀, `status damage at round end can end the fight either way`, `statuses end with the fight`(도망·승리 뒤 `at.combat` 없음), `combat state with statuses survives a save round trip`, `resumeRun` 버전 3 거절·없는 상태 id 거절, 화면 상태 표시.
- [ ] Step 2: 실패 확인 → Step 3: 구현(이 Task에서는 상태를 거는 쪽이 아직 없다 — 테스트는 상태를 직접 넣은 `at.combat`으로) → Step 4: `npm test` 통과.

### Task 4: 강타와 직업 기술 (효과 어휘)
**Files:** Create `data/skills.json`, `src/engine/skills.js`. Modify `data/classes.json`(`skill`), `src/engine/combat.js`, `src/engine/story.js`(검사), 픽스처 `tests/fixtures/story-min/skills.json`·`classes.json`. Test `tests/engine/skills.test.js`(새), `tests/engine/story.test.js`.
**Produces — 기술 효과 어휘(skills.json 한 항목):**
`{ id, name, cooldown, attack?: { hit, mult }, onHit?: { status, turns, chance }, self?: { heal?, cleanse?, guard?, counterFull?, aim? } }`
- `attack`이 있으면 공격 판정(명중 보정 `hit`, 피해 배율 `mult`), 맞으면 `onHit`. 없으면 판정 없이 `self`만.
- `self.cleanse: 1` 내 디버프 하나(독→출혈→약화→둔화→기절 순) 풀기, `heal` 회복, `guard` 이번 턴 회피 보정, `counterFull` 이번 턴 피하면 기본 피해 그대로 반격, `aim` 다음 공격의 치명 범위 +aim(다음 공격·강타·공격 기술에 한 번 쓰이고 사라짐).
- 강타 = `{ id: 'strike', name: '강타', cooldown: 0, attack: { hit: -4, mult: 1.5 } }`(모두 쓰는 행동, 클래스와 무관).
- 직업 기술 5개(설계 5.3 표): 방패 밀치기 `attack {hit:+2, mult:0.5}, onHit stun 1턴 100%`, 급소 찌르기 `attack {hit:0, mult:1}, onHit bleed 3턴 100%`, 재의 기도 `self {cleanse:1, heal:3}`, 겨누기 `self {aim:3}`, 되받아치기 태세 `self {guard:3, counterFull:true}`. 모두 cooldown 3.
- 쿨타임: `at.combat.cooldown`(남은 턴). 쓸 수 없을 때는 잠긴 줄 `기술 이름 · 2턴 뒤`.
- 선택지 순서: 공격, 강타, 직업 기술, 방어, 아이템, 도망.
- 검사: 기술 id 중복·없는 상태·필드 모양, 직업의 `skill`이 있는 기술(픽스처 직업은 없어도 됨).
- [ ] Step 1 (테스트 먼저): 강타의 명중·피해 범위(`the shown damage range matches the tiers` 확장), 기술 5개 각 효과, 쿨타임 잠금과 풀림, 겨누기가 다음 공격 한 번에만, 되받아치기 태세 반격 피해, `skills and aim survive a save round trip`, 검사 오류 문장.
- [ ] Step 2: 실패 확인 → Step 3: 구현 → Step 4: `npm test` 통과.

### Task 5: 적의 특징
**Files:** Create `data/traits.json`, 필요하면 `src/engine/traits.js`. Modify `src/engine/combat.js`, `src/engine/status.js`(재생), `src/engine/story.js`(검사), 픽스처. Test `tests/engine/traits.test.js`(새).
**Produces — 특징 어휘(traits.json 한 항목):** `{ id, name, onHit?: { status, turns, chance }, hardened?: true, quick?: true, regen?: n, heavy?: { every: 3, mult: 2 } }`.
- `onHit`: 적이 나를 맞히면 저항을 거쳐 상태. `hardened`: 내 스침 피해 0. `quick`: 내 회피 −2, 도망 −2(주사위 줄은 늘지 않는다 — 설계 5.5의 "두 번 공격"을 줄 수 제약에 맞춰 바꾼 것, 아래 Ruling). `regen`: 턴 끝 회복(턴 끝 한 줄에). `heavy`: 매 `every`번째 적 차례 직전 차례에 "숨을 고른다"로 예고(그 차례는 공격하지 않음), 다음 차례에 피해 × `mult`. 기절하면 일격이 한 차례 미뤄진다.
- 적 `traits: [...]`(빠져도 됨). 검사: 없는 특징·없는 상태.
- 전투 상태: `at.combat.heavy`(예고까지 남은 차례 / 예고 중).
- **Ruling(계획):** "빠름"을 두 번 공격 대신 회피·도망 −2로 — 두 번 공격은 주사위 줄이 늘어 3장 제약(한 턴 +1줄)을 깬다.
- [ ] Step 1 (테스트 먼저): 특징마다 효과, 큰 일격 예고→일격, 기절이 일격을 미룸, `heavy telegraph survives a save round trip`, 재생이 턴 끝 줄에 묶임, 검사.
- [ ] Step 2: 실패 확인 → Step 3: 구현 → Step 4: `npm test` 통과.

### Task 6: 해독약·붕대, 무기 효과
**Files:** Modify `data/items.json`(해독약 `antidote`, 붕대 `bandage`: consumable, `cure`, 붕대 `heal: 1`, `shop` 범위), `src/engine/combat.js`(아이템 메뉴), `src/engine/run.js`(`useItem`·불가 이유 "싸움 중에만"), `src/engine/story.js`(검사: `cure` 상태 id, 무기 `onHit`·`verb`), `tests/engine/story-data.test.js`(스테이지 작업의 "새 아이템은 shop 없음" 단언에서 `antidote`·`bandage`를 뺀다). Test `tests/engine/combat.test.js`.
- 무기 `onHit: { status, turns, chance }`(하나 이하): 뼈 칼 출혈 25%, 검은 단검 독 25%, 쇠망치 기절 15%. 무기 `verb`(선택, 없으면 "벤다").
- [ ] Step 1 (테스트 먼저): 해독약이 독만, 붕대가 출혈+1회복, 싸움 밖에서는 못 씀(이유 문구), 무기 onHit, 검사.
- [ ] Step 2: 실패 확인 → Step 3: 구현 → Step 4: `npm test`·`npm run validate` 통과.

### Task 7: 콘텐츠 — 적 34마리 특징, 무기 동사, 상태 글
**Files:** Modify `data/enemies.json`(모두 `traits` 1~2개), `data/traits.json`(실제 특징 목록: 설계 5.5 예 + 다듬기), `data/items.json`(무기 `verb`), `tests/engine/story-data.test.js`.
- 1층 적은 단순한 특징 하나(onHit 낮은 확률 정도), 깊을수록 위험한 특징(heavy, hardened, 기절). 층마다 특징이 고르게(같은 층 적들이 같은 특징만 갖지 않게).
- [ ] Step 1 (테스트 먼저): `every enemy has 1-2 known traits`, `floor-1 enemies have no heavy/hardened/stun traits`, `weapons with onHit have at most one and a known status`.
- [ ] Step 2: 실패 확인 → Step 3: 데이터 → Step 4: `npm test`·`npm run validate` 통과.

### Task 8: 밸런스 — 똑똑한 정책, 수치 다시 잡기
**Files:** Modify `scripts/simulate.js`(전투 정책), `data/enemies.json`(체력·방어·공격 목표값·피해 — 층별 경험치·금화 그대로), 필요하면 `data/skills.json`·`data/traits.json` 수치.
- 똑똑한 정책: 기술이 준비되면 상황에 맞게(밀치기·급소는 명중 50%↑일 때, 기도는 디버프가 있거나 체력 ⅔ 아래, 겨누기는 다음 공격이 명중 60%↑일 때, 태세는 적이 예고 중일 때), 강타는 명중 60%↑이고 적 체력이 공격 피해 깊이보다 많을 때, 예고 중인 적에게는 방어, 독·출혈이면 해독약·붕대, 체력 ⅓ 아래면 회복.
- 5층 전투 실험을 두 정책으로(같은 가방·같은 시드), 평균 턴 수.
- 목표(설계 5.7): 똑똑한 정책으로 평균 턴 3~6, 5층 생존 가방 평균 ≥ 80%(직업마다), 똑똑한 정책 − 공격만 ≥ 10%p, v2 5.12, 길별 사망률 차이 ≤ 10%p. 맞추는 손잡이: 적 수치, 특징 확률, 상태 지속. 세 번 맞춰도 못 맞추면 숫자를 보고하고 멈춘다.
- [ ] Step 1: 정책·실험 구현 → Step 2: `node scripts/simulate.js 1000` → Step 3: 맞추기(최대 3회) → Step 4: `npm test`·`npm run validate` 통과, 결과를 ledger와 설계 문서 "결과" 한 줄에.
