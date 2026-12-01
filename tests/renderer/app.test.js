// 화면(renderer/app.js)을 앱을 띄우지 않고 확인한다. jsdom으로 index.html을 열고,
// 메인 프로세스 자리에는 진짜 게임 규칙(src/engine)을 그대로 물린 가짜 api를 둔다.
// 창 자체의 동작(작업 표시줄로 숨기기, 덮개가 그려진 뒤 최소화)은 tests/e2e에 남아 있다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { loadStory } = require('../../src/engine/story');
const { startRun, beginDescent, choose, giveUp, viewOf, useItem } = require('../../src/engine/run');

const ROOT = path.join(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const APP_JS = fs.readFileSync(path.join(ROOT, 'renderer', 'app.js'), 'utf8');
const story = loadStory(path.join(ROOT, 'tests', 'fixtures', 'story-min'));
const OPENING = '등불 하나를 들고 계단을 내려갔다.';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error(`timed out: ${fn}`);
    await tick(20);
  }
}

// 시드 8: 용병을 고르면 갈림길의 2번이 '서쪽 굴'이고 그 길의 첫 사건이 '굴쥐 떼'라, '1'(용병) → '2'(서쪽 굴) → '1'(맞선다)이면 전투에 들어간다.
// over: 용병을 고른 뒤의 판에 덮어쓸 값으로 시작한다(예: { hp: 10 }, { at: { event, step } }).
async function boot(t, { seed = 8, settings = { captureProtection: true }, over, records = [] } = {}) {
  const fresh = () => startRun(story, { seed, unlockedClassIds: ['sellsword'] });
  let run = over ? { ...beginDescent(story, fresh(), 'sellsword'), ...over } : fresh();
  const calls = [];
  let onCover;
  let onUncover;
  const dom = new JSDOM(HTML, { runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close());
  const w = dom.window;
  const view = () => viewOf(story, run);
  w.api = {
    view: async () => view(),
    choose: async (id) => { // main.js의 game:choose와 같다: 끝난 판의 '1'은 새 판
      calls.push(id);
      run = run.ended ? (id === '1' ? fresh() : run) : choose(story, run, String(id));
      return view();
    },
    giveUp: async () => { run = giveUp(story, run); return view(); },
    useItem: async (n) => { calls.push(`use:${n}`); run = useItem(story, run, Number(n)); return view(); },
    records: async () => records,
    settings: async () => settings,
    setSettings: async (patch) => Object.assign(settings, patch),
    hide: () => { calls.push('hide'); onCover(); }, // 메인이 'ui:cover'를 보내는 것까지 흉내 낸다
    close: () => {},
    covered: () => {},
    onCover: (cb) => { onCover = cb; },
    onUncover: (cb) => { onUncover = cb; },
  };
  w.eval(APP_JS);
  await tick();
  const $ = (id) => w.document.getElementById(id);
  const all = (sel) => [...w.document.querySelectorAll(sel)];
  const key = async (k) => { w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: k })); await tick(); };
  const click = async (id) => { $(id).click(); await tick(); };
  return { $, all, key, click, calls, view, settings, uncover: () => onUncover() };
}

const texts = (s, sel) => s.all(sel).map((e) => e.textContent);

async function intoFight(s) {
  await s.key('1'); // 용병
  await s.key('2'); // 갈림길: 서쪽 굴 → 굴쥐 떼
  await s.key('1'); // 맞선다 → 전투
}

async function turnDiceOn(s) {
  await s.click('settingsBtn');
  await s.click('diceSetting');
  await s.click('settingsBtn'); // 닫기
}

test('the class pick leads to a fork and a number picks a path', async (t) => {
  const s = await boot(t);
  await s.key('1'); // 용병
  assert.equal(s.$('place').textContent, '지하 1층 · 갈림길');
  assert.deepEqual(texts(s, '.choice .label'), ['1. 동쪽 굴 — 마른 바람이 분다', '2. 서쪽 굴 — 물 떨어지는 소리가 난다', '0. 가방 보기']);
  await s.key('2');
  assert.equal(s.$('place').textContent, '지하 1층 · 굴쥐 떼');
  assert.ok(texts(s, '.sys').includes('— 서쪽 굴 —'));
});

test('a level-up screen lists stats with their current value and locks capped ones', async (t) => {
  const s = await boot(t, { over: { at: { levelUp: true }, pendingLevels: 1, stats: { str: 20, agi: 1, per: 0, wil: 0 }, path: 'f1-west', usedEvents: ['f1-rats'] } });
  assert.equal(s.$('place').textContent, '지하 1층');
  assert.deepEqual(texts(s, '.choice .label'), ['1. 민첩 +1', '2. 감지 +1', '3. 의지 +1', '0. 가방 보기']);
  assert.deepEqual(texts(s, '.choice .note'), ['지금 +1', '지금 +0', '지금 +0']);
  assert.deepEqual(texts(s, '.locked'), ['힘 +1상한 +20']);
  await s.key('1'); // 민첩 +1 → 같은 길의 다음 사건
  assert.match(s.$('place').textContent, /^지하 2층 · .+/); // 사건이 끝난 것으로 치고 다음 층
  assert.notEqual(s.$('place').textContent, '지하 1층 · 갈림길');
});

test('the shop lists prices, shows gold at the bottom right, and locks what cannot be bought', async (t) => {
  const s = await boot(t, { over: { at: { shop: { merchant: 'peddler', stock: ['leather-vest', 'dagger'], selling: false } }, gold: 6, floor: 5 } });
  assert.equal(s.$('place').textContent, '지하 5층 · 쉼터');
  assert.deepEqual(texts(s, '.choice .label'), ['1. 단검', '2. 판다', '3. 떠난다', '0. 가방 보기']);
  assert.equal(texts(s, '.choice .note')[0], '5닢 · 피해 3 · 민첩');
  assert.deepEqual(texts(s, '.locked'), ['가죽 덧옷7닢 · 받는 피해 -1 · 금화가 모자라다']);
  assert.equal(s.$('choices').children[1].className, 'locked'); // 잠긴 진열품은 진열품 바로 뒤, 판다 앞
  assert.equal(s.$('choices').lastElementChild.className, 'gold');
  assert.equal(s.$('choices').lastElementChild.textContent, '금화 6');
  await s.key('1'); // 단검을 산다
  assert.equal(s.$('choices').lastElementChild.textContent, '금화 1');
});

test('the bag popup shows level, xp and the worn armor', async (t) => {
  const { XP_TO_NEXT } = require('../../src/engine/growth');
  const s = await boot(t, { over: { bag: ['short-sword', 'leather-vest'], level: 3, xp: 4 } });
  await s.key('0');
  const text = s.$('sheet').textContent;
  assert.ok(text.includes(`레벨 3 · 경험치 4/${XP_TO_NEXT[3]}`), text);
  assert.ok(text.includes('받는 피해 -1'), text);
  assert.equal(s.all('#sheet em').length, 2); // 짧은 검과 가죽 덧옷 모두 '사용 중'
  assert.ok(text.includes('명중 +3 · 피해 2~6 · 회피 +1 · 치명 20 · 방어 1'), text);
});

test('starts with the opening and the class pick', async (t) => {
  const s = await boot(t, { seed: 1 });
  assert.equal(s.all('#chat .gm')[0].textContent, OPENING);
  assert.deepEqual(texts(s, '.choice .label'), ['1. 용병']);
  assert.deepEqual(texts(s, '.choice .note'), ['힘 +3 · 민첩 +1 · 감지 +0 · 의지 +0 · 체력 22 · 짧은 검, 물약']); // 고르기 전에 직업이 보인다
  assert.equal(s.$('place').textContent, '계단 위'); // '지하 0층'은 보이지 않는다
});

test('a fight shows the enemy health above the choices, and defend says what it does', async (t) => {
  const s = await boot(t);
  await s.key('1'); // 용병
  await s.key('2'); // 갈림길: 서쪽 굴 → 굴쥐 떼
  assert.equal(s.all('.foe').length, 0);
  await s.key('1'); // 맞선다 → 전투
  assert.equal(s.$('choices').firstElementChild.textContent, '굴쥐 떼 · 체력 5/5');
  assert.deepEqual(texts(s, '.choice .note'), ['명중 70% · 피해 2~6', '명중 50% · 피해 3~9', '명중 80% · 피해 1~3', '피하면 반격 2 피해']);
  assert.equal(s.all('.choice .note')[3].parentElement.querySelector('.label').textContent, '4. 방어');
});

test('a choice that needs something missing is shown dimmed, without a number, and cannot be picked', async (t) => {
  const s = await boot(t, { over: { at: { event: 'f1-rusty-door', step: 'door' } } });
  assert.deepEqual(texts(s, '.choice .label'), ['1. 물러선다', '0. 가방 보기']);
  assert.deepEqual(texts(s, '.locked'), ['자물쇠를 딴다자물쇠 따개 필요']);
  assert.equal(s.$('choices').children[1].className, 'locked'); // '가방 보기' 앞에 온다
  s.all('.locked')[0].click();
  await tick();
  assert.deepEqual(s.calls, []);
});

test('a number key chooses, and a checked choice shows its chance bar', async (t) => {
  const s = await boot(t);
  await intoFight(s);
  assert.equal(s.$('place').textContent, '지하 1층 · 굴쥐 떼');
  assert.equal(s.$('hp').textContent, '체력 22/22');
  const attack = s.all('.choice')[0];
  assert.match(attack.textContent, /^1\. 공격.*성공 70%.*실패 30%/);
  assert.equal(attack.querySelector('.ok').style.width, '70%');
  assert.equal(s.all('.choice').find((c) => c.textContent.startsWith('5. 아이템')).querySelector('.pr'), null);
});

test('0 opens the bag and status popup and adds nothing to the chat', async (t) => {
  const s = await boot(t);
  await s.key('1'); // 용병
  const lines = s.all('#chat > *').length;
  await s.key('0');
  assert.equal(s.$('sheet').hidden, false);
  const text = s.$('sheet').textContent;
  for (const part of ['용병', '힘 +3', '체력 22/22', '금화 0', '등불', '짧은 검', '사용 중', '물약']) assert.ok(text.includes(part), `${part} in: ${text}`);
  assert.equal(s.all('#chat > *').length, lines);
  assert.deepEqual(s.calls, ['1']); // 0은 메인에 가지 않는다
  await s.key('1'); // 팝업이 열려 있는 동안 선택은 막힌다
  assert.deepEqual(s.calls, ['1']);
  await s.key('0'); // 같은 키로 닫는다
  assert.equal(s.$('sheet').hidden, true);
  s.all('.choice').at(-1).click(); // '0. 가방 보기' 선택지를 눌러도 열린다
  await tick();
  assert.equal(s.$('sheet').hidden, false);
  await s.click('sheet'); // 팝업을 누르면 닫힌다
  assert.equal(s.$('sheet').hidden, true);
});

test('a healing item is used from the bag popup, and the popup stays open with fresh contents', async (t) => {
  const s = await boot(t, { over: { hp: 10 } });
  assert.equal(s.$('hp').textContent, '체력 10/22');
  const lines = s.all('#chat > *').length;
  await s.key('0');
  assert.deepEqual(texts(s, '#sheet .use'), ['쓰기']); // 물약만. 무기에는 없다
  s.all('#sheet .use')[0].click();
  await tick();
  assert.deepEqual(s.calls, ['use:1']);
  assert.equal(s.$('sheet').hidden, false, '쓰기를 눌러도 팝업은 닫히지 않는다');
  assert.equal(s.$('hp').textContent, '체력 16/22');
  assert.ok(s.$('sheet').textContent.includes('체력 16/22'));
  assert.ok(!s.$('sheet').textContent.includes('물약'));
  assert.equal(s.all('#sheet .use').length, 0);
  assert.equal(s.all('#chat > *').length, lines + 1);
  assert.equal(s.all('#chat .sys').at(-1).textContent, '물약을 썼다. 체력 +6');
});

test('at full health or in a fight the bag popup shows why the item cannot be used, not a button', async (t) => {
  const s = await boot(t);
  await s.key('1'); // 용병, 체력 22/22
  await s.key('0');
  assert.equal(s.all('#sheet .use').length, 0);
  assert.deepEqual(texts(s, '#sheet .blocked'), ['체력이 가득하다']); // 물약에만
  await s.key('0');
  await s.key('2'); // 갈림길: 서쪽 굴 → 굴쥐 떼
  await s.key('1'); // 맞선다 → 전투
  await s.key('0');
  assert.equal(s.all('#sheet .use').length, 0);
  assert.deepEqual(texts(s, '#sheet .blocked'), ['싸움 중에는 전투의 아이템으로 쓴다']);
});

test('escape ends as 귀환, and records show the start floor only when deeper than 1', async (t) => {
  const rec = (floor, start) => ({ first: 'a', last: 'b', end: 'escape', floor, date: '2026-11-30T00:00:00Z', ...(start ? { start } : {}) });
  const s = await boot(t, { records: [rec(12, 11), rec(3, 1), rec(2)] });
  await s.click('recordsBtn');
  await until(() => s.all('#records small').length === 3);
  const metas = s.all('#records small').map(e => e.textContent);
  assert.ok(metas[0].endsWith('지하 12층 · 귀환 · 11층부터'), metas[0]);
  assert.ok(metas[1].endsWith('지하 3층 · 귀환'), metas[1]);
  assert.ok(metas[2].endsWith('지하 2층 · 귀환'), metas[2]);
});

test('Esc hides even with a panel open, and input is ignored while covered', async (t) => {
  const s = await boot(t);
  await s.click('recordsBtn');
  assert.equal(s.$('records').hidden, false);
  await s.key('Escape');
  assert.deepEqual(s.calls, ['hide']);
  assert.equal(s.$('cover').hidden, false);
  await s.key('1'); // 덮개가 떠 있는 동안은 버려진다
  assert.deepEqual(s.calls, ['hide']);
  s.uncover();
  assert.equal(s.$('cover').hidden, true);
});

test('the first key after the ending appears does not start a new run', async (t) => {
  const s = await boot(t, { seed: 1 });
  await s.key('1'); // 용병
  await s.click('settingsBtn');
  await s.click('giveUp');
  assert.equal(s.all('.ending').length, 1);
  assert.deepEqual(texts(s, '.choice'), ['1. 새 판']);
  await s.key('1'); // 연타: 마지막 문장이 넘어가면 안 된다
  assert.deepEqual(s.calls, ['1']);
  assert.equal(s.all('.ending').length, 1);
  await tick(1250);
  await s.key('1');
  assert.equal(s.all('.ending').length, 0);
  assert.deepEqual(texts(s, '.choice .label'), ['1. 용병']);
});

test('dice popup is off by default', async (t) => {
  const s = await boot(t);
  await intoFight(s);
  await s.key('1'); // 공격
  assert.equal(s.$('dice').hidden, true);
  assert.ok(s.all('#chat .roll').length > 0);
  assert.equal(s.all('#chat > *').length, s.view().transcript.length);
});

test('dice popup spins, holds back the roll line, and lands on the roll', async (t) => {
  const s = await boot(t);
  await intoFight(s);
  await turnDiceOn(s);
  assert.equal(s.settings.diceAnimation, true);
  const rolls = s.all('#chat .roll').length;
  await s.key('1'); // 공격
  assert.equal(s.$('dice').hidden, false);
  assert.match(s.$('diceNum').textContent, /^([1-9]|1\d|20)$/);
  assert.equal(s.$('diceLine').textContent, '');
  assert.equal(s.all('#chat .roll').length, rolls, '장면이 끝나기 전에는 결과 줄이 보이지 않는다');
  assert.equal(s.$('hp').textContent, '체력 22/22', '체력도 장면이 끝난 뒤에 바뀐다');

  await until(() => s.$('diceLine').textContent !== ''); // 숫자가 멈추고 판정 줄이 뜬다
  const rolled = s.view().transcript.filter((l) => l.who === 'roll')[rolls].text;
  assert.equal(s.$('diceNum').textContent, rolled.match(/\d+/)[0]);
  assert.equal(`⬢ ${s.$('diceLine').textContent}`, rolled);
  assert.equal(s.$('diceLine').className, rolled.endsWith('성공') ? 'ok-t' : 'ng-t');

  await until(() => s.all('#chat > *').length === s.view().transcript.length); // 남은 장면까지 끝나면 모두 그려진다
  assert.equal(s.$('dice').hidden, true);
});

test('a key during the dice popup skips it without choosing', async (t) => {
  const s = await boot(t);
  await intoFight(s);
  await turnDiceOn(s);
  const before = s.calls.length;
  await s.key('1'); // 공격
  assert.equal(s.$('dice').hidden, false);
  await s.key('1'); // 장면만 넘긴다
  assert.equal(s.$('dice').hidden, true);
  assert.equal(s.calls.length, before + 1);
  assert.equal(s.all('#chat > *').length, s.view().transcript.length);
});

test('a click on the dice popup skips it', async (t) => {
  const s = await boot(t);
  await intoFight(s);
  await turnDiceOn(s);
  await s.key('1'); // 공격
  assert.equal(s.$('dice').hidden, false);
  await s.click('dice');
  assert.equal(s.$('dice').hidden, true);
  assert.equal(s.all('#chat > *').length, s.view().transcript.length);
});

test('Esc during the dice popup stops it at once and hides', async (t) => {
  const s = await boot(t);
  await intoFight(s);
  await turnDiceOn(s);
  await s.key('1'); // 공격
  assert.equal(s.$('dice').hidden, false);
  await s.key('Escape');
  assert.equal(s.$('dice').hidden, true);
  assert.equal(s.calls.at(-1), 'hide');
  assert.equal(s.$('cover').hidden, false);
  s.uncover();
  assert.equal(s.all('#chat > *').length, s.view().transcript.length); // 다시 굴리지 않고 저장된 결과 그대로
});

test('statuses show on the foe row, and on a row of mine only when I have any', async (t) => {
  const s = await boot(t, { over: { at: { combat: { enemy: story.enemies['cave-rat'], hp: 5, then: null, event: 'f1-rats', itemMenu: false, foeStatus: { bleed: 2 }, meStatus: { poison: 2 } } } } });
  assert.deepEqual(texts(s, '.foe'), ['굴쥐 떼 · 체력 5/5 · 출혈 2', '나 · 독 2']);
});

test('records and endings without an epilogue still draw, and ones with it show the lines', async (t) => {
  const base = { first: 'a', last: 'b', end: 'death', floor: 3, date: '2026-11-30T00:00:00Z' };
  const s = await boot(t, { records: [{ ...base, epilogue: ['그날 하나.', '사람들 둘.'] }, base] });
  await s.click('recordsBtn');
  await until(() => s.all('#records .rec').length === 2);
  const recs = s.all('#records .rec');
  assert.deepEqual([...recs[0].querySelectorAll('.epilogue')].map(e => e.textContent), ['그날 하나.', '사람들 둘.']);
  assert.equal(recs[1].querySelectorAll('.epilogue').length, 0);
  assert.ok(recs[1].querySelector('small'));
});

// 끝난 판을 바로 띄워 끝 카드만 확인한다
const endedOver = (ended) => ({ at: { done: true }, transcript: [{ who: 'gm', text: ended.first }, { who: 'gm', text: ended.last }], ended });

test('the ending card draws the epilogue lines after first and last', async (t) => {
  const s = await boot(t, { over: endedOver({ end: 'death', first: '처음.', last: '끝.', epilogue: ['후일담 하나.', '후일담 둘.'] }) });
  await until(() => s.all('.ending').length === 1);
  const kids = [...s.all('.ending')[0].children].map(e => [e.className, e.textContent]);
  assert.deepEqual(kids, [['first', '처음.'], ['last', '끝.'], ['epilogue', '후일담 하나.'], ['epilogue', '후일담 둘.']]);
});

test('an ending card without an epilogue still draws first and last', async (t) => {
  const s = await boot(t, { over: endedOver({ end: 'death', first: '처음.', last: '끝.' }) });
  await until(() => s.all('.ending').length === 1);
  const kids = [...s.all('.ending')[0].children].map(e => [e.className, e.textContent]);
  assert.deepEqual(kids, [['first', '처음.'], ['last', '끝.']]);
  assert.equal(s.all('.epilogue').length, 0);
});
