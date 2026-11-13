// renderer/app.js — 메인이 보낸 View를 그리고, 키·클릭을 메인에 보낸다. 게임 규칙은 여기 없다.
const $ = (id) => document.getElementById(id);
const END_NAMES = { death: '죽음', escape: '탈출', giveup: '포기' };

let covered = false; // 덮개가 떠 있는 동안(숨기는 중·숨긴 뒤) 입력은 무시한다
let busy = false;    // 답이 오기 전의 연타는 버린다 — 다음 선택지에 같은 번호가 있으면 원치 않게 골라진다
let panel = null;    // 열린 패널 id: 'records' | 'settings' | 'sheet' | null
let sheet = null;    // 마지막 View의 가방·상태. 직업을 고르기 전과 끝난 판에는 없다
let wasEnded = null; // 직전에 그린 View가 끝난 판이었는지(처음엔 null)
let lockUntil = 0;   // 죽은 직후 연타가 마지막 문장을 넘기지 않도록, 이 시각까지 선택 입력을 버린다
const ENDING_LOCK_MS = 1200;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// 판정 줄은 여기서만 그린다. 나중에 주사위 장면을 넣을 때 이 함수만 바꾼다.
function drawRoll(text) {
  return el('div', 'roll', text);
}

const drawLine = ({ who, text }) => (who === 'roll' ? drawRoll(text) : el('div', who, text));

function drawEnding({ first, last }) {
  const box = el('div', 'ending');
  box.append(el('p', 'first', first), el('p', 'last', last));
  return box;
}

// 마지막으로 고른 선택부터, 끝 문장(카드가 다시 보여 준다)을 뺀 대화
function lastExchange(transcript) {
  const i = transcript.findLastIndex((l) => l.who === 'me');
  return i < 0 ? [] : transcript.slice(i, -1);
}

function drawChoice(c) {
  const b = el('button', 'choice');
  b.append(el('span', '', `${c.id}. ${c.label}`));
  if (c.chance) {
    const ok = el('i', 'ok');
    const ng = el('i', 'ng');
    ok.style.width = `${c.chance.success}%`;
    ng.style.width = `${c.chance.failure}%`;
    const meter = el('span', 'meter');
    meter.append(ok, ng);
    const row = el('span', 'pr');
    row.append(el('span', 'ok-t', `성공 ${c.chance.success}%`), meter, el('span', 'ng-t', `실패 ${c.chance.failure}%`));
    b.append(row);
  }
  b.onclick = () => pick(c.id);
  return b;
}

function render(view) {
  const { floor, place, hp, maxHp } = view.header;
  $('place').textContent = floor && place ? `지하 ${floor}층 · ${place}` : floor ? `지하 ${floor}층` : place; // 직업을 고르는 동안은 0층, 끝난 판은 장소가 없다
  $('hp').textContent = maxHp ? `체력 ${hp}/${maxHp}` : '';
  const chat = $('chat');
  chat.replaceChildren(...(view.ended ? [...lastExchange(view.transcript).map(drawLine), drawEnding(view.ended)] : view.transcript.map(drawLine)));
  if (view.ended && wasEnded === false) lockUntil = Date.now() + ENDING_LOCK_MS;
  wasEnded = !!view.ended;
  $('choices').replaceChildren(...view.choices.map(drawChoice));
  chat.scrollTop = chat.scrollHeight; // 선택지 높이가 정해진 뒤에 내려야 맨 아래가 보인다
  sheet = view.sheet;
}

async function pick(id) {
  if (id === '0') { // 가방·상태는 대화에 쌓지 않고 팝업으로 연다. 같은 키로 닫는다
    if (sheet && !busy) togglePanel('sheet');
    return;
  }
  if (busy || panel || Date.now() < lockUntil) return;
  busy = true;
  try {
    render(await api.choose(id));
  } finally {
    busy = false;
  }
}

function closePanel() {
  if (panel) $(panel).hidden = true;
  panel = null;
}

async function fillRecords() {
  const list = await api.records(); // 최신순
  $('records').replaceChildren(...(list.length ? list.map((r) => {
    const box = el('div', 'rec');
    const meta = `${new Date(r.date).toLocaleDateString('ko-KR')} · 지하 ${r.floor}층 · ${END_NAMES[r.end]}`;
    box.append(el('p', 'first', r.first), el('p', 'last', r.last), el('small', '', meta));
    return box;
  }) : [el('p', 'empty', '아직 남은 기록이 없다.')]));
}

async function fillSettings() {
  $('capture').checked = (await api.settings()).captureProtection;
}

function fillSheet() {
  const items = sheet.bag.map((i) => {
    const li = el('li', '', i.name);
    if (i.note) li.append(el('small', '', i.note));
    if (i.using) li.append(el('em', '', '사용 중'));
    return li;
  });
  const bag = el('ul', 'bag');
  bag.append(...(items.length ? items : [el('li', 'empty', '비어 있다.')]));
  const stats = el('p', 'stats');
  stats.append(...sheet.stats.map((s) => el('span', '', `${s.name} ${s.value < 0 ? '-' : '+'}${Math.abs(s.value)}`)));
  $('sheet').replaceChildren(
    el('h2', '', sheet.className),
    stats,
    el('p', '', `체력 ${sheet.hp}/${sheet.maxHp} · 금화 ${sheet.gold}`),
    el('p', '', `주제 물건: ${sheet.theme || '없음'}`),
    el('h3', '', `가방 ${sheet.bag.length}/${sheet.bagSize}`),
    bag,
    el('small', 'hint', '0 또는 클릭으로 닫기'),
  );
}

const FILL = { records: fillRecords, settings: fillSettings, sheet: fillSheet };

async function togglePanel(name) {
  const wasOpen = panel === name;
  closePanel();
  if (wasOpen) return;
  await FILL[name]();
  $(name).hidden = false;
  panel = name;
}

document.addEventListener('keydown', (e) => {
  if (covered || e.repeat) return;
  if (e.key === 'Escape') {
    api.hide(); // 패널이 열려 있어도 숨기는 것이 먼저다
  } else if (/^[0-9]$/.test(e.key)) {
    pick(e.key); // 0은 가방 보기
  }
});

$('sheet').onclick = () => togglePanel('sheet'); // 팝업을 누르면 닫힌다
$('recordsBtn').onclick = () => togglePanel('records');
$('settingsBtn').onclick = () => togglePanel('settings');
$('hideBtn').onclick = () => api.hide();
$('closeBtn').onclick = () => api.close();
$('capture').onchange = async (e) => {
  e.target.checked = (await api.setSettings({ captureProtection: e.target.checked })).captureProtection;
};
$('giveUp').onclick = async () => {
  closePanel();
  render(await api.giveUp());
};

api.onCover(() => {
  covered = true;
  $('cover').hidden = false;
  // 덮개가 실제로 그려진 다음에 최소화되도록, 두 프레임 뒤에 알린다.
  requestAnimationFrame(() => requestAnimationFrame(() => api.covered()));
});
api.onUncover(() => {
  covered = false;
  $('cover').hidden = true;
});

api.view().then(render);
