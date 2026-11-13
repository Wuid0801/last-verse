const path = require('node:path');

const HOTKEY = 'CommandOrControl+Alt+L';
const MIN_W = 280;
const MIN_H = 380;

// 위쪽 끌기 막대(30px)가 어느 작업 영역과 가로 40px · 세로 20px 이상 겹쳐야 잡을 수 있는 위치다.
const BAR_H = 30;
function reachable(b, displays) {
  return displays.some(({ workArea: a }) => {
    const w = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x);
    const h = Math.min(b.y + BAR_H, a.y + a.height) - Math.max(b.y, a.y);
    return w >= 40 && h >= 20;
  });
}

function applySettings(win, settings) {
  win.setContentProtection(settings.captureProtection !== false);
}

// skipTaskbar:true 인 채로 최소화하면 되살릴 수 없으니, 최소화하는 동안만 작업 표시줄에 노출한다.
async function hideToTaskbar(win, waitCovered, timeoutMs = 150) {
  win.webContents.send('ui:cover');
  let timer;
  await Promise.race([
    Promise.resolve(waitCovered()).catch(() => {}),
    new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); }),
  ]);
  clearTimeout(timer);
  win.setSkipTaskbar(false);
  win.minimize();
}

function showFromTaskbar(win) {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.setAlwaysOnTop(true, 'screen-saver'); // 숨겼다 켜면 최상단 레벨이 풀리는 경우가 있다
  win.setSkipTaskbar(true);
  win.webContents.send('ui:uncover');
}

function toggleVisible(win, waitCovered) {
  if (win.isVisible() && !win.isMinimized()) return hideToTaskbar(win, waitCovered);
  showFromTaskbar(win);
  return Promise.resolve();
}

function registerHotkey(globalShortcut, onPress) {
  const ok = globalShortcut.register(HOTKEY, onPress);
  if (!ok) console.warn(`전역 단축키 ${HOTKEY} 등록 실패 (다른 프로그램이 사용 중일 수 있음)`);
  return ok;
}

function createMainWindow({ BrowserWindow, screen, bounds, settings, onBounds }) {
  const b = bounds && typeof bounds === 'object' ? bounds : {};
  const width = b.width > 0 ? b.width : 340;
  const height = b.height > 0 ? b.height : 520;
  // 저장된 위치가 지금 어느 화면에서도 잡히지 않으면 위치는 버리고 OS 기본 위치에 둔다.
  const placed = Number.isInteger(b.x) && Number.isInteger(b.y)
    && reachable({ x: b.x, y: b.y, width, height }, screen.getAllDisplays());

  const win = new BrowserWindow({
    x: placed ? b.x : undefined,
    y: placed ? b.y : undefined,
    width,
    height,
    minWidth: MIN_W,
    minHeight: MIN_H,
    title: 'Last Verse',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    frame: false,
    transparent: true,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  // Windows 고배율(예: 150%)에서는 생성자의 x/y/height가 어긋나게 적용된다. setBounds는 정확하므로 다시 잡는다.
  if (placed) win.setBounds({ x: b.x, y: b.y, width, height });

  win.setAlwaysOnTop(true, 'screen-saver'); // 전체화면 앱 위에서도 유지
  applySettings(win, settings || {});

  // 로컬 페이지 하나만 띄운다. 외부 이동과 새 창은 막는다.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  const saveBounds = () => onBounds(win.getBounds());
  win.on('moved', saveBounds);
  win.on('resized', saveBounds);
  // 작업 표시줄 버튼으로 열린 경우: 버튼은 다시 숨기고 덮개를 걷는다.
  win.on('restore', () => {
    win.setSkipTaskbar(true);
    win.webContents.send('ui:uncover');
  });
  return win;
}

module.exports = {
  HOTKEY, reachable, applySettings, hideToTaskbar, showFromTaskbar, toggleVisible, registerHotkey, createMainWindow,
};
