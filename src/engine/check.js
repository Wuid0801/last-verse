function successChance(mod, dc) {
  const p = (21 - (dc - mod)) / 20;
  return Math.round(Math.min(1, Math.max(0, p)) * 100);
}

function rollCheck(rng, mod, dc) {
  const roll = 1 + Math.floor(rng.next() * 20);
  const total = roll + mod;
  return { roll, mod, total, dc, success: total >= dc };
}

function formatRoll(r) {
  const sign = r.mod < 0 ? '-' : '+';
  return `⬢ ${r.roll} ${sign} ${Math.abs(r.mod)} = ${r.total} · 목표 ${r.dc} · ${r.success ? '성공' : '실패'}`;
}

module.exports = { successChance, rollCheck, formatRoll };
