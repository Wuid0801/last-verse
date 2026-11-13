const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openStores } = require('../../src/store');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lv-store-'));

test('records survive broken run file', () => {
  const dir = tmp();
  try {
    fs.writeFileSync(path.join(dir, 'run.json'), '{ broken,');
    fs.writeFileSync(path.join(dir, 'records.json'), JSON.stringify({ runs: 3 }));
    const warn = console.warn;
    console.warn = () => {};
    let s;
    try { s = openStores(dir); } finally { console.warn = warn; }
    assert.equal(s.records.get('runs'), 3);
    assert.equal(s.run.size, 0);
    assert.ok(fs.readdirSync(dir).some((f) => /^run\.broken-\d+\.json$/.test(f)));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('captureProtection defaults to true', () => {
  const dir = tmp();
  try {
    const { config } = openStores(dir);
    assert.equal(config.get('settings.captureProtection'), true);
    assert.equal(config.get('bounds'), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a run file with a UTF-8 BOM opens', () => {
  const dir = tmp();
  try {
    fs.writeFileSync(path.join(dir, 'records.json'), '﻿' + JSON.stringify({ runs: 4 }));
    assert.equal(openStores(dir).records.get('runs'), 4);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
