function finalizeRecord(records, run, now) {
  if (!run.ended || run.recorded) return { records, run };
  const { first, last, end } = run.ended;
  return { records: [{ first, last, end, floor: run.floor, date: now.toISOString() }, ...records], run: { ...run, recorded: true } };
}

const unlockedClassIds = (story, records) =>
  Object.values(story.classes).filter(c => c.unlockAfterRuns <= records.length).map(c => c.id);

module.exports = { finalizeRecord, unlockedClassIds };
