// =====================================================
//  동물 탐정 라이어 게임 (모둠 대항)
//  Node.js + Express + Socket.io  — 수업 게임 모음 서버에 /liar 로 들어가요
//
//  · 선생님(TV 화면)이 방 코드로 방을 열면, 모둠 기기(모둠당 1대)가 그 코드로 들어와 1~6모둠을 골라요.
//  · 한 판 흐름: 제시어 확인 → 힌트 2바퀴(40초) → 투표(40초) → (동점이면 변론 30초 → 재투표)
//              → 라이어 공개 → 라이어 모둠 정답 맞히기(30초) → 점수 → 다음 판
//  · 라이어 모둠은 비슷한 가짜 제시어를 받고, 자기가 라이어인 줄 몰라요.
//  · 제시어는 그 모둠 기기로만 보내요. TV 화면에는 판이 끝날 때까지 제시어를 보내지 않아요.
//  · 타이머는 서버에만 있어요. 화면은 남은 시간을 보여 주기만 해요.
//  · 데이터는 서버 메모리에만 있어요. 서버가 다시 켜지면 열린 방이 사라져요.
// =====================================================
const express = require('express');
const path = require('path');
const QRCode = require('qrcode');
const { TOPICS } = require('./words');
const BAD = require('../relay/words');   // 비속어 목록은 릴레이 이야기와 같이 써요

const limit = require('../classLimit');   // 동시 사용 반 수 제한 (게임마다 6반)
const adminHub = require('../adminHub');

module.exports = function mount(app, nsp, testConfig) {

/* ---------- 설정 (여기 숫자만 바꾸면 규칙이 바뀌어요) ---------- */
const CONFIG = {
  TEAMS: 6,
  MIN_TEAMS: 3,              // 이 수 이상 모둠이 들어와야 판을 시작할 수 있어요
  LAPS: 2,                   // 힌트 바퀴 수
  HINT_MS: 40000,            // 힌트 입력 시간
  HINT_MAX: 30,              // 힌트 최대 글자 수
  VOTE_MS: 40000,            // 투표 시간
  DEFENSE_MS: 30000,         // 동점 모둠 한 모둠당 변론 시간
  GUESS_MS: 30000,           // 라이어 정답 입력 시간
  ADD_MS: 20000,             // 교사 '+20초'
  CAM_MS: 1400,              // 화면 카메라가 다음 모둠으로 가는 시간 (그동안은 시간이 안 줄어요)
  SHOW_BASE_MS: 2600,        // 힌트가 나온 뒤 다음 차례로 넘어가기 전 보여 주는 시간
  SHOW_PER_CHAR_MS: 90,
  SKIP_SHOW_MS: 2200,        // 시간 초과·탈락 때 보여 주는 시간
  REVEAL_MS: { found: 10500, wrong: 15000, tie: 9000, out: 8000 },   // 화면 연출 시간에 맞춘 값
  AUTO_RIGHT_MS: 2500,       // 정답을 정확히 맞혔을 때 결과로 넘어가기 전 시간
  POINTS: { catchLiar: 50, liarSafe: 50, liarSafeGuess: 30, liarCaughtGuess: 60, liarOut: 50 },
  MAX_ROUNDS: 8,
  MAX_ROOMS: 60,
  ROOM_IDLE_MS: 3 * 60 * 60 * 1000,
  CUSTOM_MAX: 40,
};
if (testConfig) Object.assign(CONFIG, testConfig);
const TOPIC_NAMES = Object.keys(TOPICS);
const TEACHER_PASSWORD = () => (process.env.TEACHER_PASSWORD || '').trim();

app.use(express.static(path.join(__dirname, 'public')));
app.get('/teacher', (req, res) => res.sendFile(path.join(__dirname, 'public', 'teacher.html')));
app.get('/answer', (req, res) => res.sendFile(path.join(__dirname, 'public', 'answer.html')));
app.get('/health', (req, res) => res.send('ok'));
app.get('/qr', async (req, res) => {
  try {
    const code = cleanRoom(req.query.c);
    const page = req.query.p === 'answer' ? 'answer' : '';
    const url = `${req.protocol}://${req.get('host')}${req.baseUrl}/${page}` + (code ? `?c=${encodeURIComponent(code)}` : '');
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    res.set('Content-Type', 'image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(svg);
  } catch (e) { res.status(500).end(); }
});

/* ---------- 도구 ---------- */
function cleanRoom(s) { return String(s || '').normalize('NFC').trim().replace(/[^\w가-힣\-]/g, '').slice(0, 20); }
function cleanText(s, max) { return String(s || '').normalize('NFC').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
function squash(s) { return String(s || '').normalize('NFC').toLowerCase().replace(/[^0-9a-z가-힣ㄱ-ㅎㅏ-ㅣ]/g, ''); }
function shuffle(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
const ok = (cb, v) => typeof cb === 'function' && cb(v);
const TEAM_LIST = Array.from({ length: CONFIG.TEAMS }, (_, i) => i + 1);

/* 비속어 찾기 (릴레이 이야기와 같은 방법: 숫자·기호를 끼우거나 띄어 써도 잡아요) */
const IS_LETTER = /[가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z]/;
function hasBad(text) {
  const tokens = []; let cur = [];
  for (const c of String(text || '')) {
    if (/\s/.test(c)) { if (cur.length) tokens.push(cur); cur = []; continue; }
    if (IS_LETTER.test(c)) cur.push(c.toLowerCase());
  }
  if (cur.length) tokens.push(cur);
  let str = '', prevLen = 0;
  for (const t of tokens) { if (str && prevLen > 1 && t.length > 1) str += ' '; str += t.join(''); prevLen = t.length; }
  let masked = str;
  for (const ex of BAD.BAD_EXCEPTIONS) masked = masked.split(ex).join('#'.repeat(ex.length));
  return BAD.BAD_WORDS.some(b => b && masked.includes(b.toLowerCase()));
}

/* 선생님 단어 쌍: 한 줄에 "진짜, 가짜" */
function parseCustom(text) {
  const out = [], bad = [], seen = new Set();
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    const parts = line.split(/[,/·]/).map(x => cleanText(x, 12)).filter(Boolean);
    if (parts.length !== 2 || squash(parts[0]).length < 2 || squash(parts[1]).length < 2 || squash(parts[0]) === squash(parts[1])) { bad.push(line.trim().slice(0, 30)); continue; }
    if (seen.has(squash(parts[0]))) continue;
    seen.add(squash(parts[0])); out.push(parts);
  }
  return { pairs: out.slice(0, CONFIG.CUSTOM_MAX), bad };
}

/* ---------- 방 ---------- */
const rooms = {};
const SR = code => 'S:' + code;               // 모둠 기기 전체
const ST = (code, t) => 'S:' + code + ':' + t; // 한 모둠
const TV = code => 'V:' + code;               // 교사 TV 화면
const AN = code => 'A:' + code;               // 교사 정답 확인 화면 (선생님 휴대폰)

function newRoom(code) {
  return {
    code, createdAt: Date.now(), touched: Date.now(), phase: 'lobby',
    settings: { rounds: 3, topics: ['동물', '음식', '운동'], customText: '', custom: [] },
    scores: Object.fromEntries(TEAM_LIST.map(t => [t, 0])),
    roundNo: 0, usedWords: new Set(), customUsed: 0, prevLiar: 0, prevTopic: '',
    g: null, deadline: 0, remaining: 0, paused: false, timer: null, timerFn: null, seq: 0, history: [],
  };
}
function getRoom(code) { const r = rooms[code]; if (r) r.touched = Date.now(); return r; }
// 동시 사용 반 수 제한에 이 게임의 방 목록을 알려 줌 (모둠 기기 + TV 화면 + 정답 확인 화면)
const roomSize = ch => nsp.adapter.rooms.get(ch)?.size || 0;
limit.register('liar', () => Object.values(rooms).map(r => ({ id: r.code,
  online: roomSize(SR(r.code)) + roomSize(TV(r.code)) + roomSize(AN(r.code)), last: r.touched })));
const LIAR_PHASE = { lobby: '대기 중', final: '최종 결과' };
adminHub.register('liar', {
  list: () => Object.values(rooms).map(r => {
    const stu = roomSize(SR(r.code));
    const tch = roomSize(TV(r.code)) + roomSize(AN(r.code));
    const isLive = r.phase !== 'lobby' && r.phase !== 'final';
    return {
      id: r.code,
      name: r.code,
      phase: LIAR_PHASE[r.phase] || '게임 진행 중',
      isLive,
      detail: r.roundNo ? `${r.roundNo}/${r.settings.rounds}라운드 · ${connectedTeams(r).length}모둠` : `${connectedTeams(r).length}모둠 접속`,
      online: stu + tch,
      teachers: tch,
      students: stu,
      createdAt: r.createdAt || r.touched,
      lastActive: r.touched,
    };
  }),
  close: (code) => {
    const r = rooms[code];
    if (!r) return { ok: false, msg: '이미 닫힌 방이에요.' };
    noTimer(r);
    const channels = [SR(r.code), TV(r.code), AN(r.code), ...TEAM_LIST.map(t => ST(r.code, t))];
    const notified = new Set();
    for (const ch of channels) {
      const ids = nsp.adapter.rooms.get(ch);
      if (!ids) continue;
      for (const id of [...ids]) {
        const sk = nsp.sockets.get(id);
        if (!sk) continue;
        if (!notified.has(id)) {
          notified.add(id);
          sk.emit('roomClosed', { msg: '관리자가 방을 닫았어요.' });
        }
        sk.leave(ch);
        if (sk.data.room === r.code) { sk.data.room = null; sk.data.team = null; }
      }
    }
    delete rooms[r.code];
    return { ok: true };
  },
});
function connectedTeams(r) {
  return TEAM_LIST.filter(t => { const s = nsp.adapter.rooms.get(ST(r.code, t)); return s && s.size > 0; });
}

/* ---------- 타이머 (서버에만 있음) ---------- */
function clearTimer(r) { if (r.timer) clearTimeout(r.timer); r.timer = null; }
function setTimer(r, ms, fn, showDeadline = true) {
  clearTimer(r);
  const my = ++r.seq;
  r.timerFn = fn; r.paused = false; r.remaining = 0;
  r.deadline = showDeadline ? Date.now() + ms : 0;
  r.timerEnd = Date.now() + ms;
  r.timer = setTimeout(() => { if (r.seq !== my || !rooms[r.code]) return; r.timer = null; r.deadline = 0; fn(); }, ms);
}
function noTimer(r) { clearTimer(r); r.seq++; r.deadline = 0; r.timerFn = null; r.paused = false; r.remaining = 0; }

/* ---------- 한 판 ---------- */
function topicFor(r, idx) {
  const want = r.settings.topics[idx] || '무작위';
  if (want === '선생님') {
    if (r.customUsed < r.settings.custom.length) return { label: '선생님 선택', pair: r.settings.custom[r.customUsed++] };
    return topicFor({ ...r, settings: { ...r.settings, topics: ['무작위'] } }, 0);
  }
  const name = TOPICS[want] ? want : pick(TOPIC_NAMES.filter(n => n !== r.prevTopic));
  let pool = TOPICS[name].filter(p => !r.usedWords.has(squash(p[0])));
  if (!pool.length) pool = TOPICS[name];
  return { label: name, pair: pick(pool) };
}

function startRound(r) {
  const parts = connectedTeams(r);
  if (parts.length < CONFIG.MIN_TEAMS) return `모둠이 ${CONFIG.MIN_TEAMS}개 이상 들어와야 시작할 수 있어요. (지금 ${parts.length}개)`;
  const { label, pair } = topicFor(r, r.roundNo);
  r.usedWords.add(squash(pair[0]));
  if (label !== '선생님 선택') r.prevTopic = label;
  const pool = parts.length > 1 ? parts.filter(t => t !== r.prevLiar) : parts;
  const liar = pick(pool);
  const order = shuffle(parts);
  r.roundNo++;
  r.g = {
    id: r.roundNo, topic: label, real: pair[0], fake: pair[1], liar, participants: parts, order,
    turns: Array.from({ length: CONFIG.LAPS }, () => order).flat(), turnIdx: -1, cur: 0, turnDone: false, lapStarted: 1, pending: null,
    hints: [], eliminated: [], vote: null, votes1: {}, votes2: {}, tally1: null, tally2: null, tied: [], defenseIdx: -1,
    reveal: null, guess: null, gains: null,
  };
  r.phase = 'word';
  noTimer(r);
  return '';
}

function alive(r) { return r.g.participants.filter(t => !r.g.eliminated.includes(t)); }

function nextTurn(r) {
  const g = r.g;
  for (let i = g.turnIdx + 1; i < g.turns.length; i++) {
    const t = g.turns[i];
    if (g.eliminated.includes(t)) continue;
    const lap = Math.floor(i / g.order.length) + 1;
    if (lap > g.lapStarted) {   // 한 바퀴가 끝나면 선생님이 '다음 바퀴 시작'을 누를 때까지 쉬어요
      g.cur = 0; g.breakLap = lap; r.phase = 'lapBreak'; noTimer(r);
      return push(r);
    }
    g.turnIdx = i; g.cur = t; g.turnDone = false;
    r.phase = 'hint';
    setTimer(r, CONFIG.HINT_MS + CONFIG.CAM_MS, () => endTurn(r, 'timeout'));
    // 화면에 보이는 마감은 카메라 이동 뒤부터 40초
    return push(r);
  }
  g.cur = 0;
  startVote(r, 1);
}

function endTurn(r, status, text) {
  const g = r.g;
  if (r.phase !== 'hint' || g.turnDone) return;
  const lap = Math.floor(g.turnIdx / g.order.length) + 1;
  g.hints.push({ team: g.cur, lap, text: status === 'ok' ? text : null, status });
  g.turnDone = true;
  if (status === 'out') {
    g.eliminated.push(g.cur);
    if (g.cur === g.liar) {   // 라이어가 자기 (가짜) 제시어를 말함 → 시민 자동 승리
      setTimer(r, CONFIG.SKIP_SHOW_MS + 800, () => startReveal(r, 'out', g.liar), false);
      return push(r);
    }
  }
  const show = status === 'ok' ? Math.min(6500, CONFIG.SHOW_BASE_MS + text.length * CONFIG.SHOW_PER_CHAR_MS) : CONFIG.SKIP_SHOW_MS;
  setTimer(r, show, () => nextTurn(r), false);
  push(r);
}

function startVote(r, round) {
  const g = r.g;
  const al = alive(r);
  const voters = round === 1 ? al : al.filter(t => !g.tied.includes(t));
  const candidates = round === 1 ? al : g.tied.slice();
  g.vote = { round, voters, candidates };
  if (round === 2) g.votes2 = {}; else g.votes1 = {};
  if (!voters.length) return startReveal(r, 'tie', null);
  r.phase = round === 1 ? 'vote' : 'revote';
  setTimer(r, CONFIG.VOTE_MS, () => endVote(r));
  push(r);
}

function endVote(r) {
  const g = r.g;
  if (r.phase !== 'vote' && r.phase !== 'revote') return;
  const votes = g.vote.round === 1 ? g.votes1 : g.votes2;
  const tally = Object.fromEntries(g.vote.candidates.map(t => [t, 0]));
  for (const v of Object.values(votes)) if (v in tally) tally[v]++;
  if (g.vote.round === 1) g.tally1 = tally; else g.tally2 = tally;
  const max = Math.max(0, ...Object.values(tally));
  const top = max > 0 ? Object.keys(tally).map(Number).filter(t => tally[t] === max) : [];
  noTimer(r);
  // 결과는 정해 두고, 선생님이 '결과 공개'를 누르면 보여 줘요
  if (top.length === 1) g.pending = { kind: 'reveal', type: top[0] === g.liar ? 'found' : 'wrong', accused: top[0], votes: max };
  else if (g.vote.round === 1 && top.length > 1) g.pending = { kind: 'defense', tied: top };
  else g.pending = { kind: 'reveal', type: 'tie', accused: null, votes: max };   // 아무도 투표 안 함 / 재투표도 동점 → 라이어 승리
  r.phase = 'voted';
  push(r);
}

function doReveal(r) {
  const g = r.g, p = g.pending;
  if (r.phase !== 'voted' || !p) return false;
  g.pending = null;
  if (p.kind === 'defense') { g.tied = p.tied; g.defenseIdx = -1; nextDefense(r); }
  else startReveal(r, p.type, p.accused, p.votes);
  return true;
}

function nextDefense(r) {
  const g = r.g;
  g.defenseIdx++;
  if (g.defenseIdx >= g.tied.length) return startVote(r, 2);
  r.phase = 'defense';
  setTimer(r, CONFIG.DEFENSE_MS + CONFIG.CAM_MS, () => nextDefense(r));
  push(r);
}

function startReveal(r, type, accused, votes) {
  const g = r.g;
  g.reveal = { type, accused, liar: g.liar, votes: votes || 0 };
  r.phase = 'reveal';
  setTimer(r, CONFIG.REVEAL_MS[type], () => (type === 'out' ? finishRound(r) : startGuess(r)), false);
  push(r);
}

function startGuess(r) {
  r.phase = 'guess';
  r.g.guess = { text: null, correct: null };
  setTimer(r, CONFIG.GUESS_MS + CONFIG.CAM_MS, () => { if (r.g.guess.text === null) { r.g.guess.correct = false; finishRound(r); } });
  push(r);
}

function judge(r, correct) {
  const g = r.g;
  if (r.phase !== 'guess' || g.guess.text === null || g.guess.correct !== null) return false;
  g.guess.correct = !!correct;
  finishRound(r);
  return true;
}

function finishRound(r) {
  const g = r.g, P = CONFIG.POINTS;
  const gains = Object.fromEntries(g.participants.map(t => [t, 0]));
  const type = g.reveal.type;
  const right = !!(g.guess && g.guess.correct);
  if (type === 'out') {
    for (const t of alive(r)) if (t !== g.liar) gains[t] += P.liarOut;
  } else if (type === 'found') {
    if (right) gains[g.liar] += P.liarCaughtGuess;
    else for (const t of g.participants) if (t !== g.liar && (g.votes1[t] === g.liar || g.votes2[t] === g.liar)) gains[t] += P.catchLiar;
  } else {
    gains[g.liar] += P.liarSafe + (right ? P.liarSafeGuess : 0);
  }
  for (const t in gains) r.scores[t] += gains[t];
  g.gains = gains;
  r.prevLiar = g.liar;
  r.history.push({ round: g.id, topic: g.topic, real: g.real, fake: g.fake, liar: g.liar, type, right, gains });
  r.phase = 'result';
  noTimer(r);
  push(r);
}

/* ---------- 화면으로 보내는 정보 ---------- */
const ROUND_PHASES = ['word', 'hint', 'lapBreak', 'vote', 'voted', 'defense', 'revote', 'reveal', 'guess', 'result'];
function view(r) {
  const g = r.g, ph = r.phase, inRound = g && ROUND_PHASES.includes(ph);
  const v = {
    room: r.code, phase: ph, roundNo: r.roundNo, rounds: r.settings.rounds, topics: r.settings.topics,
    connected: connectedTeams(r), scores: r.scores, paused: r.paused,
    deadline: r.paused ? 0 : r.deadline, remaining: r.paused ? r.remaining : 0, serverNow: Date.now(),
    config: { hintMax: CONFIG.HINT_MAX, hintSec: CONFIG.HINT_MS / 1000, camMs: CONFIG.CAM_MS },
  };
  if (inRound) {
    Object.assign(v, {
      gid: g.id, topic: g.topic, participants: g.participants, order: g.order, eliminated: g.eliminated,
      turn: ph === 'hint' ? { team: g.cur, idx: g.turnIdx, total: g.turns.length, lap: Math.floor(g.turnIdx / g.order.length) + 1, done: g.turnDone } : null,
      hints: g.hints.map(h => ({ team: h.team, lap: h.lap, status: h.status, text: h.status === 'ok' ? h.text : null })),
      vote: g.vote && (ph === 'vote' || ph === 'revote') ? { round: g.vote.round, voters: g.vote.voters, candidates: g.vote.candidates,
        count: Object.keys(g.vote.round === 1 ? g.votes1 : g.votes2).length } : null,
      tally1: ph === 'voted' ? null : g.tally1, tally2: ph === 'voted' ? null : g.tally2, tied: g.tied,   // 공개 전에는 득표 수를 숨겨요
      lapBreak: ph === 'lapBreak' ? { next: g.breakLap } : null, voteRound: ph === 'voted' ? g.vote.round : 0,
      defense: ph === 'defense' ? { team: g.tied[g.defenseIdx], idx: g.defenseIdx, total: g.tied.length } : null,
      reveal: ['reveal', 'guess', 'result'].includes(ph) ? g.reveal : null,
      guess: ['guess', 'result'].includes(ph) ? g.guess : null,
      result: ph === 'result' ? { real: g.real, fake: g.fake, liar: g.liar, gains: g.gains, type: g.reveal.type } : null,
    });
  }
  if (ph === 'final') v.history = r.history;
  return v;
}
function teamMe(r, t) {
  const g = r.g, ph = r.phase;
  const me = { team: t, inRound: false };
  if (!g || !ROUND_PHASES.includes(ph) || !g.participants.includes(t)) return me;
  me.inRound = true;
  me.word = t === g.liar ? g.fake : g.real;   // 라이어 모둠도 자기 단어가 진짜인 줄 알아요
  me.out = g.eliminated.includes(t);
  if (g.vote && (ph === 'vote' || ph === 'revote')) {
    const votes = g.vote.round === 1 ? g.votes1 : g.votes2;
    me.canVote = g.vote.voters.includes(t);
    me.myVote = votes[t] || 0;
  }
  if (ph === 'guess' || ph === 'result') me.isLiar = t === g.liar;
  return me;
}
function push(r) {
  if (!r) return;
  const v = view(r);
  nsp.to(TV(r.code)).emit('state', { ...v, settings: { rounds: r.settings.rounds, topics: r.settings.topics, customCount: r.settings.custom.length } });
  for (const t of TEAM_LIST) nsp.to(ST(r.code, t)).emit('state', { ...v, me: teamMe(r, t) });
  const an = nsp.adapter.rooms.get(AN(r.code));
  if (an && an.size) nsp.to(AN(r.code)).emit('answer', answerView(r));
}
// 정답 확인 화면용: 판의 비밀까지 모두 (교사 비밀번호로만 열려요)
function answerView(r) {
  const g = r.g, inRound = g && ROUND_PHASES.includes(r.phase);
  return {
    room: r.code, phase: r.phase, roundNo: r.roundNo, rounds: r.settings.rounds, scores: r.scores, connected: connectedTeams(r),
    round: inRound ? { topic: g.topic, real: g.real, fake: g.fake, liar: g.liar, order: g.order, eliminated: g.eliminated,
      hints: g.hints, votes1: g.votes1, votes2: g.votes2, pending: g.pending, guess: g.guess } : null,
    history: r.history,
  };
}

/* ---------- 소켓 ---------- */
nsp.on('connection', socket => {
  socket.data.teacher = false;

  /* ===== 모둠 기기 ===== */
  socket.on('pad:check', ({ room } = {}, cb) => {
    const r = getRoom(cleanRoom(room));
    if (!r) return ok(cb, { ok: false, msg: '그런 방이 없어요. 방 코드를 다시 확인하세요.' });
    ok(cb, { ok: true, room: r.code, connected: connectedTeams(r), phase: r.phase });
  });

  socket.on('pad:join', ({ room, team } = {}, cb) => {
    const code0 = cleanRoom(room);
    const lim = rooms[code0] && socket.data.room !== code0 ? limit.check('liar', code0) : '';   // 사용 시간 갱신 전에 확인
    if (lim) return ok(cb, { ok: false, full: true, msg: lim });
    const r = getRoom(code0);
    team = Number(team);
    if (!r || !TEAM_LIST.includes(team)) return ok(cb, { ok: false, msg: '들어갈 수 없어요. 방 코드를 다시 확인하세요.' });
    for (const s of [...socket.rooms]) if (s.startsWith('S:')) socket.leave(s);
    socket.join(SR(r.code)); socket.join(ST(r.code, team));
    socket.data.room = r.code; socket.data.team = team;
    ok(cb, { ok: true });
    push(r);
  });

  function padRoom(cb) {
    const r = getRoom(socket.data.room), t = socket.data.team;
    if (!r || !t) { ok(cb, { ok: false, msg: '방에 다시 들어와 주세요.' }); return null; }
    return r;
  }

  socket.on('pad:hint', ({ text } = {}, cb) => {
    const r = padRoom(cb); if (!r) return;
    const g = r.g, t = socket.data.team;
    if (r.phase !== 'hint' || g.cur !== t || g.turnDone) return ok(cb, { ok: false, msg: '지금은 우리 모둠 차례가 아니에요.' });
    if (r.paused) return ok(cb, { ok: false, msg: '잠깐 멈춤 중이에요.' });
    const v = cleanText(text, CONFIG.HINT_MAX);
    if (squash(v).length < 1) return ok(cb, { ok: false, msg: '힌트를 입력하세요.' });
    if (hasBad(v)) return ok(cb, { ok: false, msg: '고운 말로 다시 써 주세요.' });
    if (g.hints.some(h => h.status === 'ok' && squash(h.text) === squash(v))) return ok(cb, { ok: false, msg: '이미 나온 힌트예요. 다른 힌트를 써 주세요.' });
    const word = t === g.liar ? g.fake : g.real;
    if (squash(v).includes(squash(word))) {
      ok(cb, { ok: true, out: true });
      return endTurn(r, 'out');
    }
    ok(cb, { ok: true });
    endTurn(r, 'ok', v);
  });

  socket.on('pad:vote', ({ target } = {}, cb) => {
    const r = padRoom(cb); if (!r) return;
    const g = r.g, t = socket.data.team; target = Number(target);
    if ((r.phase !== 'vote' && r.phase !== 'revote') || !g.vote) return ok(cb, { ok: false, msg: '지금은 투표 시간이 아니에요.' });
    if (r.paused) return ok(cb, { ok: false, msg: '잠깐 멈춤 중이에요.' });
    const votes = g.vote.round === 1 ? g.votes1 : g.votes2;
    if (!g.vote.voters.includes(t)) return ok(cb, { ok: false, msg: '우리 모둠은 이번 투표에 참여할 수 없어요.' });
    if (votes[t]) return ok(cb, { ok: false, msg: '이미 투표했어요.' });
    if (target === t || !g.vote.candidates.includes(target)) return ok(cb, { ok: false, msg: '그 모둠에는 투표할 수 없어요.' });
    votes[t] = target;
    ok(cb, { ok: true });
    if (g.vote.voters.every(x => votes[x])) setTimer(r, 900, () => endVote(r), false);
    push(r);
  });

  socket.on('pad:guess', ({ text } = {}, cb) => {
    const r = padRoom(cb); if (!r) return;
    const g = r.g, t = socket.data.team;
    if (r.phase !== 'guess' || t !== g.liar || g.guess.text !== null) return ok(cb, { ok: false, msg: '지금은 정답을 낼 수 없어요.' });
    const v = cleanText(text, 15);
    if (!squash(v)) return ok(cb, { ok: false, msg: '정답을 입력하세요.' });
    if (hasBad(v)) return ok(cb, { ok: false, msg: '고운 말로 다시 써 주세요.' });
    g.guess.text = v;
    g.guess.real = g.real;   // 답을 낸 뒤에는 화면에 진짜 제시어를 보여 줘도 돼요 (선생님이 오타를 판정할 수 있게)
    noTimer(r);
    if (squash(v) === squash(g.real)) {   // 정확히 맞힘 → 화면이 '정답!'을 보여 줄 틈을 두고 결과로
      g.guess.auto = true;
      setTimer(r, CONFIG.AUTO_RIGHT_MS, () => { g.guess.correct = true; finishRound(r); }, false);
    }   // 다르면 선생님이 '정답 인정' / '오답'을 눌러요 (오타 봐주기)
    ok(cb, { ok: true });
    push(r);
  });

  /* ===== 교사 (TV 화면) ===== */
  socket.on('tv:auth', ({ pin } = {}, cb) => {
    if (!TEACHER_PASSWORD()) return ok(cb, { ok: false, msg: '서버에 교사 비밀번호(TEACHER_PASSWORD)가 설정되지 않았어요.' });
    socket.data.teacher = String(pin || '').trim() === TEACHER_PASSWORD();
    ok(cb, { ok: socket.data.teacher, msg: socket.data.teacher ? '' : '교사 비밀번호가 틀렸어요.', topics: TOPIC_NAMES });
  });
  const T = (cb) => { if (!socket.data.teacher) { ok(cb, { ok: false, msg: '교사 비밀번호가 필요해요.' }); return null; }
    const r = getRoom(socket.data.room); if (!r) { ok(cb, { ok: false, msg: '방을 다시 열어 주세요.' }); return null; } return r; };

  socket.on('tv:open', ({ room } = {}, cb) => {
    if (!socket.data.teacher) return ok(cb, { ok: false, msg: '교사 비밀번호가 필요해요.' });
    const code = cleanRoom(room);
    if (!code) return ok(cb, { ok: false, msg: '방 코드를 입력하세요. (예: 6-3)' });
    let existed = !!rooms[code];
    const lim = socket.data.room !== code ? limit.check('liar', existed ? code : null) : '';
    if (lim) return ok(cb, { ok: false, full: true, msg: lim });
    if (!existed) {
      if (Object.keys(rooms).length >= CONFIG.MAX_ROOMS) return ok(cb, { ok: false, msg: '열린 방이 너무 많아요. 잠시 후 다시 시도하세요.' });
      rooms[code] = newRoom(code);
    }
    for (const s of [...socket.rooms]) if (s.startsWith('V:')) socket.leave(s);
    socket.join(TV(code)); socket.data.room = code;
    ok(cb, { ok: true, room: code, existed, settings: { ...rooms[code].settings, custom: undefined, customCount: rooms[code].settings.custom.length } });
    push(rooms[code]);
  });

  socket.on('tch:settings', ({ rounds, topics, customText } = {}, cb) => {
    const r = T(cb); if (!r) return;
    if (r.phase !== 'lobby' && r.phase !== 'final') return ok(cb, { ok: false, msg: '게임 중에는 설정을 바꿀 수 없어요.' });
    const n = Math.max(1, Math.min(CONFIG.MAX_ROUNDS, Math.floor(Number(rounds) || 3)));
    const tp = Array.from({ length: n }, (_, i) => { const x = Array.isArray(topics) ? topics[i] : ''; return (TOPICS[x] || x === '무작위' || x === '선생님') ? x : '무작위'; });
    const { pairs, bad } = parseCustom(customText);
    const need = tp.filter(x => x === '선생님').length;
    if (bad.length) return ok(cb, { ok: false, msg: `이 줄을 다시 확인하세요 (한 줄에 "진짜, 가짜" 두 단어, 두 글자 이상): ${bad.slice(0, 3).join(' / ')}` });
    if (pairs.length < need) return ok(cb, { ok: false, msg: `'선생님 선택' 판이 ${need}개예요. 단어 쌍을 ${need}개 이상 입력하세요. (지금 ${pairs.length}개)` });
    r.settings = { rounds: n, topics: tp, customText: String(customText || '').slice(0, 2000), custom: pairs };
    ok(cb, { ok: true, customCount: pairs.length });
    push(r);
  });

  socket.on('tch:start', (_, cb) => {   // 게임 시작 / 다음 판
    const r = T(cb); if (!r) return;
    if (r.phase === 'lobby' || r.phase === 'final') {
      r.roundNo = 0; r.usedWords = new Set(); r.customUsed = 0; r.prevLiar = 0; r.prevTopic = ''; r.history = [];
      r.scores = Object.fromEntries(TEAM_LIST.map(t => [t, 0]));
    } else if (r.phase !== 'result') return ok(cb, { ok: false, msg: '지금은 다음 판으로 넘어갈 수 없어요.' });
    if (r.phase === 'result' && r.roundNo >= r.settings.rounds) { r.phase = 'final'; noTimer(r); ok(cb, { ok: true, final: true }); return push(r); }
    const err = startRound(r);
    if (err) return ok(cb, { ok: false, msg: err });
    ok(cb, { ok: true });
    push(r);
  });

  socket.on('tch:hints', (_, cb) => {   // 제시어 확인 끝 → 힌트 시작
    const r = T(cb); if (!r) return;
    if (r.phase !== 'word') return ok(cb, { ok: false });
    ok(cb, { ok: true });
    nextTurn(r);
  });

  socket.on('tch:nextLap', (_, cb) => {   // 쉬는 시간 끝 → 다음 바퀴
    const r = T(cb); if (!r) return;
    if (r.phase !== 'lapBreak') return ok(cb, { ok: false });
    r.g.lapStarted = r.g.breakLap; r.phase = 'hint';
    ok(cb, { ok: true });
    nextTurn(r);
  });

  socket.on('tch:reveal', (_, cb) => {   // 투표 끝 → 결과 공개
    const r = T(cb); if (!r) return;
    ok(cb, { ok: doReveal(r) });
  });

  socket.on('tch:pause', (_, cb) => {
    const r = T(cb); if (!r) return;
    if (r.paused) {   // 다시 계속
      const fn = r.timerFn, rem = Math.max(1500, r.remaining);
      if (fn) setTimer(r, rem, fn, true); else r.paused = false;
    } else {
      if (!r.timer || !r.deadline) return ok(cb, { ok: false, msg: '지금은 멈출 시간이 없어요.' });
      r.remaining = Math.max(0, r.timerEnd - Date.now());
      clearTimer(r); r.seq++; r.paused = true;
    }
    ok(cb, { ok: true, paused: r.paused });
    push(r);
  });

  socket.on('tch:addTime', (_, cb) => {
    const r = T(cb); if (!r) return;
    if (r.paused) { r.remaining += CONFIG.ADD_MS; ok(cb, { ok: true }); return push(r); }
    if (!r.timer || !r.deadline) return ok(cb, { ok: false, msg: '지금은 시간을 늘릴 수 없어요.' });
    const rem = r.timerEnd - Date.now() + CONFIG.ADD_MS;
    setTimer(r, rem, r.timerFn, true);
    ok(cb, { ok: true });
    push(r);
  });

  socket.on('tch:skip', (_, cb) => {   // 이 차례 넘기기 / 변론 넘기기 / 투표 마감
    const r = T(cb); if (!r) return;
    if (r.paused) { r.paused = false; }
    if (r.phase === 'hint' && !r.g.turnDone) endTurn(r, 'timeout');
    else if (r.phase === 'defense') nextDefense(r);
    else if (r.phase === 'vote' || r.phase === 'revote') endVote(r);
    else if (r.phase === 'guess' && r.g.guess.text === null) { r.g.guess.correct = false; finishRound(r); }
    else return ok(cb, { ok: false });
    ok(cb, { ok: true });
  });

  socket.on('tch:hide', ({ idx } = {}, cb) => {   // 힌트 가리기
    const r = T(cb); if (!r || !r.g) return;
    const h = r.g.hints[Number(idx)];
    if (!h || h.status !== 'ok') return ok(cb, { ok: false });
    h.status = 'hidden';
    ok(cb, { ok: true });
    push(r);
  });

  socket.on('tch:judge', ({ correct } = {}, cb) => {
    const r = T(cb); if (!r) return;
    ok(cb, { ok: judge(r, correct) });
  });

  socket.on('tch:reset', (_, cb) => {   // 처음부터 (점수 0, 대기실로)
    const r = T(cb); if (!r) return;
    noTimer(r);
    Object.assign(r, { phase: 'lobby', g: null, roundNo: 0, usedWords: new Set(), customUsed: 0, prevLiar: 0, prevTopic: '', history: [],
      scores: Object.fromEntries(TEAM_LIST.map(t => [t, 0])) });
    ok(cb, { ok: true });
    push(r);
  });

  socket.on('tch:end', (_, cb) => {   // 지금까지 점수로 최종 결과
    const r = T(cb); if (!r) return;
    noTimer(r); r.phase = 'final';
    ok(cb, { ok: true });
    push(r);
  });

  /* ===== 교사 정답 확인 (선생님 휴대폰) ===== */
  socket.on('ans:open', ({ pin, room } = {}, cb) => {
    if (!TEACHER_PASSWORD()) return ok(cb, { ok: false, msg: '서버에 교사 비밀번호(TEACHER_PASSWORD)가 설정되지 않았어요.' });
    if (String(pin || '').trim() !== TEACHER_PASSWORD()) return ok(cb, { ok: false, msg: '교사 비밀번호가 틀렸어요.' });
    const r = getRoom(cleanRoom(room));
    if (!r) return ok(cb, { ok: false, msg: '그런 방이 없어요. TV 화면에서 먼저 방을 여세요.' });
    for (const s of [...socket.rooms]) if (s.startsWith('A:')) socket.leave(s);
    socket.join(AN(r.code));
    ok(cb, { ok: true, room: r.code });
    socket.emit('answer', answerView(r));
  });

  socket.on('disconnect', () => { const r = rooms[socket.data.room]; if (r) push(r); });
});

/* 오래 안 쓴 방 정리 */
const cleaner = setInterval(() => {
  const limit = Date.now() - CONFIG.ROOM_IDLE_MS;
  for (const k in rooms) if (rooms[k].touched < limit) { clearTimer(rooms[k]); delete rooms[k]; }
}, 10 * 60 * 1000);
if (cleaner.unref) cleaner.unref();

if (testConfig) return { rooms, CONFIG };
};
