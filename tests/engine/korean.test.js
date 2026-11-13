const test = require('node:test');
const assert = require('node:assert/strict');
const { withJosa, fillTemplate, TEMPLATE_FALLBACKS } = require('../../src/engine/korean');

test('josa by final consonant', () => {
  assert.equal(withJosa('등불', '을/를'), '등불을');
  assert.equal(withJosa('검', '이/가'), '검이');
  assert.equal(withJosa('도끼', '이/가'), '도끼가');
  assert.equal(withJosa('물', '으로/로'), '물로');
  assert.equal(withJosa('창', '으로/로'), '창으로');
  assert.equal(withJosa('늑대', '와/과'), '늑대와');
  assert.equal(withJosa('검', '은/는'), '검은');
  assert.equal(withJosa('A', '은/는'), 'A는');
});
test('fillTemplate with josa and spaced key', () => {
  assert.equal(fillTemplate('{무기:을/를} 놓쳤다. {마지막 적}만 남았다.', { '무기': '짧은 검', '마지막 적': '굴쥐 떼' }),
    '짧은 검을 놓쳤다. 굴쥐 떼만 남았다.');
});
test('fills missing vars with fallback', () => {
  assert.equal(fillTemplate('{무기:으로/로} 버텼다.', {}, TEMPLATE_FALLBACKS), '맨손으로 버텼다.');
  assert.equal(fillTemplate('{없음}끝', {}), '끝');
  assert.equal(fillTemplate('{무기:으로/로} 버텼다.', { '무기': '' }, TEMPLATE_FALLBACKS), '맨손으로 버텼다.');
  assert.equal(fillTemplate('{마지막 적:을/를} 등졌다.', {}, TEMPLATE_FALLBACKS), '어둠을 등졌다.');
});
test('unknown pair does not throw', () => {
  assert.equal(fillTemplate('{무기:foo} 끝', { '무기': '검' }), '검 끝');
});
