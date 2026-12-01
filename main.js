// main.js — 앱 수명주기와 IPC 연결. 게임 규칙은 src/engine, 창 동작은 src/window.js에 있다.
const { app, BrowserWindow, ipcMain, screen, globalShortcut, Menu, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { loadStory, validateStory } = require('./src/engine/story');
const { startRun, resumeRun, choose, giveUp, viewOf, useItem } = require('./src/engine/run');
const { finalizeRecord, unlockedClassIds, deepestGate } = require('./src/engine/records');
const { openStores } = require('./src/store');
const {
  applySettings, hideToTaskbar, showFromTaskbar, toggleVisible, registerHotkey, createMainWindow,
} = require('./src/window');

let win = null;
let story;
let stores;
let run;
let records;

const newRun = () => startRun(story, {
  seed: Number(process.env.LAST_VERSE_SEED) || Date.now() >>> 0,
  unlockedClassIds: unlockedClassIds(story, records),
  waypoint: deepestGate(records),
});

// 바뀔 때마다 바로 저장한다. 끝난 판은 여기서 기록으로 옮겨진다.
function commit(next) {
  ({ records, run } = finalizeRecord(records, next, new Date()));
  stores.records.set('list', records); // 기록을 먼저: 둘 사이에서 죽어도 시가 사라지지 않는다
  stores.run.store = run;
  return viewOf(story, run);
}

// 렌더러는 'ui:cover'를 받아 덮개를 그린 뒤 'ui:covered'로 답한다.
const waitCovered = () => new Promise((resolve) => ipcMain.once('ui:covered', resolve));

function start() {
  app.setAppUserModelId('com.wuid0801.last-verse');
  // 설치본에서는 기본 메뉴를 없앤다. 메뉴줄은 안 보여도 Ctrl+W·Ctrl+R 같은 단축키는 살아 있다.
  if (app.isPackaged) Menu.setApplicationMenu(null);
  // 권한이 필요한 웹 기능을 쓰지 않는다. Electron은 따로 정하지 않으면 허락한다.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));

  const customStory = process.env.LAST_VERSE_STORY; // 개발·e2e용 이야기
  story = loadStory(customStory || path.join(__dirname, 'data'));
  // 깨진 이야기가 저장된 판을 덮어쓰지 않도록, 저장소를 열기 전에 막는다.
  const errors = validateStory(story);
  if (errors.length) throw new Error(`이야기 데이터 오류:\n${errors.join('\n')}`);
  // 다른 이야기로 띄울 때는 저장소를 따로 둔다 — 진짜 진행 중인 판을 지우지 않는다.
  stores = openStores(customStory ? path.join(app.getPath('userData'), 'dev') : app.getPath('userData'));
  records = stores.records.get('list', []);
  commit(resumeRun(story, stores.run.store) || newRun());

  ipcMain.handle('game:view', () => viewOf(story, run));
  ipcMain.handle('game:choose', (_e, id) => {
    const choice = String(id);
    if (!run.ended) return commit(choose(story, run, choice));
    return commit(choice === '1' ? newRun() : run); // 끝난 판의 선택지는 '1. 새 판'뿐이다
  });
  ipcMain.handle('game:new', () => commit(run.ended ? newRun() : run)); // 진행 중인 판은 기록 없이 버리지 않는다
  ipcMain.handle('game:giveUp', () => commit(giveUp(story, run)));
  ipcMain.handle('game:useItem', (_e, n) => commit(useItem(story, run, Number(n)))); // 쓸 수 없는 칸이면 그대로
  ipcMain.handle('records:list', () => records);
  ipcMain.handle('settings:get', () => stores.config.get('settings'));
  ipcMain.handle('settings:set', (_e, patch) => {
    const settings = { ...stores.config.get('settings') };
    if (typeof patch?.captureProtection === 'boolean') settings.captureProtection = patch.captureProtection;
    if (typeof patch?.diceAnimation === 'boolean') settings.diceAnimation = patch.diceAnimation;
    stores.config.set('settings', settings);
    applySettings(win, settings);
    return settings;
  });
  ipcMain.on('win:hide', () => hideToTaskbar(win, waitCovered));
  ipcMain.on('win:close', () => win.close());

  win = createMainWindow({
    BrowserWindow,
    screen,
    bounds: stores.config.get('bounds'),
    settings: stores.config.get('settings'),
    onBounds: (b) => stores.config.set('bounds', b),
  });
  // 화면 프로세스가 죽으면 테두리 없는 빈 창만 남아 빠져나오기 어렵다. 다시 띄우되 1분 안의 두 번째부터는 되풀이하지 않는다.
  let reloadedAt = -Infinity;
  win.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit' || win.isDestroyed() || Date.now() - reloadedAt < 60000) return;
    reloadedAt = Date.now();
    win.webContents.reload();
  });
  win.loadFile(path.join(__dirname, 'index.html'));

  registerHotkey(globalShortcut, () => toggleVisible(win, waitCovered));
}

// 한 번만 실행한다. 두 번째 실행은 떠 있는 창을 연다. 잠금은 userData마다 걸리므로 e2e의 --user-data-dir와 겹치지 않는다.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) showFromTaskbar(win); });
  // 시작하다 실패하면 창 없이 프로세스만 남아 잠금을 쥔다 — 남기고 끝낸다(오류 상자는 소리가 나서 쓰지 않는다).
  app.whenReady().then(start).catch((e) => {
    console.error(e);
    try {
      const dir = app.getPath('userData');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'startup-error.log'), `${e.stack || e}\n`);
    } catch { /* 로그를 못 남겨도 끝내는 것이 먼저다 */ }
    app.quit();
  });
}

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
