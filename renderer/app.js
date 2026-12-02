// renderer/app.js — 메인이 보낸 View를 그리고, 키·클릭을 메인에 보낸다. 게임 규칙은 여기 없다.
const $ = (id) => document.getElementById(id);
const END_NAMES = { death: '죽음', escape: '귀환', giveup: '포기', victory: '승리' };

let covered = false; // 덮개가 떠 있는 동안(숨기는 중·숨긴 뒤) 입력은 무시한다
let busy = false;    // 답이 오기 전의 연타는 버린다 — 다음 선택지에 같은 번호가 있으면 원치 않게 골라진다
let panel = null;    // 열린 패널 id: 'records' | 'settings' | 'sheet' | null
let sheet = null;    // 마지막 View의 가방·상태. 직업을 고르기 전과 끝난 판에는 없다
let wasEnded = null; // 직전에 그린 View가 끝난 판이었는지(처음엔 null)
let lockUntil = 0;   // 죽은 직후 연타가 마지막 문장을 넘기지 않도록, 이 시각까지 선택 입력을 버린다
const ENDING_LOCK_MS = 1200;
let diceOn = false;  // 설정 '주사위 장면 보기'. 기본은 꺼져 있다
let skipDice = null; // 주사위 장면이 도는 동안에만 있다. 부르면 그 자리에서 끝낸다
let shown = 0;       // 마지막으로 그린 View의 대화 줄 수. 그 뒤에 온 줄이 새 줄이다
const SPIN_MS = 600; // 숫자가 도는 시간
const HOLD_MS = 550; // 멈춘 값과 판정 줄을 보여 주는 시간

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// 대화에 쌓이는 판정 줄은 여기서만 그린다. 주사위 장면은 playDice가 맡는다.
function drawRoll(text) {
  return el('div', 'roll', text);
}

const drawLine = ({ who, text }) => (who === 'roll' ? drawRoll(text) : el('div', who, text));

function drawEnding({ first, last, epilogue = [] }) {
  const box = el('div', 'ending');
  box.append(el('p', 'first', first), el('p', 'last', last), ...epilogue.map(t => el('p', 'epilogue', t)));
  return box;
}

// 마지막으로 고른 선택부터, 끝 문장(카드가 다시 보여 준다)을 뺀 대화
function lastExchange(transcript) {
  const i = transcript.findLastIndex((l) => l.who === 'me');
  return i < 0 ? [] : transcript.slice(i, -1);
}

function drawChoice(c) {
  const b = el('button', 'choice');
  b.append(el('span', 'label', `${c.id}. ${c.label}`));
  if (c.note) b.append(el('small', 'note', c.note)); // 직업의 능력치·시작 아이템, 방어의 반격 같은 덧붙임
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
  const rows = view.choices.map(drawChoice);
  // 조건이 모자라 못 고르는 선택지는 번호 없이 흐리게, 무엇이 모자란지와 함께 '가방 보기' 앞에 둔다
  const locked = view.locked.map((c) => {
    const row = el('div', 'locked', c.label);
    row.append(el('small', '', c.note));
    return row;
  });
  const at = view.lockedAt ?? (view.choices.at(-1)?.id === '0' ? rows.length - 1 : rows.length); // 상점은 진열품 바로 뒤
  rows.splice(at, 0, ...locked);
  const tags = list => list.map(s => ` · ${s.name} ${s.turns}`).join('');
  if (view.foe) rows.unshift(el('div', 'foe', `${view.foe.name} · 체력 ${view.foe.hp}/${view.foe.maxHp}${tags(view.foe.statuses)}${view.foe.telegraph ? " · 숨 고르는 중" : ""}`), ...(view.status.length ? [el('div', 'foe', `나${tags(view.status)}`)] : []));
  if (view.gold !== null && view.gold !== undefined) rows.push(el('div', 'gold', `금화 ${view.gold}`)); // 상점에서만
  $('choices').replaceChildren(...rows);
  chat.scrollTop = chat.scrollHeight; // 선택지 높이가 정해진 뒤에 내려야 맨 아래가 보인다
  sheet = view.sheet;
  shown = view.transcript.length;
}

// 주사위 장면: 숫자가 돌다가 굴린 값에 멈추고, 판정 줄을 잠깐 보여 준 뒤 닫힌다.
// 판정은 이미 계산돼 저장돼 있다. 여기서는 보여 주기만 한다. 중간에 넘기면 true로 끝난다.
function playDice(text) {
  return new Promise((resolve) => {
    const num = $('diceNum');
    const line = $('diceLine');
    const face = () => { num.textContent = 1 + Math.floor(Math.random() * 20); };
    let hold;
    const finish = (skipped) => {
      clearInterval(spin);
      clearTimeout(land);
      clearTimeout(hold);
      $('dice').hidden = true;
      skipDice = null;
      resolve(skipped);
    };
    line.textContent = '';
    line.className = '';
    face();
    $('dice').hidden = false;
    const spin = setInterval(face, 60);
    const land = setTimeout(() => {
      clearInterval(spin);
      num.textContent = (text.match(/\d+/) || [''])[0]; // 판정 줄의 첫 숫자가 주사위 값이다(check.js formatRoll)
      line.textContent = text.replace(/^⬢\s*/, '');
      line.className = text.endsWith('성공') ? 'ok-t' : 'ng-t';
      hold = setTimeout(() => finish(false), HOLD_MS);
    }, SPIN_MS);
    skipDice = () => finish(true);
  });
}

// 새로 온 판정 줄마다 주사위 장면을 먼저 보여 준다. 그 줄부터의 대화는 장면이 끝난 뒤에 그린다.
async function show(view) {
  if (diceOn) {
    for (let i = shown; i < view.transcript.length && !covered; i++) {
      if (view.transcript[i].who !== 'roll') continue;
      const chat = $('chat');
      chat.replaceChildren(...view.transcript.slice(0, i).map(drawLine));
      chat.scrollTop = chat.scrollHeight;
      if (await playDice(view.transcript[i].text)) break; // 넘기면 남은 장면도 건너뛴다
    }
  }
  render(view);
}

async function pick(id) {
  if (id === '0') { // 가방·상태는 대화에 쌓지 않고 팝업으로 연다. 같은 키로 닫는다
    if (sheet && !busy) togglePanel('sheet');
    return;
  }
  if (busy || panel || Date.now() < lockUntil) return;
  busy = true;
  try {
    await show(await api.choose(id));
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
    const meta = `${new Date(r.date).toLocaleDateString('ko-KR')} · 지하 ${r.floor}층 · ${END_NAMES[r.end]}${r.start > 1 ? ` · ${r.start}층부터` : ''}`;
    box.append(el('p', 'first', r.first), el('p', 'last', r.last), ...(r.epilogue || []).map(t => el('p', 'epilogue', t)), el('small', '', meta));
    return box;
  }) : [el('p', 'empty', '아직 남은 기록이 없다.')]));
}

async function fillSettings() {
  const s = await api.settings();
  $('capture').checked = s.captureProtection;
  $('diceSetting').checked = !!s.diceAnimation;
}

// 가방 팝업에서 회복 아이템을 쓴다. 팝업은 열어 둔 채 내용만 새로 그린다.
async function useItem(n) {
  if (busy) return;
  busy = true;
  try {
    render(await api.useItem(n));
    if (sheet) fillSheet();
    else closePanel();
  } finally {
    busy = false;
  }
}

const signed = (n) => `${n < 0 ? '-' : '+'}${Math.abs(n)}`;

// 전투 값 한 줄: 명중 +3 · 피해 3~8 · 회피 +1 · 치명 19~20 · 방어 2
function combatLine(c) {
  return [`명중 ${signed(c.hit)}`, `피해 ${c.damage[0]}~${c.damage[1]}`, `회피 ${signed(c.evade)}`,
    `치명 ${c.crit >= 20 ? 20 : `${c.crit}~20`}`, `방어 ${c.armor}`].join(' · ');
}

function fillSheet() {
  const items = sheet.bag.map((i, n) => {
    const li = el('li', '', i.name);
    if (i.note) li.append(el('small', '', i.note));
    if (i.using) li.append(el('em', '', '사용 중'));
    if (i.usable) {
      const use = el('button', 'use', '쓰기');
      use.onclick = (e) => {
        e.stopPropagation(); // 팝업 클릭(닫기)으로 번지지 않게
        useItem(n);
      };
      li.append(use);
    }
    if (i.blocked) li.append(el('small', 'blocked', i.blocked)); // 왜 지금 못 쓰는지
    return li;
  });
  const bag = el('ul', 'bag');
  bag.append(...(items.length ? items : [el('li', 'empty', '비어 있다.')]));
  const stats = el('p', 'stats');
  stats.append(...sheet.stats.map((s) => el('span', '', `${s.name} ${s.value < 0 ? '-' : '+'}${Math.abs(s.value)}`)));
  $('sheet').replaceChildren(
    el('h2', '', sheet.className),
    el('p', 'level', `레벨 ${sheet.level} · 경험치 ${sheet.xp}/${sheet.xpToNext}`),
    stats,
    el('p', '', combatLine(sheet.combat)),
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
    if (skipDice) skipDice(); // 주사위 장면도 그 자리에서 멈춘다
    api.hide(); // 패널이 열려 있어도 숨기는 것이 먼저다
  } else if (skipDice) {
    skipDice(); // 장면 중의 키는 장면만 넘긴다. 선택으로 치지 않는다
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
$('diceSetting').onchange = async (e) => {
  diceOn = !!(await api.setSettings({ diceAnimation: e.target.checked })).diceAnimation;
  e.target.checked = diceOn;
};
$('dice').onclick = () => { if (skipDice) skipDice(); }; // 어디를 눌러도 장면을 넘긴다
$('giveUp').onclick = async () => {
  closePanel();
  render(await api.giveUp());
};

api.onCover(() => {
  covered = true;
  if (skipDice) skipDice(); // 전역 단축키로 숨길 때도 장면을 멈춘다
  $('cover').hidden = false;
  // 덮개가 실제로 그려진 다음에 최소화되도록, 두 프레임 뒤에 알린다.
  requestAnimationFrame(() => requestAnimationFrame(() => api.covered()));
});
api.onUncover(() => {
  covered = false;
  $('cover').hidden = true;
});

api.settings().then((s) => { diceOn = !!s.diceAnimation; });
api.view().then(render);
