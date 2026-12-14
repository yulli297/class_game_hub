'use strict';
// =====================================================
//  수학 땅 따먹기 (모둠 대항 · 6학년 수학 단답형)
//  Node.js + Express + Socket.io — 수업 게임 모음 서버에 /hexmath 로 들어가요
//
//  · 선생님(교사 화면)이 방을 열면 모둠 기기(모둠당 1대)가 방 코드로 들어와 1~6모둠을 골라요.
//  · 한 라운드 흐름: 문제 풀이(solve) → 땅 점령 선택(claim) → (겹치면 다시 고르기 repick)
//                  → 결과 공개(reveal) → 선생님이 [다음 라운드] → … → 최종 결과(gameover)
//  · 모둠마다 서로 다른 문제(같은 차시·같은 난이도)를 받아요. 정답은 서버에만 있어요.
//  · 5의 배수 라운드는 보너스 심화 문제 → 맞히면 특수 효과 1개 (한 칸 추가 / 원격 점프 / 다음 턴 2칸)
//  · 타이머는 서버에만 있어요. 화면은 남은 시간을 보여 주기만 해요.
//  · 데이터는 서버 메모리에만 있어요. 서버가 다시 켜지면 열린 방이 사라져요 → 교사 화면의 [백업 저장] 활용
// =====================================================
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const hexGrid = require('./hexGrid');
const lessons = require('./lessons');
const bonus = require('./bonusProblems');
const K = require('../card/game/units/_common');   // 분수 입력 형식 확인용 (읽기만 해요)
const BAD = require('../relay/words');              // 비속어 목록은 릴레이 이야기와 같이 써요 (읽기만 해요)
const limit = require('../classLimit');             // 동시 사용 반 수 제한 (게임마다 6반)
const adminHub = require('../adminHub');

module.exports = function mount(app, nsp, testConfig) {

/* ---------- 설정 (여기 숫자만 바꾸면 규칙이 바뀌어요) ---------- */
const CONFIG = {
  MIN_TEAMS: 2,
  MAX_TEAMS: 6,
  DEFAULT_TEAMS: 6,
  ALLOWED_ROUNDS: [10, 15, 20],
  DEFAULT_ROUNDS: 15,
  SOLVE_MS: 60000,            // 문제 풀이 시간 (교사가 30~120초로 바꿀 수 있음)
  BONUS_SOLVE_MS: 75000,      // 보너스 라운드 풀이 시간 (풀이 시간을 바꾸면 같은 비율로 늘어나요)
  CLAIM_MS: 35000,            // 땅 고르기 시간
  REPICK_MS: 25000,           // 겹쳐서 다시 고르는 시간
  ADD_MS: 20000,              // 교사 '+20초'
  MAX_TIMER_MS: 10 * 60 * 1000,
  MAX_ATTEMPTS: 2,            // 제출 기회 (1차 오답 → 3초 뒤 1번 더)
  RETRY_COOLDOWN_MS: 3000,
  BONUS_EVERY: 5,             // 5의 배수 라운드마다 보너스 심화 문제
  AUTO_ADVANCE_MS: 1500,      // 모두 다 풀었을 때 '정답!' 화면을 잠깐 보여 준 뒤 넘어가는 시간
  SOLVE_SEC_MIN: 30,
  SOLVE_SEC_MAX: 120,
  NAME_MAX: 8,                // 모둠 이름 최대 글자 수
  ANSWER_MAX: 40,             // 답 입력 최대 글자 수
  MAX_ROOMS: 60,
  ROOM_IDLE_MS: 3 * 60 * 60 * 1000,   // 3시간 동안 안 쓴 방은 자동으로 닫음
  IDLE_DISCONNECT_MS: 15 * 60 * 1000, // 로비·종료 화면에서 15분 동안 아무것도 안 하면 접속 종료 (게임 중에는 제외)
  MAX_TEACHER_TOKENS: 8,
  BACKUP_MAX_CHARS: 400000,
};
if (testConfig) Object.assign(CONFIG, testConfig);
const TEACHER_PASSWORD = () => (process.env.TEACHER_PASSWORD || '').trim();
const DEBUG_ANSWERS = process.env.DEBUG_ANSWERS === '1';   // 테스트 전용! 켜져 있을 때만 학생 화면에 정답을 같이 보내요
const TEAM_IDS = Array.from({ length: CONFIG.MAX_TEAMS }, (_, i) => i + 1);
const PLAY_PHASES = new Set(['solve', 'claim', 'repick', 'reveal']);   // '게임 진행 중' (15분 자동 종료 제외)

const EFFECTS = Object.freeze({
  extra_now: Object.freeze({ id: 'extra_now', name: '한 칸 추가 점령', desc: '이번 라운드에 2칸을 점령해요. (고른 칸에 이어서 넓힐 수 있어요)' }),
  jump5: Object.freeze({ id: 'jump5', name: '원격 점프', desc: `이번 라운드에 내 땅에서 ${hexGrid.JUMP_DIST}칸 이내의 빈 칸 아무 곳이나 1칸 점령해요.` }),
  double_next: Object.freeze({ id: 'double_next', name: '다음 턴 2칸 점령', desc: '다음 라운드에 문제를 맞히면 2칸을 점령해요. (틀리면 사라져요)' }),
});

/* ---------- 정적 파일 · 주소 ---------- */
app.use(express.static(path.join(__dirname, 'public')));
app.get('/teacher', (req, res) => res.sendFile(path.join(__dirname, 'public', 'teacher.html')));
app.get('/health', (req, res) => res.send('ok'));
app.get('/qr', async (req, res) => {
  try {
    const code = cleanRoom(req.query.c);
    const url = `${req.protocol}://${req.get('host')}${req.baseUrl}/` + (code ? `?c=${encodeURIComponent(code)}` : '');
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    res.set('Content-Type', 'image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(svg);
  } catch (e) { res.status(500).end(); }
});
const CATALOG = lessons.getCatalog();   // 차시 목록은 바뀌지 않으니 한 번만 만들어요
app.get('/catalog', (req, res) => res.set('Cache-Control', 'public, max-age=600').json(CATALOG));

/* ---------- 도구 ---------- */
function cleanRoom(s) { return String(s || '').normalize('NFC').trim().replace(/[^\w가-힣\-]/g, '').slice(0, 20).toUpperCase(); }
function cleanText(s, max) { return String(s ?? '').normalize('NFC').replace(/[\u0000-\u001f<>&"'`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); }
const safe = fn => { try { fn(); } catch (e) { console.error('[수학 땅 따먹기 오류]', e); } };
const newToken = () => crypto.randomBytes(16).toString('hex');
const defaultName = t => `${t}모둠`;
const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

function passwordOk(pw) {
  const want = TEACHER_PASSWORD();
  if (!want) return true;   // 비밀번호를 안 넣었으면 (로컬 개발) 통과
  const a = crypto.createHash('sha256').update(String(pw ?? '').trim()).digest();
  const b = crypto.createHash('sha256').update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

/* 비속어 찾기 (라이어 게임과 같은 방법: 숫자·기호를 끼우거나 띄어 써도 잡아요) */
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
  for (const ex of BAD.BAD_EXCEPTIONS || []) masked = masked.split(ex).join('#'.repeat(ex.length));
  return (BAD.BAD_WORDS || []).some(b => b && masked.includes(b.toLowerCase()));
}

/* ---------- 방 ---------- */
const rooms = new Map();
const SR = code => 'S:' + code;                  // 모둠 기기 전체
const ST = (code, t) => 'S:' + code + ':' + t;   // 한 모둠
const TC = code => 'T:' + code;                  // 교사 화면 (정답 해설 포함)
const DV = code => 'V:' + code;                  // 발표(TV) 화면 (정답 없음)

const newStats = () => ({ correct: 0, wrong: 0, timeout: 0, bonusCorrect: 0, firstTry: 0, tilesClaimed: 0 });
function newTeam(id) { return { id, name: defaultName(id), bagState: {}, bonusState: {}, nextDouble: false, stats: newStats() }; }

function newRoom(code) {
  return {
    code, createdAt: Date.now(), touched: Date.now(), teacherTokens: [],
    settings: { teamCount: CONFIG.DEFAULT_TEAMS, totalRounds: CONFIG.DEFAULT_ROUNDS, lessonIds: [], solveSec: Math.round(CONFIG.SOLVE_MS / 1000) },
    teams: Object.fromEntries(TEAM_IDS.map(t => [t, newTeam(t)])),
    phase: 'lobby', round: 0, grid: null, rs: null, history: [], final: null, notice: '',
    solveSeq: 0, timer: null, timerFn: null, timerEnd: 0, deadline: 0, phaseMs: 0, seq: 0,
  };
}
function getRoom(code) { const r = rooms.get(code); if (r) r.touched = Date.now(); return r; }

const chSize = ch => nsp.adapter.rooms.get(ch)?.size || 0;
limit.register('hexmath', () => [...rooms.values()].map(r => ({
  id: r.code, online: chSize(SR(r.code)) + chSize(TC(r.code)) + chSize(DV(r.code)), last: r.touched,
})));
const HEX_PHASE = { lobby: '대기 중', gameover: '최종 결과' };
adminHub.register('hexmath', {
  list: () => [...rooms.values()].map(r => {
    const stu = chSize(SR(r.code));
    const tch = chSize(TC(r.code)) + chSize(DV(r.code));
    const isLive = PLAY_PHASES.has(r.phase);
    return {
      id: r.code,
      name: r.code,
      phase: HEX_PHASE[r.phase] || '게임 진행 중',
      isLive,
      detail: r.round ? `${r.round}/${r.settings.totalRounds}라운드 · ${connectedTeams(r).length}/${r.settings.teamCount}모둠` : `${connectedTeams(r).length}/${r.settings.teamCount}모둠 접속`,
      online: stu + tch,
      teachers: tch,
      students: stu,
      createdAt: r.createdAt || r.touched,
      lastActive: r.touched,
    };
  }),
  close: (code) => {
    const r = rooms.get(code);
    if (!r) return { ok: false, msg: '이미 닫힌 방이에요.' };
    closeRoom(r, '관리자가 방을 닫았어요.');
    return { ok: true };
  },
});
const activeTeams = r => TEAM_IDS.slice(0, r.settings.teamCount);
const connectedTeams = r => activeTeams(r).filter(t => chSize(ST(r.code, t)) > 0);

function leaveAll(sk) { for (const ch of [...sk.rooms]) if (ch !== sk.id) sk.leave(ch); }
// 모둠 수가 줄었을 때 없어진 모둠 기기는 다시 고르게 해요
function kickTeamsAbove(r, n) {
  for (const t of TEAM_IDS) {
    if (t <= n) continue;
    const ids = nsp.adapter.rooms.get(ST(r.code, t));
    if (!ids) continue;
    for (const id of [...ids]) {
      const sk = nsp.sockets.get(id);
      if (!sk) continue;
      sk.emit('kicked', { msg: '모둠 수가 바뀌었어요. 모둠을 다시 골라 주세요.', reselect: true });
      leaveAll(sk); sk.data.role = null; sk.data.team = 0; sk.data.room = null;
    }
  }
}

/* ---------- 타이머 (서버에만 있음) ---------- */
function clearTimer(r) { if (r.timer) clearTimeout(r.timer); r.timer = null; }
function setTimer(r, ms, fn, show = true) {
  clearTimer(r);
  const my = ++r.seq;
  ms = Math.max(0, Math.min(CONFIG.MAX_TIMER_MS, Math.round(ms)));
  r.timerFn = fn; r.timerEnd = Date.now() + ms;
  if (show) { r.deadline = r.timerEnd; r.phaseMs = ms; } else { r.deadline = 0; }
  r.timer = setTimeout(() => {
    if (r.seq !== my || rooms.get(r.code) !== r) return;
    r.timer = null; r.deadline = 0;
    safe(fn);
  }, ms);
}
function noTimer(r) { clearTimer(r); r.seq++; r.deadline = 0; r.timerFn = null; r.timerEnd = 0; r.phaseMs = 0; }

/* ---------- 문제 ---------- */
function solveMsOf(r, isBonus) {
  const base = r.settings.solveSec * 1000;
  return isBonus ? Math.round(base * CONFIG.BONUS_SOLVE_MS / CONFIG.SOLVE_MS) : base;
}
function makeProblemFor(r, t, isBonus, avoid) {
  const team = r.teams[t];
  for (let tries = 0; tries < 3; tries++) {
    if (isBonus) {
      try { return bonus.makeBonusProblem(r.settings.lessonIds, team.bonusState, { avoidTexts: avoid }); }
      catch (e) { console.error('[수학 땅 따먹기] 보너스 문제 만들기 오류', e); }
    }
    try { const p = lessons.nextProblemForTeam(team.bagState, r.settings.lessonIds, { avoidTexts: avoid }); if (p) return p; }
    catch (e) { console.error('[수학 땅 따먹기] 문제 만들기 오류', e); }
  }
  return null;
}
const pubProblem = p => (!p ? null : p.isBonus ? bonus.publicBonusProblem(p) : lessons.publicProblem(p));

// 답의 '모양'이 틀렸는지 (기회를 깎지 않고 바로 안내)
function formatHint(p, ans) {
  if (p.inputType === 'symbol') return lessons.answerHint(p, ans);
  if (p.inputType === 'frac') return K.parseFrac(lessons.normalizeFracInput(ans)) ? '' : '분수는 「2 1/3」 또는 「3/4」처럼 써 주세요.';
  return lessons.parseNumber100(ans) === null ? '숫자로 써 주세요. (소수는 둘째 자리까지)' : '';
}

function drawEffect(r) {
  const last = r.round >= r.settings.totalRounds;
  const pool = last ? ['extra_now', 'jump5'] : ['extra_now', 'jump5', 'double_next'];   // 마지막 라운드엔 '다음 턴'이 없어요
  return pool[Math.floor(Math.random() * pool.length)];
}

/* ---------- 라운드 진행 ---------- */
function startGame(r) {
  const s = r.settings;
  for (const t of TEAM_IDS) Object.assign(r.teams[t], { bagState: {}, bonusState: {}, nextDouble: false, stats: newStats() });
  r.grid = hexGrid.createGrid({ teamCount: s.teamCount, totalRounds: s.totalRounds });
  r.round = 1; r.history = []; r.final = null; r.notice = ''; r.solveSeq = 0;
  startSolve(r);
}

function startSolve(r) {
  noTimer(r);
  const isBonus = r.round % CONFIG.BONUS_EVERY === 0;
  const rs = {
    round: r.round, isBonus, problems: {}, status: {}, claim: {}, step: null,
    claimed: [], conflicts: [], autoAssigned: [], log: [], buffs: { used: [], lost: [], gained: [] },
    repickRound: 0, result: null, solvers: [],
  };
  const avoid = new Set();
  const online = new Set(connectedTeams(r));
  for (const t of activeTeams(r)) {
    const p = makeProblemFor(r, t, isBonus, avoid);
    if (p) avoid.add(p.text);
    rs.problems[t] = p;
    rs.status[t] = { attempts: 0, solved: false, failed: !p, solvedAt: 0, solveSeq: 0, lastWrongAt: 0, effect: null, answers: [], seen: online.has(t) };
  }
  r.rs = rs;
  r.phase = 'solve';
  setTimer(r, solveMsOf(r, isBonus), () => enterClaimPhase(r));
  push(r);
}

// 접속 중인 모둠이 모두 끝났으면 (정답 또는 오답 확정) 잠깐 보여 준 뒤 점령 단계로
function checkSolveDone(r) {
  if (r.phase !== 'solve' || !r.deadline) return;
  const on = connectedTeams(r);
  if (!on.length) return;   // 접속한 모둠이 없으면 타이머까지 기다려요
  if (on.every(t => { const st = r.rs.status[t]; return st && (st.solved || st.failed); })) {
    setTimer(r, CONFIG.AUTO_ADVANCE_MS, () => enterClaimPhase(r), false);
  }
}

function enterClaimPhase(r) {
  if (r.phase !== 'solve' || !r.rs) return;
  noTimer(r);
  const rs = r.rs, nameOf = t => r.teams[t].name;
  // 이번 라운드 성적 기록
  for (const t of activeTeams(r)) {
    const st = rs.status[t], S = r.teams[t].stats;
    if (st.solved) { S.correct++; if (rs.problems[t] && rs.problems[t].isBonus) S.bonusCorrect++; if (st.attempts === 0) S.firstTry++; }
    else if (st.attempts > 0 || st.failed) S.wrong++;
    else if (st.seen) S.timeout++;
  }
  rs.solvers = activeTeams(r).filter(t => rs.status[t].solved)
    .sort((a, b) => (rs.status[a].solvedAt - rs.status[b].solvedAt) || (rs.status[a].solveSeq - rs.status[b].solveSeq));
  // 버프 정리: 지난 라운드 '다음 턴 2칸' → 맞혔으면 이번에 쓰고, 틀렸으면 사라짐
  for (const t of activeTeams(r)) {
    const team = r.teams[t], st = rs.status[t];
    if (st.solved) {
      const carryDouble = team.nextDouble ? 1 : 0;
      if (carryDouble) { team.nextDouble = false; rs.buffs.used.push(t); rs.log.push(`${nameOf(t)}: 지난 보너스 효과로 이번에 2칸을 점령해요!`); }
      const bonusExtra = st.effect === 'extra_now' ? 1 : 0;
      rs.claim[t] = {
        need: 1 + bonusExtra + carryDouble, mode: st.effect === 'jump5' ? 'jump5' : 'adjacent',
        bonusExtra, carryDouble, picks: null, submitted: false, auto: false, lost: [],
      };
    } else if (team.nextDouble) {
      team.nextDouble = false; rs.buffs.lost.push(t);
      rs.log.push(`${nameOf(t)}: 이번 문제를 맞히지 못해 '다음 턴 2칸 점령' 효과가 사라졌어요.`);
    }
  }
  // 이번에 새로 얻은 '다음 턴 2칸'은 다음 라운드에 써요
  for (const t of rs.solvers) {
    if (rs.status[t].effect === 'double_next') { r.teams[t].nextDouble = true; rs.buffs.gained.push(t); rs.log.push(`${nameOf(t)}: 보너스 효과 '다음 턴 2칸 점령'을 얻었어요!`); }
    else if (rs.status[t].effect) rs.log.push(`${nameOf(t)}: 보너스 효과 '${EFFECTS[rs.status[t].effect].name}' 발동!`);
  }
  if (!rs.solvers.length || !hexGrid.getEmptyKeys(r.grid).length) {
    if (!rs.solvers.length) rs.log.push('이번 라운드는 점령한 모둠이 없어요.');
    return enterRevealPhase(r);
  }
  r.phase = 'claim';
  rs.step = { kind: 'claim', no: 0, targets: rs.solvers.slice() };
  setTimer(r, CONFIG.CLAIM_MS, () => finishClaimStep(r));
  push(r);
}

// 이번 단계 대상 모둠 중 접속한 모둠이 모두 냈으면 바로 판정
function checkClaimDone(r) {
  if ((r.phase !== 'claim' && r.phase !== 'repick') || !r.rs.step) return;
  const targets = r.rs.step.targets, on = new Set(connectedTeams(r));
  const live = targets.filter(t => on.has(t));
  if (!live.length) return;   // 접속한 대상이 없으면 타이머까지 기다려요 (그 뒤 자동 배정)
  if (live.every(t => r.rs.claim[t].submitted)) finishClaimStep(r);
}

const sortBySolve = (rs, list) => list.slice().sort((a, b) =>
  (rs.status[a].solvedAt - rs.status[b].solvedAt) || (rs.status[a].solveSeq - rs.status[b].solveSeq) || (a - b));

// 이번 단계(점령 또는 다시 고르기) 판정: 먼저 푼 모둠부터 차례로 점령
function finishClaimStep(r) {
  if ((r.phase !== 'claim' && r.phase !== 'repick') || !r.rs || !r.rs.step) return;
  noTimer(r);
  const rs = r.rs, grid = r.grid, nameOf = t => r.teams[t].name;
  for (let guard = 0; guard < 20; guard++) {
    const stepNo = rs.step.no, pending = [];
    for (const t of sortBySolve(rs, rs.step.targets)) {
      const c = rs.claim[t], st = rs.status[t];
      let picks;
      if (c.submitted && Array.isArray(c.picks)) picks = c.picks;
      else {
        // 시간 안에 못 고른 모둠 → 지금 비어 있는 유효한 칸을 서버가 대신 골라요 (숨은 칸이라 랜덤)
        picks = hexGrid.autoPicks(grid, t, { count: c.need, mode: c.mode });
        c.auto = true;
        if (picks.length) { rs.autoAssigned.push({ teamId: t, keys: picks.slice(), step: stepNo }); rs.log.push(`${nameOf(t)}: 시간이 끝나 서버가 ${picks.length}칸을 대신 골랐어요.`); }
      }
      const res = hexGrid.resolveClaims(grid, r.round, [{ teamId: t, solvedAt: st.solvedAt, solveSeq: st.solveSeq, picks, mode: c.mode, picksNeeded: c.need }]);
      for (const x of res.claimed) { rs.claimed.push({ ...x, step: stepNo }); r.teams[t].stats.tilesClaimed++; }
      for (const x of res.conflicts) {
        rs.conflicts.push({ ...x, step: stepNo });
        rs.log.push(`${nameOf(x.winnerTeamId)}이(가) 먼저 풀어서 같은 칸을 차지했어요 → ${nameOf(t)}은(는) 다른 칸을 다시 골라요.`);
      }
      for (const p of res.needRepick) pending.push(p);
      // resolveClaims가 빈 칸이 없어 재선택을 빼 버린 경우도 아래에서 다시 확인해요
    }
    const emptyLeft = hexGrid.getEmptyKeys(grid).length;
    const need = emptyLeft > 0 ? pending.map(p => ({ ...p, remainingPicks: Math.min(p.remainingPicks, emptyLeft) })).filter(p => p.remainingPicks > 0) : [];
    if (!need.length) return enterRevealPhase(r);

    rs.repickRound++;
    for (const p of need) {
      const old = rs.claim[p.teamId];
      const lost = rs.conflicts.filter(x => x.step === stepNo && x.teamId === p.teamId).map(x => ({ key: x.key, winnerTeamId: x.winnerTeamId }));
      rs.claim[p.teamId] = { ...old, need: p.remainingPicks, mode: p.mode, picks: null, submitted: false, auto: false, lost };
    }
    rs.step = { kind: 'repick', no: rs.repickRound, targets: need.map(p => p.teamId) };
    if (rs.repickRound > CONFIG.MAX_TEAMS + 2) continue;   // 안전 장치: 너무 많이 반복되면 남은 칸을 자동 배정
    r.phase = 'repick';
    setTimer(r, CONFIG.REPICK_MS, () => finishClaimStep(r));
    // 다시 골라야 하는 모둠에게 따로 알림 (누가 먼저 가져갔는지 + 남은 칸 수)
    for (const p of need) {
      nsp.to(ST(r.code, p.teamId)).emit('repick', {
        remainingPicks: p.remainingPicks, mode: p.mode,
        lost: rs.claim[p.teamId].lost.map(x => ({ ...x, winnerName: nameOf(x.winnerTeamId) })),
      });
    }
    return push(r);
  }
  enterRevealPhase(r);   // 여기까지 오는 일은 없지만 혹시 몰라서
}

function enterRevealPhase(r) {
  noTimer(r);
  const rs = r.rs;
  r.phase = 'reveal';
  if (rs) {
    rs.step = null;
    rs.result = buildRoundResult(r);
    r.history.push({
      round: rs.round, isBonus: rs.isBonus,
      teams: rs.result.teams.map(x => ({ teamId: x.teamId, outcome: x.outcome, effect: x.effect ? x.effect.id : null, claimed: x.claimed.length })),
    });
    if (r.history.length > 40) r.history.shift();
  }
  push(r);
}

function outcomeOf(st) {
  if (st.solved) return 'correct';
  if (st.attempts > 0 || st.failed) return 'wrong';
  return st.seen ? 'timeout' : 'absent';
}
function buildRoundResult(r) {
  const rs = r.rs;
  const order = rs.solvers || [];
  return {
    round: rs.round, isBonus: rs.isBonus, noClaims: rs.claimed.length === 0,
    teams: activeTeams(r).map(t => {
      const st = rs.status[t], p = rs.problems[t];
      const claimed = rs.claimed.filter(c => c.teamId === t);
      return {
        teamId: t, name: r.teams[t].name, outcome: outcomeOf(st), attempts: st.attempts,
        solveOrder: order.indexOf(t) + 1,                       // 몇 번째로 풀었는지 (0: 못 풂)
        problem: pubProblem(p),
        answer: p ? lessons.formatAnswer(p) : '', answerHtml: p ? lessons.formatAnswerHtml(p) : '',
        submitted: st.answers.map(a => ({ text: a.text, correct: a.correct })),
        effect: st.effect ? EFFECTS[st.effect] : null,
        claimed: claimed.map(c => c.key), goldClaimed: claimed.filter(c => c.gold).length,
        auto: rs.autoAssigned.some(a => a.teamId === t && a.keys.length > 0),
        lost: rs.conflicts.filter(c => c.teamId === t).map(c => ({ key: c.key, winnerTeamId: c.winnerTeamId })),
        buffUsed: rs.buffs.used.includes(t), buffLost: rs.buffs.lost.includes(t), buffGained: rs.buffs.gained.includes(t),
      };
    }),
    claimed: rs.claimed, conflicts: rs.conflicts, autoAssigned: rs.autoAssigned, repickRounds: rs.repickRound, log: rs.log.slice(),
  };
}

function nextRound(r) {
  const full = r.grid && hexGrid.getEmptyKeys(r.grid).length === 0;
  if (r.round >= r.settings.totalRounds || full) return enterGameOver(r, full ? 'mapFull' : 'rounds');
  r.round++;
  startSolve(r);
}

function enterGameOver(r, reason) {
  noTimer(r);
  r.phase = 'gameover';
  r.final = buildFinal(r, reason);
  push(r);
}
function buildFinal(r, reason) {
  if (!r.grid) return { reason, ranking: [], emptyTiles: 0, totalTiles: 0, roundsPlayed: r.round };
  const sc = hexGrid.computeScores(r.grid, r.settings.teamCount);
  return {
    reason, roundsPlayed: r.round, totalRounds: r.settings.totalRounds, emptyTiles: sc.emptyTiles, totalTiles: sc.totalTiles,
    ranking: sc.ranking.map(s => {
      const S = r.teams[s.teamId].stats, played = S.correct + S.wrong + S.timeout;
      return { ...s, name: r.teams[s.teamId].name, stats: { ...S }, played, accuracy: played ? Math.round(S.correct / played * 100) : 0 };
    }),
  };
}

function resetToLobby(r) {
  noTimer(r);
  for (const t of TEAM_IDS) Object.assign(r.teams[t], { bagState: {}, bonusState: {}, nextDouble: false, stats: newStats() });
  Object.assign(r, { phase: 'lobby', round: 0, grid: null, rs: null, history: [], final: null, notice: '', solveSeq: 0 });
}

/* ---------- 설정 확인 ---------- */
// part: 바꾸려는 값만 들어 있는 객체 → { settings } 또는 { error }
function mergeSettings(cur, part, { allowStructure = true } = {}) {
  const s = { ...cur, lessonIds: cur.lessonIds.slice() };
  if (part.teamCount !== undefined) {
    const n = Number(part.teamCount);
    if (!intIn(n, CONFIG.MIN_TEAMS, CONFIG.MAX_TEAMS)) return { error: `모둠 수는 ${CONFIG.MIN_TEAMS}~${CONFIG.MAX_TEAMS} 사이로 골라 주세요.` };
    if (n !== s.teamCount && !allowStructure) return { error: '모둠 수는 대기실에서만 바꿀 수 있어요.' };
    s.teamCount = n;
  }
  if (part.totalRounds !== undefined) {
    const n = Number(part.totalRounds);
    if (!CONFIG.ALLOWED_ROUNDS.includes(n)) return { error: `라운드 수는 ${CONFIG.ALLOWED_ROUNDS.join(' / ')} 중에서 골라 주세요.` };
    if (n !== s.totalRounds && !allowStructure) return { error: '라운드 수는 대기실에서만 바꿀 수 있어요.' };
    s.totalRounds = n;
  }
  if (part.lessonIds !== undefined) {
    if (!Array.isArray(part.lessonIds) || part.lessonIds.length > 200) return { error: '차시 목록이 올바르지 않아요.' };
    s.lessonIds = lessons.validLessonIds(part.lessonIds.slice(0, 200).map(x => String(x).slice(0, 40)));
  }
  if (part.solveSec !== undefined) {
    const n = Math.round(Number(part.solveSec));
    if (!intIn(n, CONFIG.SOLVE_SEC_MIN, CONFIG.SOLVE_SEC_MAX)) return { error: `풀이 시간은 ${CONFIG.SOLVE_SEC_MIN}~${CONFIG.SOLVE_SEC_MAX}초 사이로 정해 주세요.` };
    s.solveSec = n;
  }
  return { settings: s };
}
function lessonSummary(ids) {
  const units = [];
  for (const id of ids) {
    const L = lessons.LESSON_BY_ID[id];
    if (!L) continue;
    let u = units.find(x => x.unitId === L.unitId);
    if (!u) units.push(u = { unitId: L.unitId, label: `${L.sem}학기 ${L.unitNo}단원 ${L.unitName}`, lessons: [], total: (lessons.UNIT_LESSONS[L.unitId] || []).length });
    u.lessons.push(L.no);
  }
  return { count: ids.length, units };
}

/* ---------- 화면으로 보내는 정보 ---------- */
function teamsView(r) {
  const rs = r.rs, ph = r.phase, on = new Set(connectedTeams(r));
  const showEffect = ph === 'claim' || ph === 'repick' || ph === 'reveal';
  return activeTeams(r).map(t => {
    const team = r.teams[t], st = rs && rs.status[t];
    const v = { id: t, name: team.name, connected: on.has(t), nextDouble: team.nextDouble, status: '' };
    if (st && ph !== 'lobby' && ph !== 'gameover') {
      v.status = st.solved ? 'correct' : st.failed ? 'wrong' : (ph === 'solve' ? (st.attempts > 0 ? 'retry' : 'working') : outcomeOf(st));
      v.attempts = st.attempts;
      v.solveOrder = ph === 'solve' ? 0 : (rs.solvers.indexOf(t) + 1);
      v.effect = showEffect && st.effect ? EFFECTS[st.effect] : null;
      v.isBonusProblem = !!(rs.problems[t] && rs.problems[t].isBonus);
    }
    if (rs && rs.step && rs.step.targets.includes(t)) {
      const c = rs.claim[t];
      v.claim = { picksNeeded: c.need, mode: c.mode, submitted: c.submitted };
    }
    return v;
  });
}

function baseView(r) {
  const rs = r.rs, ph = r.phase, s = r.settings;
  return {
    room: r.code, phase: ph, round: r.round, totalRounds: s.totalRounds, teamCount: s.teamCount,
    isBonusRound: !!(rs && rs.isBonus && ph !== 'lobby' && ph !== 'gameover'),
    settings: { teamCount: s.teamCount, totalRounds: s.totalRounds, lessonIds: s.lessonIds.slice(), solveSec: s.solveSec },
    lessonSummary: lessonSummary(s.lessonIds),
    deadline: r.deadline, phaseMs: r.phaseMs, serverNow: Date.now(),
    config: {
      minTeams: CONFIG.MIN_TEAMS, maxTeams: CONFIG.MAX_TEAMS, allowedRounds: CONFIG.ALLOWED_ROUNDS,
      maxAttempts: CONFIG.MAX_ATTEMPTS, retryCooldownMs: CONFIG.RETRY_COOLDOWN_MS, bonusEvery: CONFIG.BONUS_EVERY,
      jumpDist: hexGrid.JUMP_DIST, solveSecMin: CONFIG.SOLVE_SEC_MIN, solveSecMax: CONFIG.SOLVE_SEC_MAX, addSec: CONFIG.ADD_MS / 1000,
      nameMax: CONFIG.NAME_MAX,
    },
    effects: EFFECTS,
    teams: teamsView(r),
    grid: r.grid ? hexGrid.publicGrid(r.grid, { revealAll: ph === 'gameover' }) : null,
    scores: r.grid ? hexGrid.computeScores(r.grid, s.teamCount) : null,
    step: rs && rs.step ? { kind: rs.step.kind, no: rs.step.no } : null,
    // 점령·다시 고르기 중: 지금까지 확정된 이번 라운드 점령 결과 (고른 칸은 판정 전까지 비밀)
    roundLog: rs && (ph === 'claim' || ph === 'repick') ? { claimed: rs.claimed, conflicts: rs.conflicts, autoAssigned: rs.autoAssigned, log: rs.log.slice() } : null,
    result: ph === 'reveal' && rs ? rs.result : null,
    final: ph === 'gameover' ? r.final : null,
    notice: r.notice || '',
  };
}

function meView(r, t) {
  const rs = r.rs, ph = r.phase, team = r.teams[t];
  const me = { team: t, name: team.name, nextDouble: team.nextDouble };
  if (!rs || ph === 'lobby' || ph === 'gameover') return me;
  const st = rs.status[t], p = rs.problems[t];
  if (!st) return me;
  Object.assign(me, {
    problem: pubProblem(p),
    attempts: st.attempts, attemptsLeft: Math.max(0, CONFIG.MAX_ATTEMPTS - st.attempts),
    solved: st.solved, failed: st.failed,
    retryAt: !st.solved && !st.failed && st.lastWrongAt ? st.lastWrongAt + CONFIG.RETRY_COOLDOWN_MS : 0,
    myAnswers: st.answers.map(a => ({ text: a.text, correct: a.correct })),
    effect: st.effect ? EFFECTS[st.effect] : null,
  });
  if (rs.step && rs.step.targets.includes(t) && r.grid) {
    const c = rs.claim[t];
    const cl = hexGrid.getClaimableKeys(r.grid, t, { mode: c.mode });
    me.claim = {
      kind: rs.step.kind, picksNeeded: Math.min(c.need, hexGrid.getEmptyKeys(r.grid).length), mode: c.mode,
      submitted: c.submitted, picks: c.picks ? c.picks.slice() : [],
      claimable: cl.keys, isolated: cl.isolated,               // 첫 칸으로 고를 수 있는 칸 (2칸째는 고른 칸 옆도 허용)
      lost: (c.lost || []).map(x => ({ ...x, winnerName: r.teams[x.winnerTeamId] ? r.teams[x.winnerTeamId].name : '' })),
      bonusExtra: c.bonusExtra, carryDouble: c.carryDouble,
    };
  } else if (rs.claim[t] && (ph === 'claim' || ph === 'repick')) {
    me.claimDone = true;   // 이번 라운드 점령을 다 했어요 (다른 모둠 기다리는 중)
  }
  if (DEBUG_ANSWERS && p) me.debugAnswer = p.answer;   // 테스트 전용
  return me;
}

// 교사 화면 전용: 모둠별 문제·정답·제출 내역 (화면에서는 '해설 보기'를 눌러야 보여요)
function answerKey(r) {
  const rs = r.rs;
  if (!rs || r.phase === 'lobby' || r.phase === 'gameover') return null;
  return activeTeams(r).map(t => {
    const p = rs.problems[t], st = rs.status[t], c = rs.claim[t];
    return {
      teamId: t, name: r.teams[t].name, problem: pubProblem(p),
      answer: p ? lessons.formatAnswer(p) : '', answerHtml: p ? lessons.formatAnswerHtml(p) : '',
      submitted: st.answers.map(a => ({ text: a.text, correct: a.correct, at: a.at })),
      attempts: st.attempts, solved: st.solved, failed: st.failed, effect: st.effect ? EFFECTS[st.effect] : null,
      picks: c && c.picks ? c.picks.slice() : null,
    };
  });
}

function push(r) {
  if (!r || rooms.get(r.code) !== r) return;
  r.touched = Date.now();
  const v = baseView(r);
  if (chSize(TC(r.code))) nsp.to(TC(r.code)).emit('state', { ...v, role: 'teacher', answerKey: answerKey(r) });
  if (chSize(DV(r.code))) nsp.to(DV(r.code)).emit('state', { ...v, role: 'display' });
  for (const t of activeTeams(r)) if (chSize(ST(r.code, t))) nsp.to(ST(r.code, t)).emit('state', { ...v, role: 'team', me: meView(r, t) });
}
function stateFor(sk, r) {
  const v = baseView(r), role = sk.data.role;
  if (role === 'teacher') return { ...v, role, answerKey: answerKey(r) };
  if (role === 'team') return { ...v, role, me: meView(r, sk.data.team) };
  return { ...v, role: 'display' };
}

/* ---------- 백업 ---------- */
function exportBackup(r) {
  const playing = PLAY_PHASES.has(r.phase);
  return {
    app: 'hexmath', version: 1, savedAt: new Date().toISOString(), room: r.code,
    settings: { ...r.settings, lessonIds: r.settings.lessonIds.slice() },
    phase: r.phase === 'lobby' ? 'lobby' : r.phase === 'gameover' ? 'gameover' : 'playing',
    // 라운드 도중에 저장했으면 그 라운드는 끝나지 않은 것으로 봐요 (불러오면 그 라운드부터 다시)
    completedRound: r.phase === 'reveal' || r.phase === 'gameover' ? r.round : playing ? Math.max(0, r.round - 1) : 0,
    grid: r.grid ? hexGrid.serializeGrid(r.grid) : null,
    teams: Object.fromEntries(TEAM_IDS.map(t => [t, { name: r.teams[t].name, nextDouble: r.teams[t].nextDouble, stats: { ...r.teams[t].stats } }])),
    history: r.history.slice(),
    finalReason: r.final ? r.final.reason : null,
  };
}
function parseBackup(input) {
  let data = input;
  if (typeof data === 'string') {
    if (data.length > CONFIG.BACKUP_MAX_CHARS) return { error: '백업 파일이 너무 커요.' };
    try { data = JSON.parse(data); } catch (e) { return { error: '백업 파일을 읽을 수 없어요. (JSON 형식이 아니에요)' }; }
  } else {
    let size = 0;
    try { size = JSON.stringify(data).length; } catch (e) { return { error: '백업 파일을 읽을 수 없어요.' }; }
    if (size > CONFIG.BACKUP_MAX_CHARS) return { error: '백업 파일이 너무 커요.' };
  }
  if (!data || typeof data !== 'object' || data.app !== 'hexmath' || data.version !== 1) return { error: '수학 땅 따먹기 백업 파일이 아니에요.' };
  const base = { teamCount: CONFIG.DEFAULT_TEAMS, totalRounds: CONFIG.DEFAULT_ROUNDS, lessonIds: [], solveSec: Math.round(CONFIG.SOLVE_MS / 1000) };
  const ss = data.settings && typeof data.settings === 'object' ? data.settings : {};
  const m = mergeSettings(base, { teamCount: ss.teamCount, totalRounds: ss.totalRounds, lessonIds: Array.isArray(ss.lessonIds) ? ss.lessonIds : [], solveSec: ss.solveSec ?? base.solveSec });
  if (m.error) return { error: '백업의 설정이 올바르지 않아요: ' + m.error };
  const settings = m.settings;
  const phase = ['lobby', 'playing', 'gameover'].includes(data.phase) ? data.phase : null;
  if (!phase) return { error: '백업의 진행 상태가 올바르지 않아요.' };
  let grid = null;
  if (phase !== 'lobby') {
    grid = hexGrid.restoreGrid(data.grid);
    if (!grid) return { error: '백업의 맵 정보가 올바르지 않아요.' };
    if (grid.teamCount !== settings.teamCount) return { error: '백업의 모둠 수와 맵이 맞지 않아요.' };
    grid.totalRounds = settings.totalRounds;
  }
  const completedRound = Number(data.completedRound);
  if (!intIn(completedRound, 0, settings.totalRounds)) return { error: '백업의 라운드 정보가 올바르지 않아요.' };
  const teams = {};
  const src = data.teams && typeof data.teams === 'object' ? data.teams : {};
  for (const t of TEAM_IDS) {
    const x = src[t] && typeof src[t] === 'object' ? src[t] : {};
    const nm = cleanText(x.name, CONFIG.NAME_MAX);
    const st = newStats(), xs = x.stats && typeof x.stats === 'object' ? x.stats : {};
    for (const k of Object.keys(st)) { const v = Number(xs[k]); st[k] = intIn(v, 0, 100000) ? v : 0; }
    teams[t] = { name: nm && !hasBad(nm) ? nm : defaultName(t), nextDouble: phase === 'playing' && x.nextDouble === true, stats: st };
  }
  const OUT = new Set(['correct', 'wrong', 'timeout', 'absent']);
  const history = (Array.isArray(data.history) ? data.history : []).slice(-40).filter(h => h && typeof h === 'object').map(h => ({
    round: intIn(Number(h.round), 0, 100) ? Number(h.round) : 0, isBonus: h.isBonus === true,
    teams: (Array.isArray(h.teams) ? h.teams : []).slice(0, CONFIG.MAX_TEAMS).filter(x => x && typeof x === 'object').map(x => ({
      teamId: intIn(Number(x.teamId), 1, CONFIG.MAX_TEAMS) ? Number(x.teamId) : 0,
      outcome: OUT.has(x.outcome) ? x.outcome : 'absent',
      effect: EFFECTS[x.effect] ? x.effect : null,
      claimed: intIn(Number(x.claimed), 0, 10) ? Number(x.claimed) : 0,
    })),
  }));
  const finalReason = ['rounds', 'mapFull', 'teacher'].includes(data.finalReason) ? data.finalReason : 'teacher';
  return { settings, phase, grid, completedRound, teams, history, finalReason };
}
function applyBackup(r, b) {
  noTimer(r);
  const oldCount = r.settings.teamCount;
  r.settings = b.settings;
  for (const t of TEAM_IDS) Object.assign(r.teams[t], { name: b.teams[t].name, nextDouble: b.teams[t].nextDouble, stats: b.teams[t].stats, bagState: {}, bonusState: {} });
  r.rs = null; r.final = null; r.history = b.history; r.solveSeq = 0;
  if (b.phase === 'lobby') { r.phase = 'lobby'; r.grid = null; r.round = 0; }
  else {
    r.grid = b.grid; r.round = b.completedRound;
    if (b.phase === 'gameover') { r.phase = 'gameover'; r.final = buildFinal(r, b.finalReason); }
    else r.phase = 'reveal';   // 선생님이 [다음 라운드]를 누르면 이어서 해요
  }
  r.notice = '백업에서 불러왔어요.' + (r.phase === 'reveal' ? ` ${r.round}라운드까지 끝난 상태예요. [다음 라운드]를 누르면 이어서 해요.` : '');
  if (r.settings.teamCount < oldCount) kickTeamsAbove(r, r.settings.teamCount);
}

/* ---------- 소켓 ---------- */
nsp.on('connection', socket => {
  socket.data.lastInput = Date.now();
  socket.data.role = null;

  // 이벤트 등록 도우미: 활동 시각 기록 + 오류가 나도 서버가 꺼지지 않게 + 답장은 한 번만
  const on = (ev, fn) => socket.on(ev, (data, cb) => {
    socket.data.lastInput = Date.now();
    if (typeof data === 'function') { cb = data; data = {}; }
    let replied = false;
    const reply = v => { if (!replied && typeof cb === 'function') { replied = true; cb(v); } };
    try { fn(data && typeof data === 'object' ? data : {}, reply); }
    catch (e) { console.error(`[수학 땅 따먹기 오류] ${ev}`, e); reply({ ok: false, msg: '서버에서 문제가 생겼어요. 다시 해 주세요.' }); }
  });

  /* ===== 공통 ===== */
  on('sync', (_, cb) => {   // 지금 상태 다시 받기
    const r = rooms.get(socket.data.room);
    if (!r || !socket.data.role) return cb({ ok: false, msg: '방에 다시 들어와 주세요.' });
    cb({ ok: true });
    socket.emit('state', stateFor(socket, r));
  });

  /* ===== 모둠 기기 ===== */
  on('student:check', ({ room }, cb) => {
    const r = rooms.get(cleanRoom(room));
    if (!r) return cb({ ok: false, msg: '그런 방이 없어요. 방 코드를 다시 확인하세요.' });
    const on2 = new Set(connectedTeams(r));
    cb({ ok: true, room: r.code, phase: r.phase, teamCount: r.settings.teamCount,
      teams: activeTeams(r).map(t => ({ id: t, name: r.teams[t].name, connected: on2.has(t) })) });
  });

  on('student:join', ({ room, team }, cb) => {
    const code = cleanRoom(room);
    if (!rooms.has(code)) return cb({ ok: false, msg: '그런 방이 없어요. 방 코드를 다시 확인하세요.' });
    const lim = socket.data.room !== code ? limit.check('hexmath', code) : '';   // 사용 시간 갱신 전에 확인
    if (lim) return cb({ ok: false, full: true, msg: lim });
    const r = getRoom(code);
    const t = Number(team);
    if (!intIn(t, 1, r.settings.teamCount)) return cb({ ok: false, msg: `1~${r.settings.teamCount}모둠 중에서 골라 주세요.` });
    // 같은 모둠의 예전 기기(새로고침 전 화면 등)는 내보내고 이 기기로 바꿔요
    const ids = nsp.adapter.rooms.get(ST(code, t));
    if (ids) for (const id of [...ids]) {
      if (id === socket.id) continue;
      const old = nsp.sockets.get(id);
      if (!old) continue;
      old.emit('replaced', { msg: '다른 기기(또는 새 화면)에서 같은 모둠으로 들어왔어요.' });
      leaveAll(old); old.data.role = null; old.data.team = 0; old.data.room = null;
    }
    leaveAll(socket);
    socket.join(SR(code)); socket.join(ST(code, t));
    Object.assign(socket.data, { role: 'team', room: code, team: t });
    if (r.rs && r.rs.status[t] && r.phase === 'solve') r.rs.status[t].seen = true;
    cb({ ok: true, room: code, team: t, name: r.teams[t].name });
    push(r);
  });

  function teamRoom(cb) {
    const r = rooms.get(socket.data.room), t = socket.data.team;
    if (socket.data.role !== 'team' || !r || !intIn(t, 1, r.settings.teamCount)) { cb({ ok: false, rejoin: true, msg: '방에 다시 들어와 주세요.' }); return null; }
    r.touched = Date.now();
    return r;
  }

  on('student:setName', ({ name }, cb) => {
    const r = teamRoom(cb); if (!r) return;
    if (r.phase !== 'lobby') return cb({ ok: false, msg: '모둠 이름은 게임 시작 전에만 바꿀 수 있어요.' });
    const t = socket.data.team, v = cleanText(name, CONFIG.NAME_MAX);
    if (!v) { r.teams[t].name = defaultName(t); cb({ ok: true, name: r.teams[t].name }); return push(r); }
    if (hasBad(v)) return cb({ ok: false, msg: '고운 말로 다시 써 주세요.' });
    if (activeTeams(r).some(x => x !== t && r.teams[x].name === v)) return cb({ ok: false, msg: '다른 모둠과 같은 이름이에요.' });
    r.teams[t].name = v;
    cb({ ok: true, name: v });
    push(r);
  });

  on('student:submitAnswer', ({ answer }, cb) => {
    const r = teamRoom(cb); if (!r) return;
    const t = socket.data.team, rs = r.rs;
    if (r.phase !== 'solve' || !rs) return cb({ ok: false, msg: '지금은 답을 낼 수 없어요.' });
    const st = rs.status[t], p = rs.problems[t];
    if (!st || !p) return cb({ ok: false, msg: '이번 라운드 문제가 없어요.' });
    st.seen = true;
    if (st.solved) return cb({ ok: false, done: true, msg: '이미 정답을 맞혔어요!' });
    if (st.failed || st.attempts >= CONFIG.MAX_ATTEMPTS) return cb({ ok: false, done: true, msg: '이번 라운드 기회를 모두 썼어요.' });
    const now = Date.now();
    if (st.lastWrongAt && now - st.lastWrongAt < CONFIG.RETRY_COOLDOWN_MS) {
      const retryAfterMs = CONFIG.RETRY_COOLDOWN_MS - (now - st.lastWrongAt);
      return cb({ ok: false, cooldown: true, retryAfterMs, msg: `${Math.ceil(retryAfterMs / 1000)}초 뒤에 다시 낼 수 있어요.` });
    }
    const ans = String(answer ?? '').normalize('NFC').trim().slice(0, CONFIG.ANSWER_MAX);
    if (!ans) return cb({ ok: false, msg: '답을 입력하세요.' });
    // 약분 안 한 분수 → 기회를 깎지 않고 바로 안내
    if (lessons.isUnreducedFraction(p, ans)) return cb({ ok: false, unreduced: true, hint: '약분해서 기약분수로 써 보세요!', msg: '약분해서 기약분수로 써 보세요!', attemptsLeft: CONFIG.MAX_ATTEMPTS - st.attempts });
    // 답의 모양이 틀림 (숫자 칸에 글자, 기호 대신 다른 말 등) → 기회를 깎지 않고 안내
    const fh = formatHint(p, ans);
    if (fh) return cb({ ok: false, format: true, hint: fh, msg: fh, attemptsLeft: CONFIG.MAX_ATTEMPTS - st.attempts });

    const correct = lessons.checkAnswer(p, ans);
    st.answers.push({ text: cleanText(ans, CONFIG.ANSWER_MAX), correct, at: now });
    if (correct) {
      st.solved = true; st.solvedAt = now; st.solveSeq = ++r.solveSeq;
      if (p.isBonus) st.effect = drawEffect(r);
      const order = activeTeams(r).filter(x => rs.status[x].solved).length;
      cb({ ok: true, correct: true, order, effect: st.effect ? EFFECTS[st.effect] : null });
      push(r);
      return checkSolveDone(r);
    }
    st.attempts++;
    st.lastWrongAt = now;
    if (st.attempts >= CONFIG.MAX_ATTEMPTS) {
      st.failed = true;
      cb({ ok: true, correct: false, final: true, attemptsLeft: 0, msg: '아쉬워요! 이번 라운드 기회를 모두 썼어요.' });
      push(r);
      return checkSolveDone(r);
    }
    cb({ ok: true, correct: false, final: false, retryAfterMs: CONFIG.RETRY_COOLDOWN_MS, attemptsLeft: CONFIG.MAX_ATTEMPTS - st.attempts,
      msg: `틀렸어요. ${Math.round(CONFIG.RETRY_COOLDOWN_MS / 1000)}초 뒤에 한 번 더 도전할 수 있어요.` });
    push(r);
  });

  on('student:submitClaim', ({ picks }, cb) => {
    const r = teamRoom(cb); if (!r) return;
    const t = socket.data.team, rs = r.rs;
    if ((r.phase !== 'claim' && r.phase !== 'repick') || !rs || !rs.step) return cb({ ok: false, msg: '지금은 칸을 고를 수 없어요.' });
    if (!rs.step.targets.includes(t)) return cb({ ok: false, msg: '이번에는 우리 모둠이 칸을 고를 차례가 아니에요.' });
    const c = rs.claim[t];
    if (c.submitted) return cb({ ok: false, done: true, msg: '이미 칸을 골랐어요.' });
    const list = Array.isArray(picks) ? picks.slice(0, 6).map(k => (typeof k === 'string' ? k.slice(0, 12) : k)) : picks;
    const v = hexGrid.validateTeamPicks(r.grid, t, list, { picksNeeded: c.need, mode: c.mode });
    if (!v.ok) return cb({ ok: false, code: v.code, msg: v.error });
    c.picks = v.picks.slice(); c.submitted = true; c.isolated = v.isolated;
    cb({ ok: true, picks: c.picks, isolated: v.isolated });
    push(r);
    checkClaimDone(r);
  });

  /* ===== 발표(TV) 화면: 정답 없이 보기만 ===== */
  on('display:join', ({ room }, cb) => {
    const code = cleanRoom(room);
    if (!rooms.has(code)) return cb({ ok: false, msg: '그런 방이 없어요. 교사 화면에서 먼저 방을 여세요.' });
    const lim = socket.data.room !== code ? limit.check('hexmath', code) : '';
    if (lim) return cb({ ok: false, full: true, msg: lim });
    const r = getRoom(code);
    leaveAll(socket);
    socket.join(DV(code));
    Object.assign(socket.data, { role: 'display', room: code, team: 0, token: null });
    cb({ ok: true, room: code });
    socket.emit('state', stateFor(socket, r));
  });

  /* ===== 교사 ===== */
  function joinAsTeacher(r, token) {
    leaveAll(socket);
    socket.join(TC(r.code));
    Object.assign(socket.data, { role: 'teacher', room: r.code, team: 0, token });
  }
  function issueToken(r) {
    const tk = newToken();
    r.teacherTokens.push(tk);
    while (r.teacherTokens.length > CONFIG.MAX_TEACHER_TOKENS) r.teacherTokens.shift();
    return tk;
  }
  function teacherRoom(cb) {
    const r = rooms.get(socket.data.room);
    if (socket.data.role !== 'teacher' || !r || !socket.data.token || !r.teacherTokens.includes(socket.data.token)) {
      cb({ ok: false, auth: true, msg: '교사 인증이 필요해요. 다시 들어와 주세요.' });
      return null;
    }
    r.touched = Date.now();
    return r;
  }

  // 방 만들기 (같은 코드의 방이 있으면 비밀번호 확인 후 다시 들어가기)
  on('teacher:create', ({ password, room }, cb) => {
    if (!passwordOk(password)) return cb({ ok: false, msg: '교사 비밀번호가 틀렸어요.' });
    let code = cleanRoom(room);
    if (!code) {   // 코드를 안 쓰면 4자리 숫자로 만들어요
      for (let i = 0; i < 50 && (!code || rooms.has(code)); i++) code = String(1000 + Math.floor(Math.random() * 9000));
      if (rooms.has(code)) return cb({ ok: false, msg: '방 코드를 만들지 못했어요. 직접 입력해 주세요.' });
    }
    const existed = rooms.has(code);
    const lim = socket.data.room !== code ? limit.check('hexmath', existed ? code : null) : '';
    if (lim) return cb({ ok: false, full: true, msg: lim });
    if (!existed) {
      if (rooms.size >= CONFIG.MAX_ROOMS) return cb({ ok: false, msg: '열린 방이 너무 많아요. 잠시 후 다시 해 주세요.' });
      rooms.set(code, newRoom(code));
    }
    const r = getRoom(code);
    const token = issueToken(r);
    joinAsTeacher(r, token);
    cb({ ok: true, room: code, token, existed, passwordRequired: !!TEACHER_PASSWORD() });
    push(r);
  });

  // 새로고침 뒤 다시 들어오기 (방 코드 + 교사 토큰)
  on('teacher:resume', ({ room, token }, cb) => {
    const code = cleanRoom(room), tk = String(token || '').slice(0, 64);
    const r0 = rooms.get(code);
    if (!r0) return cb({ ok: false, gone: true, msg: '방이 닫혔거나 서버가 다시 켜져서 방이 없어요. 방을 다시 만들어 주세요.' });
    if (!tk || !r0.teacherTokens.includes(tk)) return cb({ ok: false, auth: true, msg: '다시 로그인해 주세요.' });
    const lim = socket.data.room !== code ? limit.check('hexmath', code) : '';
    if (lim) return cb({ ok: false, full: true, msg: lim });
    const r = getRoom(code);
    joinAsTeacher(r, tk);
    cb({ ok: true, room: code, token: tk });
    push(r);
  });

  on('teacher:logout', (_, cb) => {
    const r = rooms.get(socket.data.room);
    if (r && socket.data.role === 'teacher' && socket.data.token) r.teacherTokens = r.teacherTokens.filter(x => x !== socket.data.token);
    leaveAll(socket);
    Object.assign(socket.data, { role: null, room: null, team: 0, token: null });
    cb({ ok: true });
  });

  on('teacher:updateSettings', (data, cb) => {
    const r = teacherRoom(cb); if (!r) return;
    const lobby = r.phase === 'lobby' || r.phase === 'gameover';
    if (!lobby && r.phase !== 'reveal') return cb({ ok: false, msg: '문제 풀이·점령 중에는 설정을 바꿀 수 없어요.' });
    const part = {};
    for (const k of ['teamCount', 'totalRounds', 'lessonIds', 'solveSec']) if (data[k] !== undefined) part[k] = data[k];
    const m = mergeSettings(r.settings, part, { allowStructure: r.phase === 'lobby' });
    if (m.error) return cb({ ok: false, msg: m.error });
    if (r.phase === 'reveal' && !m.settings.lessonIds.length) return cb({ ok: false, msg: '차시를 1개 이상 골라 주세요.' });
    const oldCount = r.settings.teamCount;
    r.settings = m.settings;
    if (r.settings.teamCount < oldCount) kickTeamsAbove(r, r.settings.teamCount);
    cb({ ok: true, settings: { ...r.settings }, warn: r.settings.lessonIds.length ? '' : '출제할 차시를 1개 이상 골라 주세요.' });
    push(r);
  });

  on('teacher:renameTeam', ({ team, name }, cb) => {
    const r = teacherRoom(cb); if (!r) return;
    const t = Number(team);
    if (!intIn(t, 1, r.settings.teamCount)) return cb({ ok: false, msg: '모둠 번호가 올바르지 않아요.' });
    const v = cleanText(name, CONFIG.NAME_MAX);
    r.teams[t].name = v || defaultName(t);
    cb({ ok: true, name: r.teams[t].name });
    push(r);
  });

  on('teacher:start', (data, cb) => {
    const r = teacherRoom(cb); if (!r) return;
    if (r.phase !== 'lobby' && r.phase !== 'gameover') return cb({ ok: false, msg: '이미 게임이 진행 중이에요.' });
    // 시작하면서 설정을 같이 보낼 수도 있어요
    const part = {};
    for (const k of ['teamCount', 'totalRounds', 'lessonIds', 'solveSec']) if (data[k] !== undefined) part[k] = data[k];
    const m = mergeSettings(r.settings, part);
    if (m.error) return cb({ ok: false, msg: m.error });
    if (!m.settings.lessonIds.length) return cb({ ok: false, msg: '출제할 차시를 1개 이상 골라 주세요.' });
    const oldCount = r.settings.teamCount;
    r.settings = m.settings;
    if (r.settings.teamCount < oldCount) kickTeamsAbove(r, r.settings.teamCount);
    const online = connectedTeams(r).length;
    startGame(r);
    cb({ ok: true, warn: online < CONFIG.MIN_TEAMS ? `지금 들어온 모둠이 ${online}개예요. 나머지 모둠도 들어오면 바로 문제를 받아요.` : '' });
  });

  on('teacher:addTime', (_, cb) => {
    const r = teacherRoom(cb); if (!r) return;
    if (!['solve', 'claim', 'repick'].includes(r.phase) || !r.timer || !r.deadline || !r.timerFn) return cb({ ok: false, msg: '지금은 시간을 늘릴 수 없어요.' });
    const total = r.phaseMs + CONFIG.ADD_MS;
    setTimer(r, r.timerEnd - Date.now() + CONFIG.ADD_MS, r.timerFn, true);
    r.phaseMs = Math.max(r.phaseMs, Math.min(total, CONFIG.MAX_TIMER_MS));
    cb({ ok: true });
    push(r);
  });

  on('teacher:closePhase', (_, cb) => {   // 지금 단계 바로 마감
    const r = teacherRoom(cb); if (!r) return;
    if (r.phase === 'solve') { cb({ ok: true }); return enterClaimPhase(r); }
    if (r.phase === 'claim' || r.phase === 'repick') { cb({ ok: true }); return finishClaimStep(r); }
    cb({ ok: false, msg: '지금은 마감할 단계가 없어요.' });
  });

  on('teacher:nextRound', (_, cb) => {
    const r = teacherRoom(cb); if (!r) return;
    if (r.phase !== 'reveal') return cb({ ok: false, msg: '결과 화면에서만 다음 라운드로 갈 수 있어요.' });
    if (!r.grid) return cb({ ok: false, msg: '맵이 없어요. 게임을 다시 시작해 주세요.' });
    if (!r.settings.lessonIds.length) return cb({ ok: false, msg: '출제할 차시를 1개 이상 골라 주세요.' });
    r.notice = '';
    nextRound(r);
    cb({ ok: true, phase: r.phase, round: r.round });
  });

  on('teacher:endGame', (_, cb) => {   // 지금까지 점수로 최종 결과
    const r = teacherRoom(cb); if (!r) return;
    if (!r.grid || r.phase === 'lobby' || r.phase === 'gameover') return cb({ ok: false, msg: '진행 중인 게임이 없어요.' });
    enterGameOver(r, 'teacher');
    cb({ ok: true });
  });

  on('teacher:resetGame', (_, cb) => {   // 대기실로 (접속한 모둠 기기는 그대로)
    const r = teacherRoom(cb); if (!r) return;
    resetToLobby(r);
    cb({ ok: true });
    push(r);
  });

  on('teacher:exportBackup', (_, cb) => {
    const r = teacherRoom(cb); if (!r) return;
    cb({ ok: true, backup: exportBackup(r), filename: `hexmath-${r.code}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json` });
  });

  on('teacher:importBackup', ({ data }, cb) => {
    const r = teacherRoom(cb); if (!r) return;
    const b = parseBackup(data);
    if (b.error) return cb({ ok: false, msg: b.error });
    applyBackup(r, b);
    cb({ ok: true, phase: r.phase, round: r.round });
    push(r);
  });

  on('teacher:closeRoom', (_, cb) => {   // 수업 끝: 방 닫기 (다른 반이 쓸 자리를 비워요)
    const r = teacherRoom(cb); if (!r) return;
    cb({ ok: true });
    closeRoom(r, '선생님이 방을 닫았어요.');
  });

  on('disconnect', () => {
    const r = rooms.get(socket.data.room);
    if (r) push(r);
  });
});

function closeRoom(r, msg) {
  noTimer(r);
  for (const ch of [SR(r.code), TC(r.code), DV(r.code)]) {
    const ids = nsp.adapter.rooms.get(ch);
    if (!ids) continue;
    for (const id of [...ids]) {
      const sk = nsp.sockets.get(id);
      if (!sk) continue;
      sk.emit('roomClosed', { msg });
      leaveAll(sk); Object.assign(sk.data, { role: null, room: null, team: 0, token: null });
    }
  }
  rooms.delete(r.code);
}

/* 오래 안 쓴 방 정리 (3시간) */
const cleaner = setInterval(() => safe(() => {
  const cut = Date.now() - CONFIG.ROOM_IDLE_MS;
  for (const r of [...rooms.values()]) if (r.touched < cut) closeRoom(r, '오래 사용하지 않아 방이 자동으로 닫혔어요.');
}), 10 * 60 * 1000);
if (cleaner.unref) cleaner.unref();

/* 15분 동안 아무것도 안 한 기기는 접속 종료 (게임이 진행 중인 방은 제외) */
const idleLoop = setInterval(() => safe(() => {
  const now = Date.now();
  for (const sk of nsp.sockets.values()) {
    const r = sk.data.room ? rooms.get(sk.data.room) : null;
    if (r && PLAY_PHASES.has(r.phase)) { sk.data.lastInput = now; continue; }
    if (now - (sk.data.lastInput || now) < CONFIG.IDLE_DISCONNECT_MS) continue;
    sk.emit('idleOff', { msg: '15분 동안 움직임이 없어서 접속을 끊었어요. 새로고침하면 다시 들어갈 수 있어요.' });
    sk.disconnect(true);
  }
}), Math.max(1000, Math.min(60000, Math.floor(CONFIG.IDLE_DISCONNECT_MS / 3))));
if (idleLoop.unref) idleLoop.unref();

if (testConfig) return { rooms, CONFIG, EFFECTS, DEBUG_ANSWERS };
};
