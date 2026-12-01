const { restoreRng } = require('./rng');
const { fillTemplate, TEMPLATE_FALLBACKS } = require('./korean');

// run.js requires this file, so run.js is required lazily to avoid a circular-export hole.
const runModule = () => require('./run');

function pickEnding(story, run, end) {
  const list = story.endings.filter(e => e.theme === run.theme && e.end === end && e.kept === run.themeItemKept);
  const text = list[Math.floor(restoreRng(run.rng).next() * list.length)].text;
  return fillTemplate(text, runModule().varsOf(story, run), TEMPLATE_FALLBACKS);
}

function endRun(story, run, end) {
  const last = pickEnding(story, run, end);
  const epilogue = require('./epilogue').pickEpilogue(story, run, end); // 끝 카드만 보여 주므로 대화에는 넣지 않는다
  const r = { ...run, ended: { end, first: run.transcript[0].text, last, epilogue }, at: { done: true } };
  return { ...r, transcript: [...r.transcript, { who: 'gm', text: last }] };
}

module.exports = { pickEnding, endRun };
