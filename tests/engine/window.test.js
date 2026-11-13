const test = require('node:test');
const assert = require('node:assert/strict');
const {
  reachable, HOTKEY, applySettings, hideToTaskbar, showFromTaskbar,
  toggleVisible, registerHotkey, createMainWindow,
} = require('../../src/window');

function fakeWin({ visible = true, minimized = false } = {}) {
  const calls = [];
  const win = {
    calls,
    visible,
    minimized,
    webContents: { send: (c) => calls.push(`send:${c}`) },
    setContentProtection: (v) => calls.push(`setContentProtection:${v}`),
    setSkipTaskbar: (v) => calls.push(`setSkipTaskbar:${v}`),
    setAlwaysOnTop: (v, l) => calls.push(`setAlwaysOnTop:${v}:${l}`),
    minimize: () => calls.push('minimize'),
    restore: () => calls.push('restore'),
    show: () => calls.push('show'),
    focus: () => calls.push('focus'),
    isVisible: () => win.visible,
    isMinimized: () => win.minimized,
  };
  return win;
}

test('reachable rejects off-screen bounds', () => {
  const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
  assert.equal(reachable({ x: 3000, y: 100, width: 340, height: 520 }, displays), false);
  assert.equal(reachable({ x: 100, y: 100, width: 340, height: 520 }, displays), true);
});

test('hotkey constant', () => assert.equal(HOTKEY, 'CommandOrControl+Alt+L'));

test('hideToTaskbar covers before minimizing', async () => {
  const win = fakeWin();
  await hideToTaskbar(win, async () => { win.calls.push('covered'); });
  assert.deepEqual(win.calls, ['send:ui:cover', 'covered', 'setSkipTaskbar:false', 'minimize']);
});

test('hideToTaskbar minimizes on timeout when renderer never answers', async () => {
  const win = fakeWin();
  await hideToTaskbar(win, () => new Promise(() => {}), 10);
  assert.deepEqual(win.calls, ['send:ui:cover', 'setSkipTaskbar:false', 'minimize']);
});

test('showFromTaskbar uncovers and hides taskbar button', () => {
  const win = fakeWin({ minimized: true });
  showFromTaskbar(win);
  assert.deepEqual(win.calls, [
    'restore', 'show', 'focus', 'setAlwaysOnTop:true:screen-saver', 'setSkipTaskbar:true', 'send:ui:uncover',
  ]);
});

test('showFromTaskbar skips restore when not minimized', () => {
  const win = fakeWin({ visible: false });
  showFromTaskbar(win);
  assert.ok(!win.calls.includes('restore'));
});

test('toggleVisible hides when visible, shows otherwise', async () => {
  const a = fakeWin();
  await toggleVisible(a, async () => {});
  assert.ok(a.calls.includes('minimize'));
  const b = fakeWin({ minimized: true });
  await toggleVisible(b, async () => {});
  assert.ok(b.calls.includes('restore') && !b.calls.includes('minimize'));
});

test('applySettings turns content protection off when disabled', () => {
  const win = fakeWin();
  applySettings(win, { captureProtection: false });
  applySettings(win, {});
  assert.deepEqual(win.calls, ['setContentProtection:false', 'setContentProtection:true']);
});

test('registerHotkey returns result and warns on failure', () => {
  const warns = [];
  const warn = console.warn;
  console.warn = (m) => warns.push(m);
  try {
    let pressed = 0;
    let cb;
    const ok = registerHotkey({ register: (k, f) => { assert.equal(k, HOTKEY); cb = f; return true; } }, () => pressed++);
    assert.equal(ok, true);
    cb();
    assert.equal(pressed, 1);
    assert.equal(warns.length, 0);
    assert.equal(registerHotkey({ register: () => false }, () => {}), false);
    assert.equal(warns.length, 1);
  } finally { console.warn = warn; }
});

function makeFakeBrowserWindow() {
  class FakeBW {
    constructor(opts) {
      this.opts = opts;
      this.handlers = {};
      this.calls = [];
      this.bounds = { x: 1, y: 2, width: 3, height: 4 };
      this.webContents = {
        send: (c) => this.calls.push(`send:${c}`),
        setWindowOpenHandler: (f) => { this.openHandler = f; },
        on: (ev, f) => { this.navHandler = f; },
      };
    }
    on(ev, f) { this.handlers[ev] = f; }
    setContentProtection(v) { this.calls.push(`setContentProtection:${v}`); }
    setSkipTaskbar(v) { this.calls.push(`setSkipTaskbar:${v}`); }
    setAlwaysOnTop(v, l) { this.calls.push(`setAlwaysOnTop:${v}:${l}`); }
    setBounds(b) { this.calls.push('setBounds'); this.setTo = b; }
    getBounds() { return this.bounds; }
  }
  return FakeBW;
}
const screen = { getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }] };

test('createMainWindow uses constraint options and re-applies reachable bounds', () => {
  const BW = makeFakeBrowserWindow();
  const saved = [];
  const win = createMainWindow({
    BrowserWindow: BW,
    screen,
    bounds: { x: 100, y: 120, width: 400, height: 500 },
    settings: { captureProtection: true },
    onBounds: (b) => saved.push(b),
  });
  const o = win.opts;
  assert.equal(o.title, 'Last Verse');
  assert.equal(o.minWidth, 280);
  assert.equal(o.minHeight, 380);
  assert.equal(o.frame, false);
  assert.equal(o.transparent, true);
  assert.equal(o.alwaysOnTop, true);
  assert.equal(o.skipTaskbar, true);
  assert.equal(o.hasShadow, false);
  assert.equal(o.webPreferences.contextIsolation, true);
  assert.equal(o.webPreferences.nodeIntegration, false);
  assert.deepEqual(win.setTo, { x: 100, y: 120, width: 400, height: 500 });
  assert.ok(win.calls.includes('setContentProtection:true'));
  assert.ok(win.calls.includes('setAlwaysOnTop:true:screen-saver'));
  assert.deepEqual(win.openHandler(), { action: 'deny' });
  win.handlers.moved();
  win.handlers.resized();
  assert.equal(saved.length, 2);
});

test('createMainWindow drops unreachable position and defaults size', () => {
  const BW = makeFakeBrowserWindow();
  const win = createMainWindow({
    BrowserWindow: BW, screen, bounds: { x: 5000, y: 5000, width: 400, height: 500 }, settings: {}, onBounds() {},
  });
  assert.equal(win.opts.x, undefined);
  assert.equal(win.opts.width, 400);
  assert.equal(win.setTo, undefined);
  const w2 = createMainWindow({ BrowserWindow: BW, screen, bounds: null, settings: {}, onBounds() {} });
  assert.equal(w2.opts.width, 340);
  assert.equal(w2.opts.height, 520);
});

test('restore event uncovers and hides taskbar button', () => {
  const BW = makeFakeBrowserWindow();
  const win = createMainWindow({ BrowserWindow: BW, screen, bounds: null, settings: {}, onBounds() {} });
  win.calls.length = 0;
  win.handlers.restore();
  assert.deepEqual(win.calls, ['setSkipTaskbar:true', 'send:ui:uncover']);
});
