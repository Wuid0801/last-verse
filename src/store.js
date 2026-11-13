const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  run: {},
  records: {},
  config: { settings: { captureProtection: true }, bounds: null },
};

// 깨진 파일은 지우지 않고 이름을 바꿔 두고 빈 상태로 연다 — 기록 파일 하나가 깨져도 나머지는 산다.
function openOne(StoreClass, dir, name) {
  const opts = {
    name,
    cwd: dir,
    defaults: DEFAULTS[name],
    // 메모장이 붙인 UTF-8 BOM은 떼고 읽는다
    deserialize: (text) => JSON.parse(text.replace(/^\uFEFF/, '')),
  };
  try {
    return new StoreClass(opts);
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    const moved = path.join(dir, `${name}.broken-${Date.now()}.json`);
    fs.renameSync(path.join(dir, `${name}.json`), moved);
    console.warn(`${name}.json을 읽지 못해 ${path.basename(moved)}로 옮겼습니다. 빈 상태로 시작합니다.`);
    return new StoreClass(opts);
  }
}

function openStores(dir, StoreClass = require('electron-store')) {
  return {
    run: openOne(StoreClass, dir, 'run'),
    records: openOne(StoreClass, dir, 'records'),
    config: openOne(StoreClass, dir, 'config'),
  };
}

module.exports = { openStores };
