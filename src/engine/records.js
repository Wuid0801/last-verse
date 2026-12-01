function finalizeRecord(records, run, now) {
  if (!run.ended || run.recorded) return { records, run };
  const { first, last, end } = run.ended;
  return { records: [{ first, last, end, floor: run.floor, date: now.toISOString(), start: run.start, gate: run.gate, epilogue: run.ended.epilogue || [] }, ...records], run: { ...run, recorded: true } };
}

const unlockedClassIds = (story, records) =>
  Object.values(story.classes).filter(c => c.unlockAfterRuns <= records.length).map(c => c.id);

// 옛 기록에는 gate가 없다: 0으로 친다
const deepestGate = records => Math.max(0, ...records.map(r => r.gate || 0));

module.exports = { finalizeRecord, deepestGate, unlockedClassIds };
