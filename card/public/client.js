// =============================================================
//  학생 화면 (가로 화면 전용)
// =============================================================
const socket = io('/card');   // 카드게임 전용 연결 통로
const $ = s => document.querySelector(s);
const app = $('#app');
let CARDS = {}, CONFIG = {}, BASE = [];
let S = null;                        // 서버에서 받은 내 상태
let local = { screen: 'classes', pick: null, list: [], pwMsg: '' };
let selected = null, timerInt = null, shownReady = {};
let anim = { turn: -1 };             // 대결 애니메이션을 한 번만 보여 주기 위한 표시
let blog = { key: null, items: [] }; // 대결 기록
let bgNow = 0, lastProblemId = null;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };

// ---------- 배경: 미로 1~3은 문제 풀이 때 돌아가며, 4는 대기열 ----------
function setBg(n) { if (bgNow === n) return; bgNow = n; $('#bg').style.backgroundImage = `url('img/maze${n}')`; }
function nextProblemBg() { const pool = [1, 2, 3].filter(n => n !== bgNow); setBg(pool[Math.floor(Math.random() * pool.length)]); }
['img/maze2', 'img/maze3', 'img/maze4', 'img/board', 'img/cardback'].forEach(src => { const i = new Image(); i.src = src; });

// ---------- 화면 높이: 주소창·네비게이션 바를 뺀 "실제로 보이는" 높이로 맞춤 ----------
function fitHeight() { document.documentElement.style.setProperty('--vh', (window.innerHeight / 100) + 'px'); }
fitHeight();
window.addEventListener('resize', fitHeight);
window.addEventListener('orientationchange', () => setTimeout(fitHeight, 300));

// ---------- 전체 화면: 휴대폰·태블릿에서 화면을 누를 때마다 전체 화면이 아니면 다시 켬 ----------
const FS_EL = document.documentElement;
const isTouchDevice = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
const canFullscreen = !!(FS_EL.requestFullscreen || FS_EL.webkitRequestFullscreen);
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement)
  || matchMedia('(display-mode: fullscreen)').matches;
let swallowClick = false;
function tryLandscape() {
  if (!isTouchDevice || !canFullscreen || isFullscreen()) return false;
  try {
    const p = FS_EL.requestFullscreen ? FS_EL.requestFullscreen({ navigationUI: 'hide' }) : FS_EL.webkitRequestFullscreen();
    if (p && p.then) p.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {});
  } catch (e) { return false; }
  return true;
}
// 전체 화면으로 바뀌는 순간 화면 크기가 달라져 엉뚱한 카드가 눌리지 않도록, 그 한 번의 터치는 무시함
document.addEventListener('pointerdown', () => {
  if (tryLandscape()) { swallowClick = true; setTimeout(() => { swallowClick = false; }, 700); }
}, true);
document.addEventListener('click', e => {
  if (!swallowClick) return;
  swallowClick = false; e.preventDefault(); e.stopPropagation();
}, true);
['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => document.addEventListener(ev, () => setTimeout(fitHeight, 100)));

const TYPE_KR = { attack: '공격', defense: '방어', skill: '스킬' };
function cardHTML(id, { cls = '', attrs = '' } = {}) {
  const c = CARDS[id]; if (!c) return '';
  const t = c.drought ? 'drought' : c.joker ? 'joker' : c.type;
  // 카드 전체 그림(public/img/custom/cards/<id>.jpg)을 그대로 사용
  return `<div class="card ${c.type} ${t} ${cls}" ${attrs} title="${esc(c.name)} (MP ${c.cost}) - ${esc(c.desc)}">
    <div class="full" style="background-image:url('img/card/${id}')"></div>${c.drought ? '<div class="dtag">가뭄</div>' : ''}</div>`;
}
const backHTML = (cls = '', attrs = '') => `<div class="cback ${cls}" ${attrs}></div>`;
function toast(msg, ms = 2200) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), ms); }
function modal(html, onClose) {
  $('#modalBox').innerHTML = html; $('#modal').classList.remove('hidden');
  const close = () => { $('#modal').classList.add('hidden'); onClose && onClose(); };
  $('#modalBox').querySelectorAll('[data-close]').forEach(b => b.onclick = close);
}

// ---------- 게임 안내 (4쪽): 진행 방법 → 공격 카드 → 방어 카드 → 특수 카드 ----------
const isGame = () => S && S.mode === 'game'; // 게임 모드: 문제 없이 카드만 골라 덱 만들기
const HOWTO_QUIZ = `<h2>게임 진행 방법</h2><ol>
<li>이 게임은 카드를 모아 대결하는 카드게임입니다.</li>
<li>문제를 한 문제 풀 때마다 랜덤하게 등장하는 3장의 카드 중에 한 장을 골라 진행합니다.</li>
<li>카드의 종류는 공격, 방어, 특수 카드가 있습니다.</li>
<li>기본 카드는 공격 2장, 방어 2장, 특수 2장이 있습니다.</li>
<li>문제를 열심히 풀어 자신만의 카드 덱을 만들어 친구와 대결하세요.</li></ol>`;
const HOWTO_PLAY = `<h2>게임 진행 방법</h2><ol>
<li>이 게임은 카드를 모아 대결하는 카드게임입니다.</li>
<li>랜덤하게 등장하는 3장의 카드 중에 한 장을 고르는 것을 반복해서 덱을 만듭니다. (게임 모드: 문제 없이 진행)</li>
<li>카드의 종류는 공격, 방어, 특수 카드가 있습니다.</li>
<li>기본 카드는 공격 2장, 방어 2장, 특수 2장이 있습니다.</li>
<li>전략을 잘 세워 자신만의 카드 덱을 만들어 친구와 대결하세요.</li></ol>`;
const KIND_PAGES = [
  { type: 'attack', title: '공격 카드', sub: '상대에게 피해를 줘요. 상대의 방어력만큼 피해가 줄어들어요.' },
  { type: 'defense', title: '방어 카드', sub: '상대의 공격을 막아요. 방어력은 낸 턴과 다음 턴까지 유지돼요.' },
  { type: 'skill', title: '특수 카드', sub: 'MP 회복, HP 회복, 다음 턴 공격 강화처럼 특별한 효과를 내요.' },
];
// 카드 소개에 보여 줄 카드 (기본 카드 + 고를 수 있는 카드, 가뭄 카드는 빼고)
function guideCards(type) {
  const ids = [...BASE, ...CHOICE].filter((id, i, a) => a.indexOf(id) === i && CARDS[id] && CARDS[id].type === type);
  return ids.sort((a, b) => (CARDS[b].base - CARDS[a].base) || (CARDS[a].cost - CARDS[b].cost));
}
function kindPage(p) {
  return `<h2>${p.title}</h2><p class="guide-sub">${p.sub}</p>
  <div class="guide-grid">${guideCards(p.type).map(id => `<div class="gcard" data-zoom="${id}">${cardHTML(id)}
    ${CARDS[id].base ? '<span class="gtag base">기본 카드</span>' : CARDS[id].unique ? '<span class="gtag uniq">덱에 1장만</span>' : ''}</div>`).join('')}</div>
  <p class="guide-tip">카드를 누르면 크게 볼 수 있어요.</p>`;
}
const guidePages = () => [isGame() ? HOWTO_PLAY : HOWTO_QUIZ, ...KIND_PAGES.map(kindPage)];
// 여러 쪽 안내창: 이전/다음으로 넘기고, 마지막 쪽에서 확인
function pagedModal(pages, lastLabel, onDone) {
  let i = 0;
  const draw = () => {
    modal(`<div class="guide">${pages[i]}</div>
      <div class="pager"><button class="btn dark" id="pgPrev" ${i ? '' : 'style="visibility:hidden"'}>이전</button>
      <span class="dots">${pages.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}<b>${i + 1} / ${pages.length}</b></span>
      ${i < pages.length - 1 ? '<button class="btn" id="pgNext">다음</button>' : `<button class="btn" data-close>${lastLabel}</button>`}</div>`, onDone);
    $('#modalBox').scrollTop = 0;
    if ($('#pgPrev')) $('#pgPrev').onclick = () => { i--; draw(); };
    if ($('#pgNext')) $('#pgNext').onclick = () => { i++; draw(); };
    $('#modalBox').querySelectorAll('[data-zoom]').forEach(el => el.onclick = () => {
      const z = document.createElement('div'); z.className = 'zoom'; z.innerHTML = cardHTML(el.dataset.zoom, { attrs: 'style="--w:min(36vw,calc(var(--vh)*58))"' });
      z.onclick = () => z.remove(); $('#modalBox').appendChild(z);
    });
  };
  draw();
}
const showGuide = (lastLabel, onDone) => pagedModal(guidePages(), lastLabel, onDone);
const HOWTO_BATTLE = `<h2>대결 진행 방법</h2><ol>
<li>매턴마다 내 카드 3장 중 한 장을 선택해서 사용할 수 있습니다.</li>
<li>나와 상대가 카드를 다 선택해야 게임이 진행됩니다.</li>
<li>대결이 진행되는 동안 나의 18장의 카드 덱은 계속 해서 다시 사용할 수 있습니다.</li>
<li>공격 카드는 상대에게 데미지를 주고 방어 카드는 상대의 공격을 막을 수 있습니다. 특수 카드는 특수한 효과를 발동할 수 있습니다.</li>
<li>카드는 MP를 소모해서 사용할 수 있으며 MP가 없어서 카드를 쓸 수 없는 경우 자신의 턴은 스킵됩니다.</li>
<li>상대보다 뛰어난 전략을 사용해서 상대의 HP를 먼저 0으로 만드는 쪽이 승리합니다.</li></ol>
<div class="row"><button class="btn huge" data-close>확인</button></div>`;

function showDeck() {
  if (!S) return;
  const extra = CONFIG.DECK_SIZE - S.deck.length;
  modal(`<h2>내 카드 (${S.deck.length}/${CONFIG.DECK_SIZE})</h2>
    <div class="deck-grid">${S.deck.map(id => cardHTML(id)).join('')}${Array.from({ length: Math.max(0, extra) }, () => backHTML('', 'style="opacity:.35"')).join('')}</div>
    <div class="row" style="margin-top:calc(var(--vh)*2.4)"><button class="btn" data-close>닫기</button></div>`);
}
$('#deckBtn').onclick = showDeck;

// ---------- 소켓 ----------
// 기기에 기억: 반(이름·학급 비밀번호), 번호, 기기 표시(같은 기기에서 새로고침하면 그대로 다시 들어가게)
let CHOICE = [];
const myToken = (() => { let t = store.get('cardToken'); if (!t) { t = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('cardToken', t); } return t; })();
socket.on('catalog', d => { CARDS = d.cards; CONFIG = d.config; BASE = d.base; CHOICE = d.choice || []; if (!S) boot(); });
socket.on('state', st => { S = st; render(); });
socket.on('notice', msg => toast(msg, 4000));
socket.on('kicked', msg => { S = null; store.del('cardNum'); toast(msg, 4000); local.screen = 'numbers'; render(); });
socket.on('classClosed', msg => { S = null; store.del('cardClass'); store.del('cardNum'); toast(msg, 4000); local.screen = 'classes'; render(); });
socket.on('classList', list => { if (!S && local.screen === 'classes') { local.list = list; drawClassList(); } });
socket.on('disconnect', () => { if (!idleOff) toast('연결이 끊겼어요. 다시 연결하는 중…', 3000); });
socket.on('connect', () => { if (S) boot(); });

// QR 코드로 들어오면 주소에 반 이름이 붙어 있어요 (?c=반이름)
const qrClass = new URLSearchParams(location.search).get('c');
if (qrClass) history.replaceState(null, '', location.pathname);
function boot() {
  const C = store.get('cardClass');
  if (qrClass && (!C || C.name !== qrClass) && !local.qrUsed) {    // QR로 다른 반에 들어온 경우: 비밀번호부터
    local.qrUsed = true; store.del('cardNum'); local.pick = qrClass; local.screen = 'pw'; return render();
  }
  if (!C) { local.screen = 'classes'; return render(); }
  socket.emit('joinClass', C, r => {
    if (!r.ok) {
      store.del('cardClass'); store.del('cardNum'); S = null;
      if (r.badPw) { local.pick = C.name; local.screen = 'pw'; local.pwMsg = '학급 비밀번호가 바뀌었어요. 다시 입력해 주세요.'; }
      else { local.screen = 'classes'; if (r.msg) toast(r.msg, 3000); }
      return render();
    }
    const num = store.get('cardNum');
    if (!num) { S = null; local.screen = 'numbers'; return render(); }
    socket.emit('join', { num, token: myToken }, j => { if (!j.ok) { store.del('cardNum'); S = null; if (j.msg) toast(j.msg, 3000); local.screen = 'numbers'; render(); } });
  });
}

// ---------- 화면 그리기 ----------
function render() {
  clearInterval(timerInt);
  $('#deckBtn').classList.toggle('hidden', !S || ['battle', 'lobby', 'inherit'].includes(S.stage));
  $('#teacherLink').classList.toggle('hidden', !!S || local.screen !== 'classes');   // 첫 화면(반 찾기)에서만 보임
  if (!S) { setBg(1); return ({ numbers: renderNumbers, pw: renderPw }[local.screen] || renderClasses)(); }
  if (S.stage === 'queue' || S.stage === 'battle') setBg(4);
  else if (S.stage === 'problem') { if (S.problem && S.problem.id !== lastProblemId) { lastProblemId = S.problem.id; nextProblemBg(); } }
  else if (!bgNow || bgNow === 4) setBg(1);
  ({ lobby: renderLobby, problem: renderProblem, offer: renderOffer, ready: renderReady, queue: renderQueue,
     battle: renderBattle, result: renderResult, inherit: renderInherit }[S.stage] || renderLobby)();
}
const topbar = () => `<div class="topbar"><span class="big">${esc(S.code)} · ${S.num}번 모험가</span>
  <span class="progress">카드 ${S.deck.length}/${CONFIG.DECK_SIZE}<span class="pbar"><i style="width:${S.deck.length / CONFIG.DECK_SIZE * 100}%"></i></span></span></div>`;
const hero = sub => `<div class="hero"><div class="emblem"></div><h1 class="title">수학 카드 대전</h1><p class="sub">${sub}</p></div>`;
const panelTitle = t => `<h2 class="title" style="font-size:clamp(20px,calc(var(--vh)*4),32px);margin-bottom:calc(var(--vh)*2)">${t}</h2>`;

// 1) 반 찾기
function renderClasses() {
  app.innerHTML = `<div class="screen">${hero('수학의 미궁에 도전하라')}
    <div class="panel">${panelTitle('우리 반을 찾아 눌러 주세요')}
    <input id="find" class="find" placeholder="반 이름 검색" autocomplete="off">
    <div class="class-list" id="clist"></div>
    <div class="row" style="margin-top:calc(var(--vh)*2.4)"><button class="btn dark" id="refresh">새로고침</button></div></div></div>`;
  $('#find').oninput = drawClassList;
  $('#refresh').onclick = () => socket.emit('browse', l => { local.list = l; drawClassList(); });
  socket.emit('browse', l => { local.list = l; drawClassList(); });
}
function drawClassList() {
  const box = $('#clist'); if (!box) return;
  const q = ($('#find').value || '').replace(/\s/g, '').toLowerCase();
  const list = (local.list || []).filter(n => n.toLowerCase().includes(q));
  box.innerHTML = list.length ? list.map(n => `<button class="class-btn" data-code="${esc(n)}">${esc(n)}</button>`).join('')
    : `<p class="sub">${(local.list || []).length ? '찾는 반이 없어요.' : '아직 열린 반이 없어요. 선생님을 기다려 주세요.'}</p>`;
  box.querySelectorAll('[data-code]').forEach(b => b.onclick = () => { tryLandscape(); local.pick = b.dataset.code; local.pwMsg = ''; local.screen = 'pw'; render(); });
}
// 2) 학급 비밀번호
function renderPw() {
  app.innerHTML = `<div class="screen">${hero(esc(local.pick) + ' 반에 들어가요')}
    <div class="panel center-panel">${panelTitle('학급 비밀번호를 입력해 주세요')}
    <div class="ans" style="justify-content:center"><input id="spw" autocomplete="off" placeholder="비밀번호"><button class="btn" id="ok">들어가기</button></div>
    <div class="fb bad" id="pwMsg">${esc(local.pwMsg || '')}</div>
    <div class="row"><button class="btn dark" id="back">반 다시 고르기</button></div></div></div>`;
  const inp = $('#spw'); inp.focus();
  const go = () => { const pw = inp.value.trim(); if (!pw) return;
    socket.emit('joinClass', { name: local.pick, pw }, r => {
      if (r.ok) { store.set('cardClass', { name: r.name, pw }); store.del('cardNum'); local.screen = 'numbers'; render(); }
      else if (r.noClass) { toast(r.msg, 3000); local.screen = 'classes'; render(); }
      else { $('#pwMsg').textContent = r.msg; inp.select(); $('.center-panel').classList.add('shake'); setTimeout(() => $('.center-panel') && $('.center-panel').classList.remove('shake'), 400); }
    }); };
  $('#ok').onclick = go; inp.onkeydown = e => { if (e.key === 'Enter') go(); };
  $('#back').onclick = () => { local.screen = 'classes'; render(); };
}
// 3) 번호
function renderNumbers() {
  socket.emit('numbers', d => {
    if (!d) return boot();   // 반에서 빠져 있으면 다시 들어가기
    app.innerHTML = `<div class="screen">${hero(esc(d.name) + ' · 내 번호를 눌러 주세요')}
      <div class="panel"><div class="num-grid">${d.list.map(s => `<button class="num" data-n="${s.num}" ${s.online ? 'disabled' : ''}>${s.num}<small>${s.online ? '접속 중' : s.cards > 6 ? s.cards + '장' : ''}</small></button>`).join('')}</div>
      <div class="row" style="margin-top:calc(var(--vh)*2.4)"><button class="btn dark" id="back">반 바꾸기</button></div></div></div>`;
    app.querySelectorAll('[data-n]').forEach(b => b.onclick = () => {
      tryLandscape();
      const num = Number(b.dataset.n);
      socket.emit('join', { num, token: myToken }, r => { if (r.ok) store.set('cardNum', num); else { toast(r.msg); if (r.needClass) boot(); else render(); } });
    });
    $('#back').onclick = () => { socket.emit('leaveClass'); store.del('cardClass'); store.del('cardNum'); local.screen = 'classes'; render(); };
  });
}
function renderLobby() {
  const unitLine = isGame() ? '오늘은 문제 없이 카드만 골라요' : `오늘의 단원: ${S.units.map(esc).join(', ')}`;
  app.innerHTML = `<div class="screen">${hero(`${esc(S.code)} ${S.num}번 모험가, 미궁의 입구에 섰습니다.`)}
    <div class="panel center-panel"><p class="unit-line">${unitLine}</p>
    <p class="sub" style="font-size:clamp(16px,calc(var(--vh)*3),24px)">${isGame() ? '카드를 한 장씩 골라' : '문제를 풀 때마다 카드를 얻고'}<br>18장의 덱으로 친구와 겨루세요.</p>
    <button class="btn huge" id="go">모험 시작</button>
    <div class="row" style="margin-top:calc(var(--vh)*3)"><button class="btn dark" id="guide">게임 방법·카드 소개</button><button class="btn dark" id="out">번호 바꾸기</button></div></div></div>`;
  $('#go').onclick = () => { tryLandscape(); showGuide('모험 시작!', () => socket.emit('start')); };
  $('#guide').onclick = () => showGuide('닫기');
  $('#out').onclick = () => { socket.emit('leaveNum'); store.del('cardNum'); S = null; local.screen = 'numbers'; render(); };
}

// ---------- 무료 서버 시간 아끼기: 15분 동안 아무것도 누르지 않으면 연결을 쉬고, 누르면 다시 연결 ----------
const IDLE_MS = 15 * 60 * 1000;
let lastInput = Date.now(), idleOff = false;
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => {
  lastInput = Date.now();
  if (idleOff) { idleOff = false; $('#idle').classList.add('hidden'); socket.connect(); }
}, true));
setInterval(() => {
  if (idleOff || Date.now() - lastInput < IDLE_MS) return;
  if (S && ['battle', 'queue'].includes(S.stage)) return;   // 대결 중이거나 상대를 기다리는 중이면 계속 연결
  idleOff = true; $('#idle').classList.remove('hidden'); socket.disconnect();
}, 60000);

// ---------- 연습장 (펜/손가락으로 풀이 적기) ----------
// 획을 0~1 비율 좌표로 저장해서 화면 크기가 바뀌어도 그대로 다시 그려요. 문제가 바뀌면 지워져요.
const scratch = { pid: null, strokes: [], tool: 'white', penSeen: false };
const PAD_COLORS = { white: '#f3ead6' };
function initPad() {
  const cv = $('#pad'); if (!cv) return;
  const dpr = window.devicePixelRatio || 1, r = cv.getBoundingClientRect();
  cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
  const ctx = cv.getContext('2d'); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const redraw = () => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const s of scratch.strokes) {
      ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
      ctx.strokeStyle = s.color; ctx.lineWidth = s.w * dpr;
      ctx.beginPath(); ctx.moveTo(s.pts[0][0] * cv.width, s.pts[0][1] * cv.height);
      for (const p of s.pts.slice(1)) ctx.lineTo(p[0] * cv.width, p[1] * cv.height);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  };
  const marks = () => app.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === scratch.tool));
  const pt = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
  let cur = null;
  cv.onpointerdown = e => {
    if (e.pointerType === 'pen') scratch.penSeen = true;
    if (e.pointerType === 'touch' && scratch.penSeen) return;          // 펜을 쓰는 중이면 손바닥 터치는 무시
    e.preventDefault(); cv.setPointerCapture(e.pointerId);
    const erase = scratch.tool === 'erase', p = pt(e);
    cur = { erase, color: PAD_COLORS[scratch.tool] || '#fff', w: erase ? 26 : 3.4, pts: [p, p] };
    scratch.strokes.push(cur); redraw();
  };
  cv.onpointermove = e => {
    if (!cur) return; e.preventDefault();
    const a = cur.pts[cur.pts.length - 1], p = pt(e); cur.pts.push(p);
    ctx.globalCompositeOperation = cur.erase ? 'destination-out' : 'source-over';   // 새 구간만 이어 그려서 가볍게
    ctx.strokeStyle = cur.color; ctx.lineWidth = cur.w * dpr;
    ctx.beginPath(); ctx.moveTo(a[0] * cv.width, a[1] * cv.height); ctx.lineTo(p[0] * cv.width, p[1] * cv.height); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  };
  const end = () => { cur = null; };
  cv.onpointerup = end; cv.onpointercancel = end;
  app.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { scratch.tool = b.dataset.tool; marks(); });
  $('#padHand').onclick = e => {                 // 연습장을 왼쪽/오른쪽으로 옮김 (필기는 그대로 유지)
    const on = !store.get('lefty'); store.set('lefty', on);
    e.currentTarget.classList.toggle('on', on); app.querySelector('.problem-wrap').classList.toggle('lefty', on); initPad();
  };
  $('#padUndo').onclick = () => { scratch.strokes.pop(); redraw(); };
  $('#padClear').onclick = () => { scratch.strokes = []; redraw(); };
  marks(); redraw();
}
window.addEventListener('resize', () => { if ($('#pad')) initPad(); });

function renderProblem() {
  const p = S.problem; if (!p) return;
  const answer = p.options
    ? `<div class="opts ${p.options.some(o => o.replace(/<[^>]+>/g, '').length > 9) ? 'wide' : ''}">${p.options.map((svg, i) => `<button class="opt" data-i="${i}"><span class="no">${'①②③④'[i]}</span>${svg}</button>`).join('')}</div>`
    : p.input === 'frac'
      // 분수 답: 자연수(대분수일 때만) + 분자/분모 칸. 자연수 답이면 자연수 칸만 써요
      ? `<div class="ans frac-ans"><input id="fw" class="fw" inputmode="numeric" autocomplete="off" placeholder="자연수">
          <span class="frin"><input id="fn" inputmode="numeric" autocomplete="off" placeholder="분자"><i></i><input id="fd" inputmode="numeric" autocomplete="off" placeholder="분모"></span>
          <span>${esc(p.unit)}</span><button class="btn" id="ok">확인</button></div>
         <p class="frac-hint">기약분수로 써요. 대분수가 아니면 자연수 칸은 비워 두세요.</p>`
      : `<div class="ans"><input id="in" inputmode="decimal" autocomplete="off" placeholder="?"><span>${esc(p.unit)}</span><button class="btn" id="ok">확인</button></div>`;
  if (scratch.pid !== p.id) { scratch.pid = p.id; scratch.strokes = []; }   // 새 문제면 연습장을 비움 (같은 문제에서 오답 후 다시 그려져도 유지)
  const noFig = !p.figs || !p.figs.length;   // 그림이 없는 문제(선택형 등)는 그림 칸을 빼고 연습장을 넓게 (여러 식을 계산해야 해서)
  const lefty = !!store.get('lefty');   // 왼손잡이 설정은 이 기기에 기억해 둠 (연습장이 왼쪽으로 옴)
  app.innerHTML = topbar() + `<div class="screen"><div class="problem-wrap pad ${noFig ? 'nofig' : ''} ${lefty ? 'lefty' : ''}">
    ${noFig ? '' : `<div class="panel figs-panel"><div class="figs ${p.figs.length > 2 ? 'many' : p.figs.length === 2 ? 'two' : ''}">${p.figs.map(f => `<div class="fig">${f.svg}<div class="cap">${esc(f.cap)}</div></div>`).join('')}</div></div>`}
    <div class="panel pad-panel">
      <div class="pad-tools">
        <button data-tool="white" class="pt"><i style="background:#f3ead6"></i>펜</button>
        <button data-tool="erase" class="pt">지우개</button>
        <span class="sp"></span>
        <button id="padHand" class="pt ${lefty ? 'on' : ''}">왼손잡이</button>
        <button id="padUndo" class="pt">되돌리기</button>
        <button id="padClear" class="pt">모두 지우기</button>
      </div>
      <canvas id="pad"></canvas>
    </div>
    <div class="panel q-panel" id="qp"><span class="qtag">${p.chapter ? esc(p.chapter) + ' · ' : ''}${esc(p.label)}</span><p class="qtext">${p.text}</p>${answer}
      <div class="fb ${S.feedback ? 'bad' : ''}">${S.feedback ? '아쉬워요! 다시 풀어 보세요.' : ''}</div></div>
  </div></div>`;
  if (S.feedback && Date.now() - S.feedback.at < 1500) $('#qp').classList.add('shake');
  initPad();
  if (p.options) app.querySelectorAll('.opt').forEach(b => b.onclick = () => socket.emit('answer', { value: b.dataset.i }));
  else if (p.input === 'frac') {
    const ins = ['#fw', '#fn', '#fd'].map(id => $(id));
    const go = () => { const [w, n, d] = ins.map(x => x.value.trim()); if (w || n || d) socket.emit('answer', { value: `${w}|${n}|${d}` }); };
    $('#ok').onclick = go;
    ins.forEach((x, i) => x.onkeydown = e => { if (e.key === 'Enter') { if (i === 1 && !ins[2].value.trim()) ins[2].focus(); else go(); } });
    ins[1].focus();
  }
  else { const inp = $('#in'); inp.focus(); const go = () => { if (inp.value.trim()) socket.emit('answer', { value: inp.value }); };
    $('#ok').onclick = go; inp.onkeydown = e => { if (e.key === 'Enter') go(); }; }
}
function renderOffer() {
  app.innerHTML = topbar() + `<div class="screen" style="flex-direction:column;gap:calc(var(--vh)*3)">
    <h1 class="title" style="font-size:clamp(28px,calc(var(--vh)*6),52px)">${isGame() ? '카드를 한 장 고르세요' : '정답! 보상을 고르세요'}</h1>
    <div class="cards-row" style="gap:3vw">${S.offer.map((id, i) => cardHTML(id, { cls: 'pick draw-in', attrs: `data-i="${i}" style="--w:min(19vw,calc(var(--vh)*40));animation-delay:${i * 0.12}s"` })).join('')}</div>
    <p class="sub">카드를 누르면 덱에 들어가요</p></div>`;
  app.querySelectorAll('.card.pick').forEach(el => el.onclick = () => socket.emit('pick', { index: Number(el.dataset.i) }));
}
function renderReady() {
  app.innerHTML = topbar() + `<div class="screen"><div class="panel center-panel">
    <h1 class="title">덱 완성!</h1>
    <p class="sub">${S.drought ? '남은 칸은 가뭄 카드로 채워졌어요. 그래도 전략만 잘 쓰면 이길 수 있어요!' : `${CONFIG.DECK_SIZE}장의 카드가 모두 모였어요.`}</p>
    <div class="row"><button class="btn dark" id="rule">대결 방법 다시 보기</button><button class="btn huge" id="q">대결 찾기</button></div></div></div>`;
  $('#rule').onclick = () => modal(HOWTO_BATTLE);
  $('#q').onclick = () => socket.emit('queue');
  if (!shownReady[S.round]) { shownReady[S.round] = true; modal(HOWTO_BATTLE); }
}
function renderQueue() {
  const q = S.queue || { waiting: 0, online: 0 };
  app.innerHTML = topbar() + `<div class="screen"><div class="panel center-panel">
    <h1 class="title" style="font-size:clamp(26px,calc(var(--vh)*5.5),46px)">결투장 문 앞에서 대기 중…</h1>
    <p class="sub">접속한 친구들이 모두 덱을 완성하면 2명씩 짝을 지어 대결해요.</p>
    <div class="title" style="font-size:clamp(40px,calc(var(--vh)*10),80px)">${q.waiting} / ${q.online}</div>
    <div class="row" style="margin-top:calc(var(--vh)*3)"><button class="btn dark" id="lv">대기 취소</button></div></div></div>`;
  $('#lv').onclick = () => socket.emit('leaveQueue');
}

// ---------- 대결 ----------
const orbs = (n, max) => `<div class="orbs">${Array.from({ length: max }, (_, i) => `<span class="orb ${i < n ? '' : 'empty'}"></span>`).join('')}</div>`;
const hpbar = (hp, max) => `<div class="hpbar"><i style="width:${Math.max(0, hp) / max * 100}%"></i><span>HP ${Math.max(0, hp)} / ${max}</span></div>`;
const chips = (buff, shield, carry) => `<span class="chips">${buff ? `<span class="chip">공격 +${buff}</span>` : ''}${shield ? `<span class="chip def">방어 ${shield}</span>` : (carry ? `<span class="chip def">유지 방어 ${carry}</span>` : '')}</span>`;
const cname = ids => ids.map(id => CARDS[id].name).join(' + ');

function renderBattle() {
  const B = S.battle; if (!B) return;
  const me = B.me, op = B.op, rv = B.phase === 'reveal' ? B.reveal : null;
  const bkey = op.name + '|' + S.round;
  if (blog.key !== bkey || B.turn === 1 && !blog.items.some(x => x.turn === 1)) { if (blog.key !== bkey) blog = { key: bkey, items: [] }; }
  if (B.turn !== anim.turn) { anim = { turn: B.turn }; selected = null; }
  if (rv && !blog.items.some(x => x.turn === B.turn)) {
    blog.items.unshift({ turn: B.turn, me: rv.me.pass ? '패스' : cname(rv.me.fired), op: rv.op.pass ? '패스' : cname(rv.op.fired), got: rv.me.dmgTaken, gave: rv.op.dmgTaken });
  }
  const first = k => { if (anim[k]) return false; anim[k] = true; return true; };

  // 상대 손패 (뒷면)
  const opHandN = rv ? 0 : (op.chosen ? 2 : 3);
  const opHand = Array.from({ length: opHandN }, (_, i) => backHTML(anim.drawnOp ? '' : 'draw-in', `style="animation-delay:${i * .08}s"`)).join('');
  anim.drawnOp = true;
  // 상대 카드 칸
  let opSlot;
  if (rv) {
    const doFlip = first('flip');
    opSlot = rv.op.pass ? `<div class="msg">상대 패스</div>` : rv.op.fired.map(id => `<div class="flip ${doFlip ? 'start' : ''}"><div class="inner">${cardHTML(id)}${backHTML('back')}</div></div>`).join('');
  } else opSlot = op.chosen ? backHTML(first('opIn') ? 'drop-in' : '') : `<div class="msg">상대가 고민 중…</div>`;
  // 내 카드 칸
  let meSlot;
  if (rv) meSlot = rv.me.pass ? `<div class="msg">패스</div>` : rv.me.fired.map(id => cardHTML(id)).join('');
  else if (me.chosen) meSlot = me.choice === null ? `<div class="msg">쓸 수 있는 카드가 없어 쉬어요</div>` : cardHTML(me.hand[me.choice], { cls: first('meIn') ? 'rise-in' : '' });
  else meSlot = `<div class="msg">카드를 골라 내세요</div>`;
  // 내 손패
  const canPlay = id => CARDS[id].cost <= me.mp;
  const drawAnim = first('drawnMe');
  const myHand = (B.phase === 'choose' && !me.chosen)
    ? me.hand.map((id, i) => cardHTML(id, { cls: (canPlay(id) ? 'pick' : 'off') + (selected === i ? ' sel' : '') + (drawAnim ? ' draw-in' : ''), attrs: `data-i="${i}" style="animation-delay:${i * .1}s"` })).join('')
    : (B.phase === 'choose' ? me.hand.filter((_, i) => i !== me.choice).map(id => cardHTML(id, { attrs: 'style="opacity:.45"' })).join('') : '');
  // 떠오르는 숫자
  let floats = '';
  if (rv && first('floats')) {
    const f = (r, x, y) => (r.dmgTaken ? `<div class="float dmg" style="left:${x}%;top:${y}%">-${r.dmgTaken}</div>` : '') +
      (r.healed ? `<div class="float heal" style="left:${x + 9}%;top:${y}%">+${r.healed}</div>` : '') + (r.mpGain ? `<div class="float mp" style="left:${x + 9}%;top:${y + 6}%">MP +${r.mpGain}</div>` : '');
    floats = f(rv.me, 8, 72) + f(rv.op, 78, 18);
  }
  const hitMe = rv && rv.me.dmgTaken && anim.floats === true && !anim.hitDone ? 'hit' : '';
  const hitOp = rv && rv.op.dmgTaken && !anim.hitDone ? 'hit' : ''; if (rv) anim.hitDone = true;
  const selCard = selected !== null && me.hand[selected] ? cardHTML(me.hand[selected], { attrs: 'style="--w:min(15vw,calc(var(--vh)*34))"' }) : '';

  app.innerHTML = `<div class="arena">
    <div class="side"><h3>전투 기록</h3><div class="log">${blog.items.slice(0, 7).map(x => `<div><b>${x.turn}턴</b> 나: ${esc(x.me)}<br>상대: ${esc(x.op)}<br>${x.gave ? `준 피해 ${x.gave} ` : ''}${x.got ? `받은 피해 ${x.got}` : ''}</div>`).join('') || '<div>아직 기록이 없어요.</div>'}</div></div>
    <div class="board">
      <div class="abs deckcount" style="left:2%;top:4.7%;width:10.6%;height:19.3%">상대 덱<b>${op.deckLeft}</b></div>
      <div class="abs stats ${hitOp}" style="left:75%;top:1.6%;width:23.5%;height:16.4%">
        <div class="who"><span>${esc(op.name)}</span>${chips(op.buff, rv && rv.op.shield, !rv && op.carry)}</div>${hpbar(op.hp, op.maxHp)}${orbs(op.mp, op.maxMp)}</div>
      <div class="abs hand-op">${opHand}</div>
      <div class="abs slot slot-op">${opSlot}</div>
      <div class="abs note" style="top:42%">${rv ? rv.op.notes.map(esc).join(' · ') : ''}</div>
      <div class="abs timerline" id="tline"><i id="tbar" style="width:${B.phase === 'choose' ? 100 : 0}%"></i></div>
      <div class="abs tsec" id="tsec">${B.phase === 'choose' ? '' : ''}</div>
      <div class="abs turnlbl">${B.turn}턴${rv ? ' · 공개!' : ''}</div>
      ${B.phase === 'choose' && !me.chosen ? `<button class="abs btn usebtn" id="use" ${selected === null ? 'disabled' : ''}>사용하기</button>` : ''}
      <div class="abs slot slot-me">${meSlot}</div>
      <div class="abs note" style="top:74%">${rv ? rv.me.notes.map(esc).join(' · ') : ''}</div>
      <div class="abs hand-me">${myHand}</div>
      <div class="abs stats ${hitMe}" style="left:2.2%;top:82.2%;width:23.4%;height:13.6%">
        <div class="who"><span>나 (${S.num}번)</span>${chips(me.buff, rv && rv.me.shield, !rv && me.carry)}</div>${hpbar(me.hp, me.maxHp)}${orbs(me.mp, me.maxMp)}</div>
      <div class="abs deckcount" style="left:86.8%;top:77%;width:11%;height:16.5%">내 덱<b>${me.deckLeft}</b></div>
      ${floats}
    </div>
    <div class="side" style="align-items:center"><h3>${selCard ? '선택한 카드' : '내 상태'}</h3>${selCard ||
      `<div class="log" style="width:100%"><div>HP ${me.hp} / ${me.maxHp}</div><div>MP ${me.mp} / ${me.maxMp}</div>${me.buff ? `<div class="me">이번 턴 공격 +${me.buff}</div>` : ''}${me.carry ? `<div class="me">지난 턴 방어 ${me.carry} 유지 중</div>` : ''}<div>카드를 누르면 여기에 크게 보여요.</div></div>`}</div>
  </div>`;

  app.querySelectorAll('.flip.start').forEach(el => requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('start'))));
  app.querySelectorAll('.hand-me .card.pick').forEach(el => el.onclick = () => { selected = Number(el.dataset.i); anim.drawnMe = true; renderBattle(); });
  const use = $('#use'); if (use) use.onclick = () => { if (selected !== null) socket.emit('choose', { index: selected }); };
  if (B.phase === 'choose') {
    const end = Date.now() + B.remainingMs, total = CONFIG.TURN_SECONDS * 1000;
    const tick = () => { const left = Math.max(0, end - Date.now()), bar = $('#tbar'), sec = $('#tsec'), line = $('#tline');
      if (bar) bar.style.width = (left / total * 100) + '%'; if (sec) sec.textContent = Math.ceil(left / 1000);
      if (line) line.classList.toggle('low', left < 5000); };
    tick(); timerInt = setInterval(tick, 250);
  }
}
function renderResult() {
  const r = S.result;
  const t = { win: ['승리!', 'win'], lose: ['패배…', 'lose'], draw: ['무승부', 'draw'] }[r.result];
  app.innerHTML = `<div class="screen"><div class="panel center-panel">
    <h1 class="title result-title ${t[1]}">${t[0]}</h1>
    <p class="sub">상대: ${esc(r.opponent)} · ${r.turns}턴 · 남은 HP ${r.myHp} : ${r.opHp}${r.forfeit ? ' (상대가 대결에서 빠졌어요)' : ''}</p>
    <p class="sub">전적 ${S.record.wins}승 ${S.record.losses}패 ${S.record.draws}무</p>
    <button class="btn huge" id="nx">다음 모험 준비</button></div></div>`;
  $('#nx').onclick = () => socket.emit('toInherit');
}
function renderInherit() {
  const acq = S.acquired, need = Math.min(CONFIG.KEEP_COUNT, acq.length);
  const picked = new Set();
  const draw = () => {
    app.innerHTML = `<div class="screen" style="flex-direction:column;gap:calc(var(--vh)*1.6);padding-top:calc(var(--vh)*2)">
      <h1 class="title" style="font-size:clamp(22px,calc(var(--vh)*4.6),38px)">다음 모험에 가져갈 카드 ${need}장 (${picked.size}/${need})</h1>
      <p class="sub" style="margin:0">기본 카드 6장과 고른 ${need}장을 들고, ${isGame() ? `카드 ${CONFIG.DECK_SIZE - BASE.length - need}장을 더 골라` : `문제 ${CONFIG.DECK_SIZE - BASE.length - need}개를 더 풀어`} 덱을 완성해요.</p>
      <div class="deck-grid">${acq.map((id, i) => cardHTML(id, { cls: 'pick' + (picked.has(i) ? ' sel' : ''), attrs: `data-i="${i}" style="--w:min(11vw,calc(var(--vh)*24))"` })).join('')}</div>
      <button class="btn huge" id="done" ${picked.size === need ? '' : 'disabled'}>선택 완료</button></div>`;
    app.querySelectorAll('.card.pick').forEach(el => el.onclick = () => { const i = Number(el.dataset.i);
      if (picked.has(i)) picked.delete(i); else if (picked.size < need) picked.add(i); draw(); });
    $('#done').onclick = () => socket.emit('keep', { indices: [...picked] });
  };
  draw();
}
