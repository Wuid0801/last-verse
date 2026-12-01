const { restoreRng } = require('./rng');
const { fillTemplate, TEMPLATE_FALLBACKS } = require('./korean');

// run.js가 ending.js를 쓰므로 varsOf는 늦게 부른다.
const runModule = () => require('./run');

const EPILOGUE_SLOTS = ['그날', '사람들', '남은 것'];
const WHEN_KEYS = ['end', 'minFloor', 'maxFloor', 'start', 'classId', 'topStat', 'flags', 'notFlags', 'themeKept'];

function matches(run, end, when = {}) {
  const w = when;
  if (w.end && !w.end.includes(end)) return false;
  if (w.minFloor !== undefined && run.floor < w.minFloor) return false;
  if (w.maxFloor !== undefined && run.floor > w.maxFloor) return false;
  if (w.start && (w.start === 'top') !== (run.start === 1)) return false;
  if (w.classId && run.classId !== w.classId) return false;
  if (w.topStat && run.stats[w.topStat] < Math.max(...Object.values(run.stats))) return false; // 동점도 가장 높은 것으로 센다
  if ((w.flags || []).some(f => !run.flags.includes(f))) return false;
  if ((w.notFlags || []).some(f => run.flags.includes(f))) return false;
  if (w.themeKept !== undefined && w.themeKept !== run.themeItemKept) return false;
  return true;
}

// 행적 표지는 한 개에 2점, 나머지 조건은 1점: 행적 줄이 직업·능력치 줄을 이긴다.
const specificity = (when = {}) => Object.keys(when).reduce(
  (n, k) => n + (k === 'flags' || k === 'notFlags' ? 2 * when[k].length : 1), 0);

// 자리마다 가장 구체적인 줄 하나. 동점은 판의 rng로 가르되 rng는 되돌려 쓰지 않는다.
function pickEpilogue(story, run, end) {
  const rng = restoreRng(run.rng);
  rng.next(); // 마지막 문장을 고른 굴림과 겹치지 않게 하나 건너뛴다
  const vars = runModule().varsOf(story, run);
  const out = [];
  for (const slot of EPILOGUE_SLOTS) {
    const roll = rng.next(); // 자리마다 한 번씩: 줄이 없는 자리도 뒤 자리의 굴림은 같다
    const fit = (story.epilogues || []).filter(e => e.slot === slot && matches(run, end, e.when));
    if (!fit.length) continue;
    const best = Math.max(...fit.map(e => specificity(e.when)));
    const top = fit.filter(e => specificity(e.when) === best);
    out.push(fillTemplate(top[Math.floor(roll * top.length)].text, vars, TEMPLATE_FALLBACKS));
  }
  return out;
}

module.exports = { EPILOGUE_SLOTS, WHEN_KEYS, matches, specificity, pickEpilogue };
