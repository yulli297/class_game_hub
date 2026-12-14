// =============================================================
//  공놀이 통합 관리자 허브 (adminHub.js)
//  · 8개 게임의 현재 실행 상태·접속 상태·열린 반 목록을 한곳에서 조회하고
//    관리자 비밀번호(ADMIN_PASSWORD)로 로그인한 경우 반을 닫을 수 있어요.
//  · 주소: /admin/ (메인 홈페이지·교사 화면에는 링크를 두지 않음)
//  · 비밀번호는 Render 환경변수 ADMIN_PASSWORD에서만 읽어요 (코드 저장 금지).
// =============================================================
const path = require('path');
const express = require('express');
const limit = require('./classLimit');

const STARTED_AT = Date.now();
const GRACE_MS = 5 * 60 * 1000;          // classLimit과 동일한 5분 여유
const IDLE_DISCONNECT_MS = 15 * 60 * 1000; // 15분 무입력 시 연결 휴식
const FAIL_LIMIT = 5;
const FAIL_WINDOW_MS = 60 * 1000;

const GAMES_META = [
  { id: 'card',       name: '수학 카드 대전',            subject: '6학년 수학', kind: '1:1 대결',     studentUrl: '/card/',       teacherUrl: '/card/teacher',       limited: true },
  { id: 'chosung',    name: '초성 퀴즈',                 subject: '국어',       kind: '개인·모둠전',   studentUrl: '/chosung/',    teacherUrl: '/chosung/teacher',    limited: true },
  { id: 'catchmind',  name: '스케치북 캐치마인드',       subject: '미술·국어',  kind: '그림 퀴즈',     studentUrl: '/catchmind/',  teacherUrl: '/catchmind/teacher',  limited: true },
  { id: 'relay',      name: '릴레이 이야기 짓기',        subject: '국어',       kind: '이어 쓰기',     studentUrl: '/relay/',      teacherUrl: '/relay/teacher',      limited: true },
  { id: 'auction',    name: '지구 사수! 실천 비밀 경매', subject: '환경·사회',  kind: '모둠 경매',     studentUrl: '/auction/',    teacherUrl: '/auction/teacher',    limited: false },
  { id: 'liar',       name: '동물 탐정 라이어 게임',     subject: '추리',       kind: '모둠 대항',     studentUrl: '/liar/',       teacherUrl: '/liar/teacher',       limited: true },
  { id: 'hexmath',    name: '수학 땅 따먹기',            subject: '6학년 수학', kind: '모둠 대항',     studentUrl: '/hexmath/',    teacherUrl: '/hexmath/teacher',    limited: true },
  { id: 'draw-relay', name: '릴레이 그림 그리기',        subject: '미술',       kind: '모둠 릴레이',   studentUrl: '/draw-relay/', teacherUrl: '/draw-relay/teacher', limited: true },
];

const providers = new Map(); // gameId -> { list: () => [...], close: (id) => { ok, msg? } }

function register(gameId, handlers) {
  if (!gameId || !handlers || typeof handlers.list !== 'function' || typeof handlers.close !== 'function') {
    throw new Error(`adminHub.register: 잘못된 등록 (${gameId})`);
  }
  providers.set(gameId, handlers);
}

function getAdminPassword() {
  return (process.env.ADMIN_PASSWORD || '').trim();
}

function normalizeClass(gameMeta, raw, now) {
  const online = Math.max(0, Number(raw.online) || 0);
  const teachers = Math.max(0, Number(raw.teachers) || 0);
  const students = Math.max(0, Number(raw.students) || 0);
  const lastActive = Number(raw.lastActive) || now;
  const createdAt = raw.createdAt ? Number(raw.createdAt) : null;
  const idleMin = Math.max(0, Math.floor((now - lastActive) / 60000));
  const ageMin = createdAt ? Math.max(0, Math.floor((now - createdAt) / 60000)) : null;
  const activeForLimit = gameMeta.limited
    ? (online > 0 || (now - lastActive) < GRACE_MS)
    : (online > 0);

  return {
    game: gameMeta.id,
    gameName: gameMeta.name,
    subject: gameMeta.subject,
    kind: gameMeta.kind,
    id: String(raw.id ?? raw.name ?? ''),
    name: String(raw.name ?? raw.id ?? ''),
    phase: String(raw.phase || '대기 중'),
    isLive: !!raw.isLive,
    detail: String(raw.detail || ''),
    online,
    teachers,
    students,
    ageMin,
    idleMin,
    activeForLimit,
  };
}

function buildSnapshot() {
  const now = Date.now();
  const usage = limit.usage();
  const maxClasses = usage.max || limit.MAX || 6;
  const games = [];
  const classes = [];

  let totalClasses = 0;
  let totalActiveClasses = 0;
  let totalLiveClasses = 0;
  let totalOnline = 0;

  for (const meta of GAMES_META) {
    const prov = providers.get(meta.id);
    let rawList = [];
    if (prov) {
      try {
        rawList = prov.list() || [];
      } catch (e) {
        console.error('[관리자 허브] 목록 조회 오류', meta.id, e);
      }
    }

    const items = rawList
      .map(r => normalizeClass(meta, r, now))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));

    const openClasses = items.length;
    const activeClasses = meta.limited
      ? (typeof usage[meta.id] === 'number' ? usage[meta.id] : items.filter(x => x.activeForLimit).length)
      : items.filter(x => x.online > 0).length;
    const liveClasses = items.filter(x => x.isLive).length;
    const online = items.reduce((sum, x) => sum + x.online, 0);
    const teachers = items.reduce((sum, x) => sum + x.teachers, 0);
    const students = items.reduce((sum, x) => sum + x.students, 0);

    let status = 'idle';
    if (liveClasses > 0) status = 'live';
    else if (openClasses > 0 || online > 0) status = 'waiting';

    games.push({
      id: meta.id,
      name: meta.name,
      subject: meta.subject,
      kind: meta.kind,
      studentUrl: meta.studentUrl,
      teacherUrl: meta.teacherUrl,
      limited: meta.limited,
      maxClasses: meta.limited ? maxClasses : null,
      openClasses,
      activeClasses,
      liveClasses,
      online,
      teachers,
      students,
      status,
    });

    totalClasses += openClasses;
    totalActiveClasses += activeClasses;
    totalLiveClasses += liveClasses;
    totalOnline += online;
    classes.push(...items);
  }

  return {
    server: {
      now,
      startedAt: STARTED_AT,
      uptimeSec: Math.max(0, Math.floor((now - STARTED_AT) / 1000)),
      maxClasses,
      totalClasses,
      totalActiveClasses,
      totalLiveClasses,
      totalOnline,
    },
    games,
    classes,
  };
}

function mount(app, nsp) {
  // /admin 요청 시 /admin/으로 정규화 (정적 JS/CSS 상대 경로 유지)
  app.use((req, res, next) => {
    if (req.path === '/admin') {
      const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      return res.redirect('/admin/' + qs);
    }
    next();
  });

  const adminRouter = express.Router();
  adminRouter.use(express.static(path.join(__dirname, 'admin', 'public')));
  adminRouter.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'admin', 'public', 'index.html'));
  });
  app.use('/admin', adminRouter);

  // 비밀번호 오답 횟수 제한 (IP 단위, 최대 500개 키 유지)
  const fails = new Map(); // ip -> { count, resetAt }
  function clientIp(socket) {
    const xf = socket.handshake.headers && socket.handshake.headers['x-forwarded-for'];
    // 맨 앞 값은 접속자가 마음대로 넣을 수 있어서, Render 프록시가 붙인 맨 끝 값을 씀
    if (typeof xf === 'string' && xf.trim()) return xf.split(',').pop().trim();
    return socket.handshake.address || socket.id;
  }
  function checkRateLimit(ip) {
    const now = Date.now();
    const rec = fails.get(ip);
    if (!rec) return false;
    if (now > rec.resetAt) { fails.delete(ip); return false; }
    return rec.count >= FAIL_LIMIT;
  }
  function recordFail(ip) {
    const now = Date.now();
    if (fails.size > 500) {
      for (const [k, v] of fails) if (now > v.resetAt) fails.delete(k);
    }
    const rec = fails.get(ip);
    if (!rec || now > rec.resetAt) {
      fails.set(ip, { count: 1, resetAt: now + FAIL_WINDOW_MS });
    } else if (++rec.count >= FAIL_LIMIT) {
      rec.resetAt = now + FAIL_WINDOW_MS; // 5번째 오답부터 꼬박 60초 잠금
    }
  }
  function clearFail(ip) { fails.delete(ip); }

  const safeCb = cb => (typeof cb === 'function' ? cb : () => {});

  nsp.on('connection', (socket) => {
    socket.data.authed = false;
    socket.data.lastInput = Date.now();
    const ip = clientIp(socket);

    socket.emit('admin:info', { passwordReady: !!getAdminPassword() });

    socket.on('admin:ping', () => {
      socket.data.lastInput = Date.now();
    });

    socket.on('admin:login', (data, cb) => {
      cb = safeCb(cb);
      socket.data.lastInput = Date.now();
      const pw = getAdminPassword();
      if (!pw) {
        return cb({ ok: false, msg: '관리자 비밀번호가 설정되지 않았어요. Render 환경변수 ADMIN_PASSWORD를 넣어 주세요.' });
      }
      if (checkRateLimit(ip)) {
        return cb({ ok: false, msg: '비밀번호를 너무 많이 틀렸어요. 1분 뒤에 다시 시도해 주세요.' });
      }
      const input = String((data && data.pw) || '').trim();
      if (!input || input !== pw) {
        recordFail(ip);
        return cb({ ok: false, msg: '관리자 비밀번호가 맞지 않아요.' });
      }
      clearFail(ip);
      socket.data.authed = true;
      cb({ ok: true, snapshot: buildSnapshot() });
    });

    socket.on('admin:logout', (cb) => {
      cb = safeCb(cb);
      socket.data.authed = false;
      cb({ ok: true });
    });

    socket.on('admin:snapshot', (cb) => {
      cb = safeCb(cb);
      if (!socket.data.authed) {
        return cb({ ok: false, authRequired: true, msg: '관리자 로그인이 필요해요.' });
      }
      cb({ ok: true, snapshot: buildSnapshot() });
    });

    socket.on('admin:closeClass', (data, cb) => {
      cb = safeCb(cb);
      socket.data.lastInput = Date.now();
      if (!socket.data.authed) {
        return cb({ ok: false, authRequired: true, msg: '관리자 로그인이 필요해요.' });
      }
      const gameId = String((data && data.game) || '').trim();
      const classId = String((data && data.id) || '').trim();
      const prov = providers.get(gameId);
      if (!prov || !classId) {
        return cb({ ok: false, msg: '닫을 반 정보를 찾을 수 없어요.' });
      }
      let result;
      try {
        result = prov.close(classId);
      } catch (e) {
        console.error('[관리자 허브] 반 닫기 오류', gameId, classId, e);
        return cb({ ok: false, msg: '반을 닫는 중 오류가 났어요.' });
      }
      if (!result || !result.ok) {
        return cb({ ok: false, msg: (result && result.msg) || '이미 닫힌 반이에요.', snapshot: buildSnapshot() });
      }
      cb({ ok: true, msg: result.msg || '반을 닫았어요.', snapshot: buildSnapshot() });
    });
  });

  // 15분 무입력 시 관리자 소켓 휴식 (서버 절전 및 규칙 준수)
  const idleTimer = setInterval(() => {
    const now = Date.now();
    for (const sk of nsp.sockets.values()) {
      if (now - (sk.data.lastInput || now) >= IDLE_DISCONNECT_MS) {
        sk.emit('admin:idle', { msg: '15분 동안 조작이 없어 연결을 잠시 쉬어요. 화면을 누르면 다시 연결돼요.' });
        sk.disconnect(true);
      }
    }
  }, 60 * 1000);
  if (idleTimer.unref) idleTimer.unref();
}

module.exports = { register, mount, buildSnapshot, GAMES_META };
