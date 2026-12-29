// =============================================================
//  살아남아라 상식퀴즈! 서버 (3D 구름 위 하늘 경기장 · 64칸 서바이벌)
//  Node.js + Express + Socket.io (/quiz-survival)
//
//  · 자유 이동 + 1칸 1명 점유 + 3초 밀어내기(ON/OFF)
//  · 매 라운드 8×8(64칸) 빨/노/초/파(또는 O/X) 랜덤 배치 & 정답 칸 점진 감소
//  · 오답 발판 와르르 낙하 · 서바이벌 / 목숨 3개 점수 모드 선택
//  · 15분 무입력 종료(게임 중 제외), 동시 최대 6반, 통합 관리자 등록
// =============================================================
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const limit = require('../classLimit');
const adminHub = require('../adminHub');
const { DEFAULT_QUESTIONS, validateCustomQuestion, sanitizeText } = require('./questions');

module.exports = function mount(app, io, testConfig) {
  const TEACHER_PASSWORD = (process.env.TEACHER_PASSWORD || '').trim();

  const CONFIG = {
    MAX_CLASSES: 60,
    CLASS_IDLE_MS: 60 * 60 * 1000,    // 1시간 미사용 반 자동 정리
    IDLE_MS: 15 * 60 * 1000,          // 15분 무입력 접속 종료 (게임 진행 중 제외)
    MAX_STUDENTS: 45,
    NAME_MAX: 8,
    MAX_CUSTOM_QUESTIONS: 60,
    GRID: 8,                          // 8×8 = 64칸
    TICK_MS: 50,                      // 20Hz 물리 틱
    MOVE_SPEED: 3.15,                 // 칸/초
    PUSH_COOLDOWN_MS: 3000,           // 3초 밀어내기 재사용 대기
    PUSH_RANGE: 1.48,                 // 밀어내기 유효 거리(칸)
    PUSH_KNOCK_DIST: 1.25,            // 넉백 거리(칸)
    PUSH_KNOCK_MS: 280,               // 넉백 이동 시간
    PUSH_STUN_MS: 360,                // 피격 경직 시간
    LOCK_MS: 900,                     // 카운트다운 0 후 낙하 직전 긴장 시간
    REVEAL_MS: 4400,                  // 오답 낙하 및 정답 발표 시간
    FAIL_LIMIT: 5,
    FAIL_WINDOW_MS: 60 * 1000,
  };
  if (testConfig) Object.assign(CONFIG, testConfig);
  const LOOP_MS = (testConfig && testConfig.LOOP_MS) || 30 * 1000;

  const CLASS_RE = /^[0-9A-Za-z가-힣]{2,12}$/;
  const COLORS = ['cobalt', 'mustard', 'coral', 'mint', 'lavender', 'orange', 'sky', 'peach'];
  const HATS = ['antenna', 'crown', 'flag', 'sprout', 'bolt', 'star'];
  const TILE_COLORS_MC = ['red', 'yellow', 'green', 'blue'];

  // 정적 파일 & 라우트
  app.use(express.static(path.join(__dirname, 'public')));
  app.get('/teacher', (req, res) => res.sendFile(path.join(__dirname, 'public', 'teacher.html')));
  app.get('/health', (req, res) => res.send('ok'));
  app.get('/qr', async (req, res) => {
    try {
      const name = cleanClassName(req.query.c).slice(0, 12);
      const url = `${req.protocol}://${req.get('host')}${req.baseUrl}/` + (name ? `?c=${encodeURIComponent(name)}` : '');
      const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      res.set('Content-Type', 'image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(svg);
    } catch (e) {
      res.status(500).end();
    }
  });

  // ===== 유틸 =====
  function cleanClassName(s) { return String(s || '').normalize('NFC').replace(/\s/g, ''); }
  function classKeyOf(name) { return cleanClassName(name).toLowerCase(); }
  function cleanStudentName(s) { return sanitizeText(s, CONFIG.NAME_MAX); }
  function studentKeyOf(name) { return cleanStudentName(name).replace(/\s+/g, '').toLowerCase(); }
  function newToken() { return crypto.randomBytes(16).toString('hex'); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function clampInt(v, lo, hi, fb) {
    const n = parseInt(v, 10);
    return Number.isInteger(n) ? clamp(n, lo, hi) : fb;
  }
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function tileOf(x, z) {
    const c = clamp(Math.floor(x), 0, CONFIG.GRID - 1);
    const r = clamp(Math.floor(z), 0, CONFIG.GRID - 1);
    return r * CONFIG.GRID + c;
  }
  function tileCenter(idx) {
    return { x: (idx % CONFIG.GRID) + 0.5, z: Math.floor(idx / CONFIG.GRID) + 0.5 };
  }
  function safeCb(cb) { return typeof cb === 'function' ? cb : () => {}; }
  function safe(fn) { try { fn(); } catch (e) { console.error('[살아남아라 상식퀴즈 오류]', e); } }

  // ===== 교사 비밀번호 오답 제한 =====
  const pwFails = new Map();
  function clientIp(socket) {
    const xf = socket.handshake.headers && socket.handshake.headers['x-forwarded-for'];
    if (typeof xf === 'string' && xf.trim()) return xf.split(',').pop().trim();
    return socket.handshake.address || socket.id;
  }
  function isRateLimited(ip) {
    const rec = pwFails.get(ip);
    if (!rec) return false;
    if (Date.now() > rec.resetAt) { pwFails.delete(ip); return false; }
    return rec.count >= CONFIG.FAIL_LIMIT;
  }
  function recordPwFail(ip) {
    const now = Date.now();
    if (pwFails.size > 500) {
      for (const [k, v] of pwFails) if (now > v.resetAt) pwFails.delete(k);
    }
    const rec = pwFails.get(ip);
    if (!rec || now > rec.resetAt) pwFails.set(ip, { count: 1, resetAt: now + CONFIG.FAIL_WINDOW_MS });
    else if (++rec.count >= CONFIG.FAIL_LIMIT) rec.resetAt = now + CONFIG.FAIL_WINDOW_MS;
  }

  // ===== 반(학급) 저장소 =====
  const classes = new Map();
  const CH = k => 'k:' + k.key;
  const TCH = k => 'k:' + k.key + ':t';

  const PHASE_LABEL = {
    lobby: '대기 중',
    running: '문제 진행',
    lock: '정답 확인 중',
    reveal: '발판 낙하',
    finished: '종료',
  };

  limit.register('quiz-survival', () => [...classes.values()].map(k => ({
    id: k.key,
    online: io.adapter.rooms.get(CH(k))?.size || 0,
    last: k.lastActive,
  })));

  adminHub.register('quiz-survival', {
    list: () => [...classes.values()].map(k => ({
      id: k.key,
      name: k.name,
      phase: PHASE_LABEL[k.game.status] || k.game.status,
      isLive: ['running', 'lock', 'reveal'].includes(k.game.status),
      detail: k.game.status === 'lobby'
        ? `학생 ${k.players.size}명`
        : `${k.game.round}/${k.settings.totalRounds}R · 생존 ${countAlive(k)}명`,
      online: io.adapter.rooms.get(CH(k))?.size || 0,
      teachers: io.adapter.rooms.get(TCH(k))?.size || 0,
      students: Math.max(0, (io.adapter.rooms.get(CH(k))?.size || 0) - (io.adapter.rooms.get(TCH(k))?.size || 0)),
      lastActive: k.lastActive,
      createdAt: k.createdAt,
    })),
    close: (id) => {
      const k = classes.get(id);
      if (!k) return { ok: false, msg: '이미 닫힌 반이에요.' };
      closeClass(k, '관리자가 반을 닫았어요.');
      return { ok: true, msg: `'${k.name}' 반을 닫았어요.` };
    },
  });

  function createClass(name) {
    const key = classKeyOf(name);
    const now = Date.now();
    const k = {
      key,
      name: cleanClassName(name),
      createdAt: now,
      lastActive: now,
      teacherTokens: new Set(),
      settings: {
        mode: 'survival',        // 'survival' | 'lives'
        questionFilter: 'all',   // 'all' | 'ox' | 'mc' | 'custom'
        totalRounds: 10,         // 5 ~ 20
        timeLimitSec: 12,        // 8 ~ 20
        pushEnabled: true,       // 3초 밀어내기 ON/OFF
      },
      customQuestions: [],
      players: new Map(),        // playerId -> player
      game: {
        status: 'lobby',         // lobby | running | lock | reveal | finished
        round: 0,
        deck: [],
        question: null,
        board: makeLobbyBoard(),
        correctColor: null,
        correctTileCount: 0,
        phaseEndsAt: 0,
        paused: false,
        pauseRemainMs: 0,
        lastSurvivors: [],
        winners: [],
        rankings: [],
      },
      timers: {
        phase: null,
        tick: null,
      },
    };
    startPhysicsLoop(k);
    classes.set(key, k);
    return k;
  }

  function makeLobbyBoard() {
    // 로비에서는 4색이 보기 좋게 번갈아 깔려 있음
    const arr = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        arr.push(TILE_COLORS_MC[(r + c) % 4]);
      }
    }
    return arr;
  }

  function clearPhaseTimer(k) {
    if (k.timers.phase) { clearTimeout(k.timers.phase); k.timers.phase = null; }
  }

  function closeClass(k, reason) {
    clearPhaseTimer(k);
    if (k.timers.tick) { clearInterval(k.timers.tick); k.timers.tick = null; }
    io.to(CH(k)).emit('class:closed', { msg: reason || '반이 닫혔어요.' });
    const room = io.adapter.rooms.get(CH(k));
    if (room) {
      for (const sid of [...room]) {
        const sk = io.sockets.get(sid);
        if (sk) sk.disconnect(true);
      }
    }
    classes.delete(k.key);
  }

  function countAlive(k) {
    let n = 0;
    for (const p of k.players.values()) if (p.alive) n++;
    return n;
  }

  // ===== 빈 칸 찾기 (1칸 1명 보장) =====
  function getOccupiedTiles(k, excludeId) {
    const used = new Set();
    for (const p of k.players.values()) {
      if (!p.alive || p.id === excludeId) continue;
      used.add(tileOf(p.x, p.z));
    }
    return used;
  }

  function findFreeTile(k, nearX, nearZ, excludeId) {
    const used = getOccupiedTiles(k, excludeId);
    const candidates = [];
    for (let i = 0; i < 64; i++) {
      if (!used.has(i)) {
        const c = tileCenter(i);
        const dist = nearX != null ? Math.hypot(c.x - nearX, c.z - nearZ) : Math.random();
        candidates.push({ i, dist });
      }
    }
    if (!candidates.length) return Math.floor(Math.random() * 64);
    candidates.sort((a, b) => a.dist - b.dist);
    return candidates[0].i;
  }

  // ===== 단계별 정답 칸 감소 + 64칸 랜덤 배치 =====
  function generateBoard(question, round, aliveCount) {
    const safeAlive = Math.max(1, aliveCount);
    const isOx = question.type === 'ox';
    const correctColor = isOx
      ? (question.answer === 0 ? 'blue' : 'red')
      : TILE_COLORS_MC[question.answer];

    // 라운드별 정답 칸 비율 (1~2R 여유 → 3R부터 점진 감소)
    const ratios = [1.0, 1.0, 1.0, 0.85, 0.72, 0.62, 0.54, 0.48];
    let correctCount;
    if (isOx) {
      if (round <= 2) {
        correctCount = clamp(Math.max(32, Math.ceil(safeAlive * 1.15)), 32, 44);
      } else {
        const ratio = ratios[Math.min(round, ratios.length - 1)];
        const minC = safeAlive <= 2 ? 1 : Math.max(2, Math.floor(safeAlive * 0.45));
        correctCount = clamp(Math.ceil(safeAlive * ratio), minC, 30);
      }
    } else {
      if (round <= 2) {
        correctCount = clamp(Math.max(16, Math.ceil(safeAlive * 1.15)), 16, 36);
      } else {
        const ratio = ratios[Math.min(round, ratios.length - 1)];
        const minC = safeAlive <= 2 ? 1 : Math.max(2, Math.floor(safeAlive * 0.45));
        correctCount = clamp(Math.ceil(safeAlive * ratio), minC, 22);
      }
    }
    correctCount = clamp(correctCount, 1, 56);

    const board = [];
    for (let i = 0; i < correctCount; i++) board.push(correctColor);

    const wrongColors = isOx
      ? [correctColor === 'blue' ? 'red' : 'blue']
      : TILE_COLORS_MC.filter(c => c !== correctColor);

    const remain = 64 - correctCount;
    for (let i = 0; i < remain; i++) {
      board.push(wrongColors[i % wrongColors.length]);
    }
    return { board: shuffle(board), correctColor, correctCount };
  }

  // ===== 20Hz 물리 & 1칸 1명 & 밀어내기 루프 =====
  function startPhysicsLoop(k) {
    if (k.timers.tick) clearInterval(k.timers.tick);
    let lastTime = Date.now();

    k.timers.tick = setInterval(() => safe(() => {
      const now = Date.now();
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      const roomSize = io.adapter.rooms.get(CH(k))?.size || 0;
      if (roomSize === 0 || k.players.size === 0) return;

      const canMove = (k.game.status === 'lobby' || (k.game.status === 'running' && !k.game.paused));
      if (!canMove) return;

      // 현재 점유 맵 (tileIdx -> playerId)
      const occ = new Map();
      for (const p of k.players.values()) {
        if (!p.alive) continue;
        occ.set(tileOf(p.x, p.z), p.id);
      }

      const margin = 0.22;
      const minC = margin;
      const maxC = CONFIG.GRID - margin;

      for (const p of k.players.values()) {
        if (!p.alive) continue;

        // 표정 원복
        if (p.exprUntil && now > p.exprUntil) {
          p.expr = 'normal';
          p.exprUntil = 0;
        }

        let vx = 0;
        let vz = 0;
        let isKnocked = false;

        if (p.knockUntil > now) {
          vx = p.knockVx;
          vz = p.knockVz;
          isKnocked = true;
        } else if (p.stunUntil <= now) {
          const mag = Math.hypot(p.inX, p.inZ);
          if (mag > 0.08) {
            const norm = mag > 1 ? 1 / mag : 1;
            vx = p.inX * norm * CONFIG.MOVE_SPEED;
            vz = p.inZ * norm * CONFIG.MOVE_SPEED;
            p.facing = Math.atan2(vx, vz);
          }
        }

        if (vx === 0 && vz === 0) continue;

        const curTile = tileOf(p.x, p.z);
        const tryMove = (tx, tz) => {
          const cx = clamp(tx, minC, maxC);
          const cz = clamp(tz, minC, maxC);
          const nextTile = tileOf(cx, cz);
          if (nextTile !== curTile) {
            const owner = occ.get(nextTile);
            if (owner && owner !== p.id) return null; // 1칸 1명! 이미 점유된 칸 진입 차단
          }
          return { x: cx, z: cz, tile: nextTile };
        };

        const nx = p.x + vx * dt;
        const nz = p.z + vz * dt;
        let moved = tryMove(nx, nz);

        // 대각선 이동이 점유 칸에 막혔으면 X축 / Z축 미끄러지기 시도
        if (!moved) {
          const mX = tryMove(nx, p.z);
          const mZ = tryMove(p.x, nz);
          if (mX && (!mZ || Math.abs(vx) >= Math.abs(vz))) moved = mX;
          else if (mZ) moved = mZ;
        }

        if (moved) {
          if (moved.tile !== curTile) {
            if (occ.get(curTile) === p.id) occ.delete(curTile);
            occ.set(moved.tile, p.id);
          }
          p.x = moved.x;
          p.z = moved.z;
          p.moving = !isKnocked;
        } else {
          // 넉백 중 벽/타인 칸에 부딪히면 넉백 종료
          if (isKnocked) p.knockUntil = 0;
          p.moving = false;
        }
      }

      // 안전망: 혹시 같은 칸에 2명 이상이 들어갔다면 즉시 인접 빈 칸으로 분리
      const seen = new Set();
      for (const p of k.players.values()) {
        if (!p.alive) continue;
        const t = tileOf(p.x, p.z);
        if (seen.has(t)) {
          const free = findFreeTile(k, p.x, p.z, p.id);
          const c = tileCenter(free);
          p.x = c.x;
          p.z = c.z;
          seen.add(free);
        } else {
          seen.add(t);
        }
      }

      broadcastPositions(k);
    }), CONFIG.TICK_MS);
    if (k.timers.tick.unref) k.timers.tick.unref();
  }

  function serializePlayers(k) {
    const out = [];
    for (const p of k.players.values()) {
      out.push({
        id: p.id,
        name: p.name,
        color: p.color,
        hat: p.hat,
        x: Math.round(p.x * 100) / 100,
        z: Math.round(p.z * 100) / 100,
        facing: Math.round(p.facing * 100) / 100,
        alive: p.alive,
        lives: p.lives,
        score: p.score,
        streak: p.streak,
        expr: p.expr,
        moving: p.moving,
        online: !!p.socketId,
        tile: tileOf(p.x, p.z),
      });
    }
    return out;
  }

  function broadcastPositions(k) {
    const list = [];
    for (const p of k.players.values()) {
      list.push([
        p.id,
        Math.round(p.x * 100) / 100,
        Math.round(p.z * 100) / 100,
        Math.round(p.facing * 100) / 100,
        p.alive ? 1 : 0,
        p.expr,
        p.moving ? 1 : 0,
      ]);
    }
    io.to(CH(k)).emit('game:pos', list);
  }

  function buildPublicState(k) {
    const q = k.game.question;
    const hideAnswer = (k.game.status === 'running' || k.game.status === 'lock');
    return {
      className: k.name,
      settings: k.settings,
      status: k.game.status,
      round: k.game.round,
      totalRounds: k.settings.totalRounds,
      board: k.game.board,
      correctColor: hideAnswer ? null : k.game.correctColor,
      correctTileCount: k.game.correctTileCount,
      phaseEndsAt: k.game.phaseEndsAt,
      serverNow: Date.now(),
      paused: k.game.paused,
      pauseRemainMs: k.game.pauseRemainMs,
      question: q ? {
        id: q.id,
        type: q.type,
        category: q.category,
        text: q.text,
        choices: q.choices || null,
        answer: hideAnswer ? null : q.answer,
        explain: hideAnswer ? null : (q.explain || ''),
      } : null,
      players: serializePlayers(k),
      aliveCount: countAlive(k),
      totalPlayers: k.players.size,
      winners: k.game.winners,
      rankings: k.game.rankings,
    };
  }

  function broadcastState(k) {
    io.to(CH(k)).emit('game:state', buildPublicState(k));
  }

  // ===== 게임 흐름 =====
  function buildDeck(k) {
    const f = k.settings.questionFilter;
    let pool = [];
    if (f === 'custom') {
      pool = k.customQuestions.slice();
      if (!pool.length) pool = DEFAULT_QUESTIONS.slice();
    } else {
      const combined = [...k.customQuestions, ...DEFAULT_QUESTIONS];
      if (f === 'ox') pool = combined.filter(q => q.type === 'ox');
      else if (f === 'mc') pool = combined.filter(q => q.type === 'mc');
      else pool = combined;
    }
    // 직접 추가한 문제는 앞쪽에서 우선 등장하도록 섞고, 기본 문제와 합침
    const customPart = shuffle(pool.filter(q => q.custom));
    const defaultPart = shuffle(pool.filter(q => !q.custom));
    return [...customPart, ...defaultPart];
  }

  function startGame(k) {
    if (k.players.size < 1) return { ok: false, msg: '학생이 최소 1명 이상 입장해야 시작할 수 있어요.' };
    clearPhaseTimer(k);
    k.lastActive = Date.now();
    k.game.round = 0;
    k.game.paused = false;
    k.game.pauseRemainMs = 0;
    k.game.winners = [];
    k.game.rankings = [];
    k.game.lastSurvivors = [];
    k.game.deck = buildDeck(k);

    // 모든 학생 초기화 및 빈 칸에 고르게 배치
    const freeIndices = shuffle([...Array(64).keys()]);
    let idx = 0;
    for (const p of k.players.values()) {
      p.alive = true;
      p.lives = k.settings.mode === 'lives' ? 3 : 1;
      p.score = 0;
      p.streak = 0;
      p.survivedRounds = 0;
      p.eliminatedRound = 0;
      p.inX = 0;
      p.inZ = 0;
      p.knockUntil = 0;
      p.stunUntil = 0;
      p.lastPushAt = 0;
      p.expr = 'normal';
      p.exprUntil = 0;
      const c = tileCenter(freeIndices[idx++ % 64]);
      p.x = c.x;
      p.z = c.z;
      p.facing = Math.PI; // 무대 쪽 바라보기
    }

    startNextRound(k);
    return { ok: true };
  }

  function startNextRound(k) {
    clearPhaseTimer(k);
    k.lastActive = Date.now();
    k.game.round += 1;

    if (k.game.deck.length === 0) {
      k.game.deck = buildDeck(k);
    }
    const q = k.game.deck.shift();
    const aliveList = [...k.players.values()].filter(p => p.alive);
    k.game.lastSurvivors = aliveList.map(p => p.id);

    const { board, correctColor, correctCount } = generateBoard(q, k.game.round, aliveList.length);
    k.game.question = q;
    k.game.board = board;
    k.game.correctColor = correctColor;
    k.game.correctTileCount = correctCount;
    k.game.status = 'running';
    k.game.paused = false;

    for (const p of k.players.values()) {
      if (p.alive) {
        p.expr = 'normal';
        p.exprUntil = 0;
      }
    }

    const durationMs = k.settings.timeLimitSec * 1000;
    k.game.phaseEndsAt = Date.now() + durationMs;
    broadcastState(k);

    k.timers.phase = setTimeout(() => safe(() => enterLockPhase(k)), durationMs);
  }

  function enterLockPhase(k) {
    clearPhaseTimer(k);
    if (k.game.status !== 'running') return;
    k.game.status = 'lock';
    k.game.phaseEndsAt = Date.now() + CONFIG.LOCK_MS;
    for (const p of k.players.values()) {
      p.inX = 0;
      p.inZ = 0;
      p.knockUntil = 0;
      p.moving = false;
    }
    broadcastState(k);
    k.timers.phase = setTimeout(() => safe(() => enterRevealPhase(k)), CONFIG.LOCK_MS);
  }

  function enterRevealPhase(k) {
    clearPhaseTimer(k);
    if (k.game.status !== 'lock') return;
    k.game.status = 'reveal';
    k.game.phaseEndsAt = Date.now() + CONFIG.REVEAL_MS;

    const correctColor = k.game.correctColor;
    const droppedIds = [];
    const survivedIds = [];

    for (const p of k.players.values()) {
      if (!p.alive) continue;
      const t = tileOf(p.x, p.z);
      const tileColor = k.game.board[t];
      if (tileColor === correctColor) {
        p.survivedRounds += 1;
        p.streak += 1;
        p.score += 100 + Math.min(100, (p.streak - 1) * 20);
        p.expr = 'happy';
        survivedIds.push(p.id);
      } else {
        p.streak = 0;
        p.expr = 'fall';
        droppedIds.push(p.id);
        if (k.settings.mode === 'lives') {
          p.lives = Math.max(0, p.lives - 1);
          if (p.lives <= 0) {
            p.alive = false;
            p.eliminatedRound = k.game.round;
          }
        } else {
          p.alive = false;
          p.eliminatedRound = k.game.round;
        }
      }
    }

    io.to(CH(k)).emit('game:reveal', {
      round: k.game.round,
      correctColor,
      answer: k.game.question.answer,
      explain: k.game.question.explain || '',
      droppedIds,
      survivedIds,
    });
    broadcastState(k);

    k.timers.phase = setTimeout(() => safe(() => afterReveal(k)), CONFIG.REVEAL_MS);
  }

  function afterReveal(k) {
    clearPhaseTimer(k);
    if (k.game.status !== 'reveal') return;
    const aliveNow = countAlive(k);
    const totalP = k.players.size;
    const isLastRound = k.game.round >= k.settings.totalRounds;

    // 종료 조건 판단:
    // 1) 마지막 라운드 끝남
    // 2) 전원 탈락
    // 3) 서바이벌 모드에서 2명 이상 시작했는데 생존자 1명 남음
    if (isLastRound || aliveNow === 0 || (k.settings.mode === 'survival' && totalP >= 2 && aliveNow <= 1)) {
      finishGame(k);
      return;
    }

    // 목숨 모드에서 떨어졌지만 목숨이 남아 살아있는 학생들을 빈 칸으로 재배치
    for (const p of k.players.values()) {
      if (p.alive && p.expr === 'fall') {
        const free = findFreeTile(k, p.x, p.z, p.id);
        const c = tileCenter(free);
        p.x = c.x;
        p.z = c.z;
        p.expr = 'normal';
      }
    }
    startNextRound(k);
  }

  function finishGame(k) {
    clearPhaseTimer(k);
    k.game.status = 'finished';
    k.game.phaseEndsAt = 0;

    const all = [...k.players.values()];
    all.sort((a, b) => {
      if (k.settings.mode === 'lives') {
        if (b.score !== a.score) return b.score - a.score;
        if (b.lives !== a.lives) return b.lives - a.lives;
      } else {
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        if (b.survivedRounds !== a.survivedRounds) return b.survivedRounds - a.survivedRounds;
        if (b.score !== a.score) return b.score - a.score;
      }
      return a.name.localeCompare(b.name, 'ko');
    });

    // 전원 동시 탈락 시 직전 라운드 생존자를 공동 우승으로
    const aliveWinners = all.filter(p => p.alive);
    let winners = [];
    if (k.settings.mode === 'lives') {
      const topScore = all[0] ? all[0].score : 0;
      winners = all.filter(p => p.score === topScore).slice(0, 3);
    } else if (aliveWinners.length > 0) {
      winners = aliveWinners;
    } else {
      const lastSet = new Set(k.game.lastSurvivors);
      winners = all.filter(p => lastSet.has(p.id));
      if (!winners.length && all.length) winners = [all[0]];
    }

    k.game.winners = winners.map(p => ({
      id: p.id,
      name: p.name,
      color: p.color,
      hat: p.hat,
      score: p.score,
      survivedRounds: p.survivedRounds,
      lives: p.lives,
    }));

    k.game.rankings = all.map((p, i) => ({
      rank: i + 1,
      id: p.id,
      name: p.name,
      color: p.color,
      hat: p.hat,
      alive: p.alive,
      score: p.score,
      survivedRounds: p.survivedRounds,
      lives: p.lives,
    }));

    broadcastState(k);
  }

  function resetToLobby(k) {
    clearPhaseTimer(k);
    k.lastActive = Date.now();
    k.game.status = 'lobby';
    k.game.round = 0;
    k.game.question = null;
    k.game.board = makeLobbyBoard();
    k.game.correctColor = null;
    k.game.correctTileCount = 0;
    k.game.phaseEndsAt = 0;
    k.game.paused = false;
    k.game.pauseRemainMs = 0;
    k.game.winners = [];
    k.game.rankings = [];

    const freeIndices = shuffle([...Array(64).keys()]);
    let idx = 0;
    for (const p of k.players.values()) {
      p.alive = true;
      p.lives = k.settings.mode === 'lives' ? 3 : 1;
      p.score = 0;
      p.streak = 0;
      p.survivedRounds = 0;
      p.eliminatedRound = 0;
      p.inX = 0;
      p.inZ = 0;
      p.knockUntil = 0;
      p.stunUntil = 0;
      p.lastPushAt = 0;
      p.expr = 'normal';
      const c = tileCenter(freeIndices[idx++ % 64]);
      p.x = c.x;
      p.z = c.z;
    }
    broadcastState(k);
  }

  // ===== Socket.io 연결 =====
  io.on('connection', (socket) => {
    socket.data.role = null;
    socket.data.classKey = null;
    socket.data.playerId = null;
    socket.data.lastInput = Date.now();
    const ip = clientIp(socket);

    const touch = () => {
      socket.data.lastInput = Date.now();
      const k = socket.data.classKey && classes.get(socket.data.classKey);
      if (k) k.lastActive = Date.now();
    };

    const getTeacherClass = () => {
      if (socket.data.role !== 'teacher' || !socket.data.classKey) return null;
      return classes.get(socket.data.classKey) || null;
    };

    socket.on('ping:active', () => touch());

    // ----- 교사 로그인 & 반 개설 -----
    socket.on('teacher:open', (data, cb) => safe(() => {
      cb = safeCb(cb);
      touch();
      if (!TEACHER_PASSWORD) {
        return cb({ ok: false, msg: '교사 비밀번호(TEACHER_PASSWORD)가 설정되지 않았어요.' });
      }
      const token = String((data && data.token) || '').trim();
      const pw = String((data && data.pw) || '').trim();
      const rawName = cleanClassName(data && data.className);
      if (!CLASS_RE.test(rawName)) {
        return cb({ ok: false, msg: '반 이름은 한글·영문·숫자 2~12자로 입력해 주세요.' });
      }
      const key = classKeyOf(rawName);
      let k = classes.get(key);

      // 토큰 인증 또는 비밀번호 인증
      const authedByToken = !!(k && token && k.teacherTokens.has(token));
      if (!authedByToken) {
        if (isRateLimited(ip)) {
          return cb({ ok: false, msg: '비밀번호를 너무 많이 틀렸어요. 1분 뒤에 다시 시도해 주세요.' });
        }
        if (!pw || pw !== TEACHER_PASSWORD) {
          recordPwFail(ip);
          return cb({ ok: false, msg: '교사 비밀번호가 맞지 않아요.' });
        }
        pwFails.delete(ip);
      }

      if (!k) {
        const err = limit.check('quiz-survival', null);
        if (err) return cb({ ok: false, msg: err });
        if (classes.size >= CONFIG.MAX_CLASSES) {
          return cb({ ok: false, msg: '지금 서버에 열린 반이 너무 많아요. 잠시 후 다시 시도해 주세요.' });
        }
        k = createClass(rawName);
      } else {
        const err = limit.check('quiz-survival', k.key);
        if (err) return cb({ ok: false, msg: err });
      }

      const issuedToken = authedByToken ? token : newToken();
      k.teacherTokens.add(issuedToken);
      if (k.teacherTokens.size > 20) {
        const first = k.teacherTokens.values().next().value;
        k.teacherTokens.delete(first);
      }

      socket.data.role = 'teacher';
      socket.data.classKey = k.key;
      socket.join(CH(k));
      socket.join(TCH(k));
      k.lastActive = Date.now();

      cb({
        ok: true,
        token: issuedToken,
        className: k.name,
        state: buildPublicState(k),
        customQuestions: k.customQuestions,
        defaultCount: DEFAULT_QUESTIONS.length,
      });
    }));

    socket.on('teacher:settings', (data, cb) => safe(() => {
      cb = safeCb(cb);
      touch();
      const k = getTeacherClass();
      if (!k) return cb({ ok: false, msg: '교사 로그인이 필요해요.' });
      if (k.game.status !== 'lobby') return cb({ ok: false, msg: '대기실에서만 설정을 바꿀 수 있어요.' });

      if (data && (data.mode === 'survival' || data.mode === 'lives')) k.settings.mode = data.mode;
      if (data && ['all', 'ox', 'mc', 'custom'].includes(data.questionFilter)) k.settings.questionFilter = data.questionFilter;
      if (data && data.totalRounds != null) k.settings.totalRounds = clampInt(data.totalRounds, 5, 20, k.settings.totalRounds);
      if (data && data.timeLimitSec != null) k.settings.timeLimitSec = clampInt(data.timeLimitSec, 8, 20, k.settings.timeLimitSec);
      if (data && typeof data.pushEnabled === 'boolean') k.settings.pushEnabled = data.pushEnabled;

      broadcastState(k);
      cb({ ok: true, settings: k.settings });
    }));

    socket.on('teacher:addQuestion', (data, cb) => safe(() => {
      cb = safeCb(cb);
      touch();
      const k = getTeacherClass();
      if (!k) return cb({ ok: false, msg: '교사 로그인이 필요해요.' });
      if (k.customQuestions.length >= CONFIG.MAX_CUSTOM_QUESTIONS) {
        return cb({ ok: false, msg: `직접 추가 문제는 최대 ${CONFIG.MAX_CUSTOM_QUESTIONS}개까지 넣을 수 있어요.` });
      }
      const res = validateCustomQuestion(data);
      if (!res.ok) return cb(res);
      k.customQuestions.push(res.question);
      cb({ ok: true, customQuestions: k.customQuestions });
    }));

    socket.on('teacher:removeQuestion', (data, cb) => safe(() => {
      cb = safeCb(cb);
      touch();
      const k = getTeacherClass();
      if (!k) return cb({ ok: false, msg: '교사 로그인이 필요해요.' });
      const id = String((data && data.id) || '');
      k.customQuestions = k.customQuestions.filter(q => q.id !== id);
      cb({ ok: true, customQuestions: k.customQuestions });
    }));

    socket.on('teacher:start', (_data, cb) => safe(() => {
      cb = safeCb(cb);
      touch();
      const k = getTeacherClass();
      if (!k) return cb({ ok: false, msg: '교사 로그인이 필요해요.' });
      if (k.game.status !== 'lobby' && k.game.status !== 'finished') {
        return cb({ ok: false, msg: '이미 게임이 진행 중이에요.' });
      }
      cb(startGame(k));
    }));

    socket.on('teacher:togglePause', (_data, cb) => safe(() => {
      cb = safeCb(cb);
      touch();
      const k = getTeacherClass();
      if (!k) return cb({ ok: false, msg: '교사 로그인이 필요해요.' });
      if (k.game.status !== 'running') return cb({ ok: false, msg: '문제 진행 중에만 일시정지할 수 있어요.' });

      if (!k.game.paused) {
        k.game.paused = true;
        k.game.pauseRemainMs = Math.max(1000, k.game.phaseEndsAt - Date.now());
        clearPhaseTimer(k);
      } else {
        k.game.paused = false;
        const rem = Math.max(1000, k.game.pauseRemainMs);
        k.game.phaseEndsAt = Date.now() + rem;
        k.game.pauseRemainMs = 0;
        k.timers.phase = setTimeout(() => safe(() => enterLockPhase(k)), rem);
      }
      broadcastState(k);
      cb({ ok: true, paused: k.game.paused });
    }));

    socket.on('teacher:skipReveal', (_data, cb) => safe(() => {
      cb = safeCb(cb);
      touch();
      const k = getTeacherClass();
      if (!k) return cb({ ok: false, msg: '교사 로그인이 필요해요.' });
      if (k.game.status === 'running') {
        k.game.paused = false;
        enterLockPhase(k);
        return cb({ ok: true });
      }
      if (k.game.status === 'reveal') {
        afterReveal(k);
        return cb({ ok: true });
      }
      cb({ ok: false, msg: '지금은 건너뛸 수 없어요.' });
    }));

    socket.on('teacher:reset', (_data, cb) => safe(() => {
      cb = safeCb(cb);
      touch();
      const k = getTeacherClass();
      if (!k) return cb({ ok: false, msg: '교사 로그인이 필요해요.' });
      resetToLobby(k);
      cb({ ok: true });
    }));

    socket.on('teacher:kick', (data, cb) => safe(() => {
      cb = safeCb(cb);
      touch();
      const k = getTeacherClass();
      if (!k) return cb({ ok: false, msg: '교사 로그인이 필요해요.' });
      const pid = String((data && data.playerId) || '');
      const p = k.players.get(pid);
      if (!p) return cb({ ok: false, msg: '학생을 찾을 수 없어요.' });
      if (p.socketId) {
        const sk = io.sockets.get(p.socketId);
        if (sk) {
          sk.emit('student:kicked', { msg: '선생님이 퇴장시켰어요.' });
          sk.disconnect(true);
        }
      }
      k.players.delete(pid);
      broadcastState(k);
      cb({ ok: true });
    }));

    socket.on('teacher:closeClass', (_data, cb) => safe(() => {
      cb = safeCb(cb);
      touch();
      const k = getTeacherClass();
      if (!k) return cb({ ok: false, msg: '교사 로그인이 필요해요.' });
      cb({ ok: true });
      closeClass(k, '선생님이 반을 닫았어요.');
    }));

    // ----- 학생 입장 -----
    socket.on('student:join', (data, cb) => safe(() => {
      cb = safeCb(cb);
      touch();
      const rawClass = cleanClassName(data && data.className);
      if (!CLASS_RE.test(rawClass)) {
        return cb({ ok: false, msg: '반 이름을 정확히 입력해 주세요.' });
      }
      const key = classKeyOf(rawClass);
      const k = classes.get(key);
      if (!k) {
        return cb({ ok: false, msg: '열려 있는 반이 없어요. 선생님께 반 이름을 확인해 주세요.' });
      }

      const name = cleanStudentName(data && data.name);
      if (name.length < 1) {
        return cb({ ok: false, msg: '이름을 입력해 주세요.' });
      }
      const skey = studentKeyOf(name);
      const color = COLORS.includes(data && data.color) ? data.color : COLORS[Math.floor(Math.random() * COLORS.length)];
      const hat = HATS.includes(data && data.hat) ? data.hat : 'antenna';
      const reqToken = String((data && data.token) || '').trim();

      // 기존 학생 재접속 확인 (토큰 우선, 같은 이름 재접속)
      let p = null;
      if (reqToken) {
        for (const cand of k.players.values()) {
          if (cand.token === reqToken) { p = cand; break; }
        }
      }
      if (!p) {
        for (const cand of k.players.values()) {
          if (cand.nameKey === skey) {
            if (cand.socketId && io.sockets.get(cand.socketId)) {
              return cb({ ok: false, msg: '이미 같은 이름으로 들어온 친구가 있어요!' });
            }
            p = cand;
            break;
          }
        }
      }

      if (!p) {
        if (k.players.size >= CONFIG.MAX_STUDENTS) {
          return cb({ ok: false, msg: `한 반에 최대 ${CONFIG.MAX_STUDENTS}명까지 들어올 수 있어요.` });
        }
        const id = 'p_' + crypto.randomBytes(5).toString('hex');
        const free = findFreeTile(k, null, null, null);
        const c = tileCenter(free);
        const isMidGame = k.game.status !== 'lobby';
        p = {
          id,
          token: newToken(),
          name,
          nameKey: skey,
          color,
          hat,
          socketId: socket.id,
          x: c.x,
          z: c.z,
          facing: Math.PI,
          inX: 0,
          inZ: 0,
          knockVx: 0,
          knockVz: 0,
          knockUntil: 0,
          stunUntil: 0,
          lastPushAt: 0,
          alive: !isMidGame, // 게임 중간에 들어오면 다음 판까지 관전
          lives: k.settings.mode === 'lives' ? 3 : 1,
          score: 0,
          streak: 0,
          survivedRounds: 0,
          eliminatedRound: 0,
          expr: 'normal',
          exprUntil: 0,
          moving: false,
        };
        k.players.set(id, p);
      } else {
        p.socketId = socket.id;
        p.color = color;
        p.hat = hat;
      }

      socket.data.role = 'student';
      socket.data.classKey = k.key;
      socket.data.playerId = p.id;
      socket.join(CH(k));
      k.lastActive = Date.now();

      broadcastState(k);
      cb({
        ok: true,
        playerId: p.id,
        token: p.token,
        state: buildPublicState(k),
      });
    }));

    // ----- 학생 이동 입력 -----
    socket.on('student:move', (data) => safe(() => {
      if (socket.data.role !== 'student') return;
      touch();
      const k = classes.get(socket.data.classKey);
      if (!k) return;
      const p = k.players.get(socket.data.playerId);
      if (!p || !p.alive) return;
      const x = Number(data && data.x);
      const z = Number(data && data.z);
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      p.inX = clamp(x, -1, 1);
      p.inZ = clamp(z, -1, 1);
    }));

    // ----- 학생 밀어내기 (3초 쿨타임, 서버 권위) -----
    socket.on('student:push', (_data, cb) => safe(() => {
      cb = safeCb(cb);
      if (socket.data.role !== 'student') return cb({ ok: false });
      touch();
      const k = classes.get(socket.data.classKey);
      if (!k) return cb({ ok: false });
      if (!k.settings.pushEnabled) return cb({ ok: false, msg: '밀어내기가 꺼져 있어요.' });
      if (k.game.status !== 'lobby' && (k.game.status !== 'running' || k.game.paused)) {
        return cb({ ok: false });
      }
      const p = k.players.get(socket.data.playerId);
      if (!p || !p.alive) return cb({ ok: false });

      const now = Date.now();
      if (p.stunUntil > now) return cb({ ok: false });
      const remain = CONFIG.PUSH_COOLDOWN_MS - (now - p.lastPushAt);
      if (remain > 0) return cb({ ok: false, cooldownMs: remain });

      // 내 앞쪽(바라보는 방향)에 있는 가장 가까운 1명만 밀어내기
      const fx = Math.sin(p.facing);
      const fz = Math.cos(p.facing);
      let best = null;
      let bestScore = Infinity;

      for (const other of k.players.values()) {
        if (other.id === p.id || !other.alive) continue;
        const dx = other.x - p.x;
        const dz = other.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist > CONFIG.PUSH_RANGE || dist < 0.001) continue;
        const dot = (dx / dist) * fx + (dz / dist) * fz;
        if (dot < 0.35) continue; // 내 앞쪽(정면 시야각)에 있는 친구만
        const score = dist - dot * 0.45;
        if (score < bestScore) {
          bestScore = score;
          best = { other, dx, dz, dist };
        }
      }

      // 헛스윙이든 명중이든 정확히 3초 대기
      if (!best) {
        p.lastPushAt = now;
        p.expr = 'push';
        p.exprUntil = now + 260;
        io.to(CH(k)).emit('game:push', { by: p.id, target: null, x: p.x, z: p.z });
        return cb({ ok: true, hit: false, cooldownMs: CONFIG.PUSH_COOLDOWN_MS });
      }

      const { other, dx, dz, dist } = best;
      const nx = dx / dist;
      const nz = dz / dist;
      const knockSpeed = CONFIG.PUSH_KNOCK_DIST / (CONFIG.PUSH_KNOCK_MS / 1000);

      p.lastPushAt = now;
      p.expr = 'push';
      p.exprUntil = now + 420;

      other.knockVx = nx * knockSpeed;
      other.knockVz = nz * knockSpeed;
      other.knockUntil = now + CONFIG.PUSH_KNOCK_MS;
      other.stunUntil = now + CONFIG.PUSH_STUN_MS;
      other.expr = 'pushed';
      other.exprUntil = now + 520;

      io.to(CH(k)).emit('game:push', {
        by: p.id,
        byName: p.name,
        target: other.id,
        targetName: other.name,
        x: (p.x + other.x) * 0.5,
        z: (p.z + other.z) * 0.5,
      });

      cb({ ok: true, hit: true, cooldownMs: CONFIG.PUSH_COOLDOWN_MS });
    }));

    socket.on('disconnect', () => safe(() => {
      const k = socket.data.classKey && classes.get(socket.data.classKey);
      if (!k) return;
      if (socket.data.role === 'student' && socket.data.playerId) {
        const p = k.players.get(socket.data.playerId);
        if (p && p.socketId === socket.id) {
          p.socketId = null;
          p.inX = 0;
          p.inZ = 0;
          p.moving = false;
          // 로비에서 나가면 깔끔히 제거, 게임 중에는 재접속 기회 유지
          if (k.game.status === 'lobby') {
            k.players.delete(p.id);
          }
          broadcastState(k);
        }
      }
    }));
  });

  // ===== 주기적 정리: 15분 무입력 종료(게임 중 제외) + 1시간 미사용 반 삭제 =====
  const houseTimer = setInterval(() => safe(() => {
    const now = Date.now();
    for (const sk of io.sockets.values()) {
      const k = sk.data.classKey && classes.get(sk.data.classKey);
      const isPlaying = k && ['running', 'lock', 'reveal'].includes(k.game.status);
      if (!isPlaying && now - (sk.data.lastInput || now) >= CONFIG.IDLE_MS) {
        sk.emit('idle:sleep', { msg: '15분 동안 움직임이 없어 연결을 잠시 쉬어요. 화면을 누르면 다시 연결돼요.' });
        sk.disconnect(true);
      }
    }
    for (const k of [...classes.values()]) {
      const online = io.adapter.rooms.get(CH(k))?.size || 0;
      if (online === 0 && now - k.lastActive >= CONFIG.CLASS_IDLE_MS) {
        closeClass(k, '오랫동안 사용하지 않아 반이 자동으로 닫혔어요.');
      }
    }
  }), LOOP_MS);
  if (houseTimer.unref) houseTimer.unref();
};
