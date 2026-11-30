// 실제 앱을 띄워 확인한다. 테스트마다 임시 --user-data-dir를 써서 사용자의 저장 판·기록을 건드리지 않는다.
// 시드: 기본 1. 시드 8은 용병을 고른 뒤 갈림길 2번 '서쪽 굴'의 첫 사건이 '굴쥐 떼'라, '맞선다'면 전투(판정 막대)에 닿는다.
// 시드 44는 갈림길 1번 길의 첫 사건이 '굴쥐 떼'이고 방어로 싸움을 이어 간다(재시작 뒤 이어 싸우기 테스트).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const STORY = path.join(ROOT, 'tests', 'fixtures', 'story-min');
const ELECTRON = createRequire(import.meta.url)('electron');
const OPENING = '등불 하나를 들고 계단을 내려갔다.';

// 임시 폴더 하나에 앱을 여러 번 띄울 수 있다(재실행 확인). 끝나면 앱을 모두 닫고 폴더를 지운다.
function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-e2e-'));
  const apps = [];
  t.after(async () => {
    for (const a of apps) await a.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  return async (seed = 1) => {
    // 스위치는 앱 경로보다 앞에 둔다. 뒤에 두면 앱 인자로 취급돼 무시된다(stock-widget tests/_paths.mjs).
    const app = await electron.launch({
      executablePath: ELECTRON,
      args: [`--user-data-dir=${dir}`, ROOT],
      env: { ...process.env, LAST_VERSE_STORY: STORY, LAST_VERSE_SEED: String(seed) },
      timeout: 40000,
    });
    apps.push(app);
    const page = await app.firstWindow();
    await page.locator('.choice').first().waitFor();
    return { app, page };
  };
}

// 창 메서드 하나를 메인 프로세스에서 부른다. 예: win(app, 'isMinimized')
const win = (app, method) => app.evaluate(({ BrowserWindow }, m) => BrowserWindow.getAllWindows()[0][m](), method);

async function until(fn, ms = 5000) {
  const end = Date.now() + ms;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error(`timed out: ${fn}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

// 숫자 키 하나를 누르고 대화가 늘어날 때까지 기다린다.
async function press(page, key) {
  const n = await page.locator('#chat > *').count();
  await page.keyboard.press(key);
  await page.waitForFunction((k) => document.querySelectorAll('#chat > *').length > k, n);
}

const texts = (page, sel) => page.locator(sel).allTextContents();

// setSkipTaskbar에는 읽는 함수가 없어서, 부른 값을 적어 둔다.
const spySkipTaskbar = (app) => app.evaluate(({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows()[0];
  const real = w.setSkipTaskbar.bind(w);
  globalThis.skipCalls = [];
  w.setSkipTaskbar = (v) => { globalThis.skipCalls.push(v); real(v); };
});
const skipCalls = (app) => app.evaluate(() => globalThis.skipCalls);

const snapshot = (page) => page.evaluate(() => ({
  place: document.getElementById('place').textContent,
  hp: document.getElementById('hp').textContent,
  chat: [...document.querySelectorAll('#chat > *')].map((e) => [e.className, e.textContent]),
  choices: [...document.querySelectorAll('.choice')].map((e) => e.textContent),
}));

test('starts with opening and class pick', async (t) => {
  const { page } = await sandbox(t)();
  assert.equal(await page.locator('#chat .gm').first().textContent(), OPENING);
  assert.deepEqual(await texts(page, '.choice .label'), ['1. 용병']);
  assert.equal(await page.locator('#place').textContent(), '계단 위'); // '지하 0층'은 보이지 않는다
});

test('number key chooses and shows chance bars', async (t) => {
  const { page } = await sandbox(t)(8);
  // 빠른 연타: 답이 오기 전의 두 번째 '1'은 버려진다. 아니면 다음 사건의 1번 '맞선다'까지 골라진다.
  await page.evaluate(() => ['1', '1'].forEach((key) => document.dispatchEvent(new KeyboardEvent('keydown', { key }))));
  await page.locator('#chat .me').waitFor();
  const mine = (await page.evaluate(() => window.api.view())).transcript.filter((l) => l.who === 'me');
  assert.deepEqual(mine.map((l) => l.text), ['용병']);
  assert.equal(await page.locator('#chat .me').last().textContent(), '용병');
  assert.equal(await page.locator('#place').textContent(), '지하 1층 · 갈림길');
  assert.equal(await page.locator('#hp').textContent(), '체력 22/22');

  await press(page, '2'); // 갈림길: 서쪽 굴 → 굴쥐 떼
  await press(page, '1'); // 맞선다 → 전투
  const attack = page.locator('.choice').first();
  assert.match(await attack.textContent(), /^1\. 공격.*성공 70%.*실패 30%/);
  assert.equal(await attack.locator('.ok').evaluate((e) => e.style.width), '70%');
  assert.equal(await attack.locator('.ng').evaluate((e) => e.style.width), '30%');
  assert.equal(await page.locator('.choice', { hasText: '3. 아이템' }).locator('.pr').count(), 0); // 판정 없는 선택지
});

test('Esc covers then minimizes', async (t) => {
  const { app, page } = await sandbox(t)();
  await spySkipTaskbar(app);
  await page.keyboard.press('Escape');
  await page.locator('#cover').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#cover').textContent(), '.');
  await until(() => win(app, 'isMinimized'));
  assert.ok((await skipCalls(app)).includes(false), '최소화하는 동안 작업 표시줄에 버튼이 있어야 한다');
});

test('taskbar restore uncovers', async (t) => {
  const { app, page } = await sandbox(t)();
  await press(page, '1');
  const before = await snapshot(page);
  await spySkipTaskbar(app);
  await page.keyboard.press('Escape');
  await until(() => win(app, 'isMinimized'));
  // 덮개가 떠 있는 동안 입력은 무시된다. 최소화된 창에는 keyboard.press가 닿지 않아 페이지 안에서 직접 보낸다.
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: '1' })));

  await win(app, 'restore'); // 작업 표시줄 버튼을 누른 것과 같다
  await page.locator('#cover').waitFor({ state: 'hidden' });
  await page.locator('#chat .gm').first().waitFor({ state: 'visible' });
  assert.equal((await page.evaluate(() => window.api.view())).transcript.length, before.chat.length);
  assert.deepEqual(await snapshot(page), before);
  assert.equal((await skipCalls(app)).at(-1), true, '열린 뒤에는 작업 표시줄 버튼이 다시 사라진다');
});

test('resumes mid-combat after restart', async (t) => {
  const launch = sandbox(t);
  let { app, page } = await launch(44);
  await press(page, '1'); // 용병
  await press(page, '1'); // 갈림길: 1번 길 → 굴쥐 떼
  await press(page, '1'); // 맞선다 → 굴쥐 떼(체력 5)
  await press(page, '2'); // 방어: 피해가 주사위에 따라 달라 공격은 한 번에 쓰러뜨릴 수 있다. 방어는 싸움을 이어 간다
  await page.locator('#chat .gm', { hasText: '몸을 낮추고 막을 자세를 잡는다.' }).waitFor();
  const before = await snapshot(page);
  const foeBefore = (await page.evaluate(() => window.api.view())).foe;
  await app.close();

  ({ app, page } = await launch(44));
  assert.deepEqual(await snapshot(page), before);
  assert.deepEqual((await page.evaluate(() => window.api.view())).foe, foeBefore); // 적 체력이 이어졌다(주사위와 무관)
  assert.ok(await page.evaluate(() => {
    const c = document.getElementById('chat');
    return c.scrollHeight > c.clientHeight && c.scrollTop + c.clientHeight >= c.scrollHeight - 1;
  }), '넘치는 대화는 맨 아래(마지막 글)가 보인다');
});

test('game over shows first and last line and records them', async (t) => {
  const { app, page } = await sandbox(t)();
  await press(page, '1');
  await page.click('#settingsBtn');
  await page.click('#giveUp');

  const last = '등불을 쥔 채 계단 앞에 앉았다. 더는 내려가지 않았다.';
  await page.locator('.ending').waitFor();
  // 마지막으로 고른 선택(직업)부터의 대화가 카드 위에 남는다
  assert.equal(await page.locator('#chat .me').last().textContent(), '용병');
  assert.equal(await page.locator('#chat > .ending').count(), 1);
  assert.equal(await page.locator('#place').textContent(), '지하 1층'); // 끝난 판은 장소가 비어 ' · '가 붙지 않는다
  assert.equal(await page.locator('.ending .first').textContent(), OPENING);
  assert.equal(await page.locator('.ending .last').textContent(), last);
  assert.deepEqual(await texts(page, '.choice'), ['1. 새 판']);

  await page.click('#recordsBtn');
  const rec = page.locator('#records .rec');
  await rec.first().waitFor();
  assert.equal(await rec.count(), 1);
  assert.deepEqual(await texts(page, '#records .rec p'), [OPENING, last]);
  assert.match(await rec.locator('small').textContent(), /지하 1층 · 포기$/);

  await page.click('#recordsBtn'); // 패널은 버튼으로 닫는다
  await page.locator('#records').waitFor({ state: 'hidden' });
  assert.equal(await win(app, 'isMinimized'), false);

  await page.waitForTimeout(1300); // 죽은 직후 1.2초는 선택 입력을 버린다
  await page.keyboard.press('1'); // 새 판: 기록 1개로 척후가 풀린다
  await page.locator('.choice', { hasText: '2. 척후' }).waitFor();
  assert.equal(await page.locator('#chat .gm').first().textContent(), OPENING);
});

test('capture protection setting persists', async (t) => {
  const launch = sandbox(t);
  let { app, page } = await launch();
  await page.click('#settingsBtn');
  await page.locator('#settings').waitFor();
  assert.equal(await page.locator('#capture').isChecked(), true);
  assert.equal(await win(app, 'isContentProtected'), true);
  await page.click('#capture');
  await until(async () => !(await win(app, 'isContentProtected')));
  await app.close();

  ({ app, page } = await launch());
  assert.equal(await win(app, 'isContentProtected'), false);
  await page.click('#settingsBtn');
  await page.locator('#settings').waitFor();
  assert.equal(await page.locator('#capture').isChecked(), false);
});

test('Esc hides even with a panel open', async (t) => {
  const { app, page } = await sandbox(t)();
  await page.click('#recordsBtn');
  await page.locator('#records').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#cover').waitFor({ state: 'visible' });
  await until(() => win(app, 'isMinimized'));
});

test('0 opens the bag and status popup and adds nothing to the chat', async (t) => {
  const { page } = await sandbox(t)();
  await press(page, '1'); // 용병
  const lines = await page.locator('#chat > *').count();
  await page.keyboard.press('0');
  const sheet = page.locator('#sheet');
  await sheet.waitFor();
  const text = await sheet.innerText();
  for (const s of ['용병', '힘 +3', '체력 22/22', '금화 0', '등불', '짧은 검', '사용 중', '물약']) assert.ok(text.includes(s), `${s} in: ${text}`);
  assert.equal(await page.locator('#chat > *').count(), lines);
  await page.keyboard.press('0'); // 같은 키로 닫는다
  await sheet.waitFor({ state: 'hidden' });
  await page.locator('.choice', { hasText: '0. 가방 보기' }).click(); // 선택지를 눌러도 열린다
  await sheet.waitFor();
  await sheet.click(); // 팝업을 누르면 닫힌다
  await sheet.waitFor({ state: 'hidden' });
});

// 주사위 장면과 팝업의 동작은 앱을 띄우지 않는 tests/renderer/app.test.js가 확인한다.

test('the first key after the ending appears does not start a new run', async (t) => {
  const { page } = await sandbox(t)();
  await press(page, '1');
  await page.click('#settingsBtn');
  await page.click('#giveUp');
  await page.locator('.ending').waitFor();
  await page.keyboard.press('1'); // 연타: 마지막 문장이 넘어가면 안 된다
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.ending').count(), 1);
  assert.deepEqual(await texts(page, '.choice'), ['1. 새 판']);
  await page.waitForTimeout(1200);
  await page.keyboard.press('1');
  await page.locator('.ending').waitFor({ state: 'detached' });
  await page.locator('.choice', { hasText: '1. 용병' }).waitFor();
});

test('an invalid story exits with a log and leaves the saved run untouched', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-e2e-bad-'));
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'lv-e2e-empty-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    fs.rmSync(empty, { recursive: true, force: true });
  });
  const saved = path.join(dir, 'dev', 'run.json'); // LAST_VERSE_STORY를 쓰면 저장소는 userData/dev에 있다
  fs.mkdirSync(path.dirname(saved));
  fs.writeFileSync(saved, '{"keep":"me"}');
  const r = spawnSync(ELECTRON, [`--user-data-dir=${dir}`, ROOT], {
    env: { ...process.env, LAST_VERSE_STORY: empty }, timeout: 40000, encoding: 'utf8',
  });
  assert.equal(r.status, 0);
  assert.match(fs.readFileSync(path.join(dir, 'startup-error.log'), 'utf8'), /이야기 데이터 오류/);
  assert.equal(fs.readFileSync(saved, 'utf8'), '{"keep":"me"}');
});
