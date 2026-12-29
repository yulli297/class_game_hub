// =============================================================
//  텔레스트레이션 서버 (초등 6학년 미술 · 모둠별 동시 릴레이)
//  Node.js + Express + Socket.io (/telestrations)
//
//  · 진행 흐름: topic(0R) → 홀수 라운드 draw ↔ 짝수 라운드 guess → finished
//  · 조기 넘어가기 없음 — 전원 제출해도 타이머가 0초가 될 때까지 대기
//  · 마감 전 재제출(수정) 허용, 시간 초과 시 '있는 그대로'(빈 값 그대로) 넘김
//  · 휘발성 메모리만 사용, 15분 무입력 종료(게임 중 제외), 동시 최대 6반
// =============================================================
const express = require('express');
const limit = require('../classLimit');
const adminHub = require('../adminHub');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const filter = require('../draw-relay/filter');

module.exports = function mount(app, io, testConfig) {

const TEACHER_PASSWORD = (process.env.TEACHER_PASSWORD || '').trim();

const CONFIG = {
  MAX_CLASSES: 60,
  CLASS_IDLE_MS: 60 * 60 * 1000,   // 1시간 미사용 반 자동 정리
  IDLE_MS: 15 * 60 * 1000,         // 15분 무입력 접속 종료 (게임 중 제외)
  MAX_TOKENS: 30,
  MAX_STUDENTS: 45,
  NAME_MAX: 10,
  LOBBY_GRACE_MS: 60 * 1000,
  AUTO_SUBMIT_GRACE_MS: 2500,      // 시간 종료 후 미제출 자동 수집 유예
  MAX_IMAGE_BYTES: 120 * 1024,     // 120KB 상한
  MAX_CUSTOM_BANNED: 100,
  MIN_GROUPS: 1, MAX_GROUPS: 10,
  MIN_GROUP_SIZE: 2, MAX_GROUP_SIZE: 8,
  MIN_TOPIC_SEC: 15, MAX_TOPIC_SEC: 120,
  MIN_DRAW_SEC: 30, MAX_DRAW_SEC: 300,
  MIN_GUESS_SEC: 15, MAX_GUESS_SEC: 120,
};
if (testConfig) Object.assign(CONFIG, testConfig);
const LOOP_MS = (testConfig && testConfig.LOOP_MS) || 30 * 1000;

const NAME_RE = /^[0-9A-Za-z가-힣]{2,12}$/;
const SPW_RE = /^\S{2,20}$/;
const IMG_DATA_RE = /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/;

app.use(express.static(path.join(__dirname, 'public')));
app.get('/teacher', (req, res) => res.sendFile(path.join(__dirname, 'public', 'teacher.html')));
app.get('/present', (req, res) => res.sendFile(path.join(__dirname, 'public', 'present.html')));
app.get('/health', (req, res) => res.send('ok'));
app.get('/qr', async (req, res) => {
  try {
    const name = cleanName(req.query.c).slice(0, 12);
    const url = `${req.protocol}://${req.get('host')}${req.baseUrl}/` + (name ? `?c=${encodeURIComponent(name)}` : '');
    const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    res.set('Content-Type', 'image/svg+xml').set('Cache-Control', 'public, max-age=3600').send(svg);
  } catch (e) { res.status(500).end(); }
});

// ===== 공통 유틸 =====
function cleanName(s) { return String(s || '').normalize('NFC').replace(/\s/g, ''); }
function keyOf(name) { return cleanName(name).toLowerCase(); }
function cleanStudentName(s) {
  return String(s || '').normalize('NFC').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, CONFIG.NAME_MAX);
}
function studentKey(name) { return cleanStudentName(name).replace(/\s/g, '').toLowerCase(); }
function hashPw(pw, salt) { return crypto.scryptSync(String(pw), salt, 32).toString('hex'); }
function samePw(pw, k) {
  const a = Buffer.from(hashPw(pw, k.salt), 'hex'), b = Buffer.from(k.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function newToken() { return crypto.randomBytes(16).toString('hex'); }
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function clampInt(v, min, max, fallback) {
  const n = parseInt(v, 10);
  if (!Number.isInteger(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
function safe(fn) { try { fn(); } catch (e) { console.error('[텔레스트레이션 오류]', e); } }

function checkGuessText(raw, customBanned) {
  const res = filter.checkTopic(raw, customBanned);
  if (res.ok) return res;
  const msg = String(res.msg || '')
    .replace(/주제를/g, '정답을')
    .replace(/주제는/g, '정답은');
  return { ...res, msg };
}

// ===== 반(학급) 저장소 =====
const classes = new Map();
const CH = k => 'k:' + k.key;
const TCH = k => 'k:' + k.key + ':t';

limit.register('telestrations', () => [...classes.values()].map(k => ({
  id: k.key,
  online: io.adapter.rooms.get(CH(k))?.size || 0,
  last: k.lastActive,
})));

const PHASE_LABEL = {
  lobby: '대기 중',
  topic: '주제 쓰기',
  draw: '그림 그리기',
  guess: '그림 맞히기',
  finished: '종료',
};

adminHub.register('telestrations', {
  list: () => [...classes.values()].map(k => ({
    id: k.key,
    name: k.name,
    phase: PHASE_LABEL[k.game.status] || k.game.status,
    isLive: ['topic', 'draw', 'guess'].includes(k.game.status),
    detail: k.game.totalRounds ? `${k.game.round}/${k.game.totalRounds}라운드 · ${k.game.groups.length}모둠` : `${k.settings.groupCount}모둠 설정`,
    online: io.adapter.rooms.get(CH(k))?.size || 0,
    teachers: socketsOf(k).filter(s => s.data.role === 'teacher').length,
    students: connectedStudents(k).length,
    createdAt: k.createdAt,
    lastActive: k.lastActive,
  })),
  close: (id) => {
    const k = classes.get(id) || classes.get(keyOf(id));
    if (!k) return { ok: false, msg: '이미 닫힌 반이에요.' };
    closeClass(k, '관리자가 반을 닫았어요.');
    return { ok: true };
  },
});

function freshGame(k) {
  return {
    id: ++k.gameSeq,
    status: 'lobby',   // lobby | topic | draw | guess | finished
    round: 0,
    totalRounds: 0,
    roundSeq: 0,
    phaseEndTime: null,
    collecting: false,
    endReason: '',
    groups: [],        // [{ gid, name, paused, members: [{ sid, name }], chains: [...] }]
    memberLoc: new Map(), // sid -> { groupIndex, memberIndex }
    t: { phase: null, grace: null },
  };
}

function clearGameTimers(g) {
  if (!g || !g.t) return;
  for (const key of Object.keys(g.t)) {
    if (g.t[key]) { clearTimeout(g.t[key]); g.t[key] = null; }
  }
}

// 휘발성 그림·텍스트 메모리 즉시 해제
function releaseGameMemory(g) {
  if (!g) return;
  clearGameTimers(g);
  if (Array.isArray(g.groups)) {
    for (const gr of g.groups) {
      if (Array.isArray(gr.chains)) {
        for (const ch of gr.chains) {
          if (Array.isArray(ch.steps)) {
            for (const st of ch.steps) {
              st.imageData = null;
              st.text = '';
            }
            ch.steps.length = 0;
          }
        }
        gr.chains.length = 0;
      }
      if (Array.isArray(gr.members)) gr.members.length = 0;
    }
    g.groups.length = 0;
  }
  if (g.memberLoc) g.memberLoc.clear();
}

function createClass(name, pw, spw) {
  const salt = crypto.randomBytes(8).toString('hex');
  const k = {
    id: newToken(),
    name,
    key: keyOf(name),
    salt,
    hash: hashPw(pw, salt),
    tokens: new Set(),
    spw,
    createdAt: Date.now(),
    lastActive: Date.now(),
    deleted: false,
    settings: {
      groupCount: 4,
      groupSize: 6,
      topicSec: 30,
      drawSec: 120,
      guessSec: 30,
      customBanned: [],
    },
    students: new Map(), // sid -> { sid, name, nkey, token, socketId, connected, dropTimer }
    gameSeq: 0,
    game: null,
  };
  k.game = freshGame(k);
  classes.set(k.key, k);
  console.log(`[텔레스트레이션 반 열림] ${name} (지금 열린 반 ${classes.size}개)`);
  sendClassList();
  return k;
}

function addToken(k) {
  const t = newToken();
  k.tokens.add(t);
  while (k.tokens.size > CONFIG.MAX_TOKENS) k.tokens.delete(k.tokens.values().next().value);
  return t;
}

const isActive = st => st === 'topic' || st === 'draw' || st === 'guess';
const phaseOfRound = r => (r % 2 === 1 ? 'draw' : 'guess');

function connectedStudents(k) { return [...k.students.values()].filter(s => s.connected); }
function findByName(k, nkey) { for (const s of k.students.values()) if (s.nkey === nkey) return s; return null; }
function classNames() { return [...classes.values()].map(k => k.name).sort((a, b) => a.localeCompare(b, 'ko')); }
function sendClassList() { io.to('browse').emit('classList', classNames()); }
function socketsOf(k) {
  const ids = io.adapter.rooms.get(CH(k));
  if (!ids) return [];
  return [...ids].map(id => io.sockets.get(id)).filter(s => s && s.data.kid === k.id);
}
function stale(k, gid, seq) {
  if (k.deleted || k.game.id !== gid) return true;
  if (seq != null && k.game.roundSeq !== seq) return true;
  return false;
}

function removeStudent(k, s) {
  clearTimeout(s.dropTimer);
  s.dropTimer = null;
  k.students.delete(s.sid);
}

function closeClass(k, reason) {
  if (k.deleted) return;
  k.deleted = true;
  releaseGameMemory(k.game);
  for (const s of k.students.values()) clearTimeout(s.dropTimer);
  k.students.clear();
  classes.delete(k.key);
  for (const sk of socketsOf(k)) {
    sk.emit('classClosed', reason);
    detach(sk);
  }
  sendClassList();
  console.log(`[텔레스트레이션 반 닫힘] ${k.name} · ${reason} (남은 반 ${classes.size}개)`);
}

function detach(socket) {
  for (const r of [...socket.rooms]) if (r.startsWith('k:')) socket.leave(r);
  socket.data.key = null; socket.data.kid = null; socket.data.role = null; socket.data.sid = null;
}

// ===== 모둠 배정 & 체인 계산 =====
// 모둠 인원 L >= 2이면 어떤 라운드에서도 직전 본인 작업을 바로 다음 라운드에 다시 받지 않음
function chainIndexFor(memberIndex, round, groupLen) {
  return ((memberIndex - round) % groupLen + groupLen) % groupLen;
}

function getStudentAssignment(k, sid) {
  const g = k.game;
  const loc = g.memberLoc.get(sid);
  if (!loc) return null;
  const group = g.groups[loc.groupIndex];
  if (!group) return null;
  const L = group.members.length;
  if (g.status === 'topic') {
    const chain = group.chains[loc.memberIndex];
    return { group, memberIndex: loc.memberIndex, chain };
  }
  if (g.status === 'draw' || g.status === 'guess') {
    const ci = chainIndexFor(loc.memberIndex, g.round, L);
    const chain = group.chains[ci];
    return { group, memberIndex: loc.memberIndex, chain };
  }
  return { group, memberIndex: loc.memberIndex, chain: null };
}

function findStep(chain, round) {
  if (!chain || !Array.isArray(chain.steps)) return null;
  return chain.steps.find(x => x.round === round) || null;
}

function upsertStep(chain, stepObj) {
  const idx = chain.steps.findIndex(x => x.round === stepObj.round);
  if (idx >= 0) chain.steps[idx] = stepObj;
  else chain.steps.push(stepObj);
}

// 그림 그리기(홀수 라운드) 단계에서 보여 줄 직전 글자 조회
function getDrawPrompt(chain, round) {
  if (round === 1) {
    const txt = (!chain.topicSkipped && chain.topic) ? chain.topic : '';
    return { promptSource: 'topic', promptText: txt, promptMissing: !txt };
  }
  const prev = findStep(chain, round - 1);
  const txt = (prev && !prev.skipped && prev.text) ? prev.text : '';
  return { promptSource: 'guess', promptText: txt, promptMissing: !txt };
}

// 맞히기(짝수 라운드) 학생 1명에게 앞 단계 그림 1장만 개별 전송 (대역폭 최소화)
function sendGuessImageToSocket(k, socket, sid) {
  const g = k.game;
  if (g.status !== 'guess' || g.round < 2) return;
  const asg = getStudentAssignment(k, sid);
  if (!asg || !asg.chain) return;
  if (asg.group.paused || asg.chain.banned) {
    socket.emit('guessImage', {
      gameId: g.id,
      round: g.round,
      roundSeq: g.roundSeq,
      banned: asg.chain.banned,
      paused: asg.group.paused,
      imageData: null,
      prevRound: g.round - 1,
    });
    return;
  }
  const prev = findStep(asg.chain, g.round - 1);
  const img = (prev && !prev.skipped && prev.imageData) ? prev.imageData : null;
  socket.emit('guessImage', {
    gameId: g.id,
    round: g.round,
    roundSeq: g.roundSeq,
    banned: false,
    paused: false,
    imageData: img,
    prevRound: g.round - 1,
  });
}

// ===== 상태 브로드캐스트 =====
function publicStudents(k) {
  return [...k.students.values()]
    .map(s => ({ sid: s.sid, name: s.name, connected: s.connected }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

function teacherInfo(k) {
  return {
    name: k.name,
    spw: k.spw,
    settings: {
      groupCount: k.settings.groupCount,
      groupSize: k.settings.groupSize,
      topicSec: k.settings.topicSec,
      drawSec: k.settings.drawSec,
      guessSec: k.settings.guessSec,
      customBanned: k.settings.customBanned.slice(),
    },
  };
}

function buildTeacherGroups(k) {
  const g = k.game;
  return g.groups.map(gr => {
    const L = gr.members.length;
    const members = gr.members.map(m => {
      const st = k.students.get(m.sid);
      return { sid: m.sid, name: m.name, connected: !!(st && st.connected) };
    });
    const chains = gr.chains.map((ch, ci) => {
      let currentActorName = '';
      let currentSubmitted = false;
      if (g.status === 'topic') {
        currentActorName = ch.authorName;
        currentSubmitted = ch.topicSubmitted;
      } else if (g.status === 'draw' || g.status === 'guess') {
        const actorIdx = (ci + g.round) % L;
        currentActorName = gr.members[actorIdx] ? gr.members[actorIdx].name : '';
        const st = findStep(ch, g.round);
        currentSubmitted = !!st && !st.skipped;
      }
      const guesses = ch.steps
        .filter(x => x.kind === 'guess')
        .sort((a, b) => a.round - b.round)
        .map(x => ({
          round: x.round,
          actorName: x.actorName,
          text: x.text || '',
          skipped: !!x.skipped,
        }));
      return {
        cid: ch.cid,
        authorSid: ch.authorSid,
        authorName: ch.authorName,
        topic: ch.topic,
        topicSubmitted: ch.topicSubmitted,
        topicSkipped: ch.topicSkipped,
        banned: ch.banned,
        drawnCount: ch.steps.filter(x => x.kind === 'draw' && x.imageData).length,
        guessCount: ch.steps.filter(x => x.kind === 'guess' && x.text).length,
        guesses,
        currentActorName,
        currentSubmitted,
      };
    });
    return {
      gid: gr.gid,
      name: gr.name,
      paused: gr.paused,
      members,
      chains,
    };
  });
}

function buildPresentMeta(k) {
  const g = k.game;
  return {
    className: k.name,
    gameId: g.id,
    status: g.status,
    round: g.round,
    totalRounds: g.totalRounds,
    groups: g.groups.map(gr => ({
      gid: gr.gid,
      name: gr.name,
      paused: gr.paused,
      chains: gr.chains
        .filter(ch => !ch.banned)
        .map(ch => ({
          cid: ch.cid,
          authorName: ch.authorName,
          topic: ch.topic || '(주제 없음)',
          topicSkipped: ch.topicSkipped,
          stepCount: ch.steps.length,
          drawnCount: ch.steps.filter(x => x.kind === 'draw' && x.imageData).length,
          guessCount: ch.steps.filter(x => x.kind === 'guess' && x.text).length,
        })),
    })),
  };
}

function broadcast(k) {
  if (k.deleted) return;
  const g = k.game;
  const now = Date.now();
  const base = {
    name: k.name,
    gameId: g.id,
    status: g.status,
    round: g.round,
    totalRounds: g.totalRounds,
    roundSeq: g.roundSeq,
    phaseEndTime: g.phaseEndTime,
    collecting: g.collecting,
    endReason: g.endReason,
    students: publicStudents(k),
    serverNow: now,
  };
  const teacherGroups = buildTeacherGroups(k);

  for (const sk of socketsOf(k)) {
    if (sk.data.role === 'teacher' || sk.data.role === 'present') {
      sk.emit('state', {
        ...base,
        role: sk.data.role,
        groups: teacherGroups,
      });
      if (sk.data.role === 'present') {
        sk.emit('presentMeta', buildPresentMeta(k));
      }
    } else if (sk.data.role === 'student') {
      const me = sk.data.sid ? k.students.get(sk.data.sid) : null;
      const asg = me ? getStudentAssignment(k, me.sid) : null;
      let myGroup = null;
      let myTask = null;
      let submitted = false;

      if (asg && asg.group) {
        myGroup = {
          gid: asg.group.gid,
          name: asg.group.name,
          paused: asg.group.paused,
          members: asg.group.members.map(m => {
            const st = k.students.get(m.sid);
            return { sid: m.sid, name: m.name, connected: !!(st && st.connected) };
          }),
        };
        if (asg.chain) {
          if (g.status === 'topic') {
            submitted = asg.chain.topicSubmitted;
            myTask = {
              cid: asg.chain.cid,
              topic: asg.chain.topic,
              banned: asg.chain.banned,
            };
          } else if (g.status === 'draw') {
            const cur = findStep(asg.chain, g.round);
            submitted = !!cur && !cur.skipped;
            const pr = getDrawPrompt(asg.chain, g.round);
            myTask = {
              cid: asg.chain.cid,
              banned: asg.chain.banned,
              promptSource: pr.promptSource,
              promptText: asg.chain.banned ? '' : pr.promptText,
              promptMissing: asg.chain.banned ? false : pr.promptMissing,
            };
          } else if (g.status === 'guess') {
            const cur = findStep(asg.chain, g.round);
            submitted = !!cur && !cur.skipped;
            const prev = findStep(asg.chain, g.round - 1);
            myTask = {
              cid: asg.chain.cid,
              banned: asg.chain.banned,
              hasPrevImage: !!(prev && !prev.skipped && prev.imageData),
              myGuess: cur && !cur.skipped ? cur.text : '',
            };
          }
        }
      }

      sk.emit('state', {
        ...base,
        role: 'student',
        me: me ? { sid: me.sid, name: me.name } : null,
        inGame: !!asg,
        myGroup,
        myTask,
        submitted,
      });
    }
  }
}

// ===== 게임 상태 머신 =====
function assignGroups(k, list) {
  const st = k.settings;
  const N = list.length;
  const targetGroups = Math.max(st.groupCount, Math.ceil(N / st.groupSize));
  const actualGroups = Math.max(1, Math.min(CONFIG.MAX_GROUPS, targetGroups, Math.floor(N / 2)));

  const shuffled = shuffle(list);
  const buckets = Array.from({ length: actualGroups }, () => []);
  for (let i = 0; i < shuffled.length; i++) {
    buckets[i % actualGroups].push(shuffled[i]);
  }

  const groups = [];
  const memberLoc = new Map();
  buckets.forEach((members, gi) => {
    const gid = 'g' + (gi + 1);
    const memberRefs = members.map((s, mi) => {
      memberLoc.set(s.sid, { groupIndex: gi, memberIndex: mi });
      return { sid: s.sid, name: s.name };
    });
    const chains = members.map((s, mi) => ({
      cid: `g${gi + 1}_c${mi + 1}`,
      authorSid: s.sid,
      authorName: s.name,
      topic: '',
      topicSubmitted: false,
      topicSkipped: false,
      banned: false,
      steps: [], // [{ round, kind: 'draw'|'guess', actorSid, actorName, imageData, text, skipped }]
    }));
    groups.push({
      gid,
      name: `${gi + 1}모둠`,
      paused: false,
      members: memberRefs,
      chains,
    });
  });

  const maxGroupLen = Math.max(...groups.map(gr => gr.members.length));
  const totalRounds = Math.max(1, maxGroupLen - 1);
  return { groups, memberLoc, totalRounds };
}

function startGame(k) {
  releaseGameMemory(k.game);
  for (const s of [...k.students.values()]) if (!s.connected) removeStudent(k, s);

  const list = connectedStudents(k);
  const g = freshGame(k);
  const { groups, memberLoc, totalRounds } = assignGroups(k, list);
  g.groups = groups;
  g.memberLoc = memberLoc;
  g.totalRounds = totalRounds;
  k.game = g;

  enterTopicPhase(k);
}

function enterTopicPhase(k) {
  const g = k.game;
  clearGameTimers(g);
  g.status = 'topic';
  g.round = 0;
  g.roundSeq++;
  g.collecting = false;
  const durMs = k.settings.topicSec * 1000;
  g.phaseEndTime = Date.now() + durMs;
  broadcast(k);

  const gid = g.id, seq = g.roundSeq;
  g.t.phase = setTimeout(() => safe(() => {
    if (stale(k, gid, seq) || g.status !== 'topic') return;
    beginAutoSubmitGrace(k);
  }), durMs);
}

function enterDrawPhase(k) {
  const g = k.game;
  clearGameTimers(g);
  g.status = 'draw';
  g.roundSeq++;
  g.collecting = false;
  const durMs = k.settings.drawSec * 1000;
  g.phaseEndTime = Date.now() + durMs;
  broadcast(k);

  const gid = g.id, seq = g.roundSeq;
  g.t.phase = setTimeout(() => safe(() => {
    if (stale(k, gid, seq) || g.status !== 'draw') return;
    beginAutoSubmitGrace(k);
  }), durMs);
}

function enterGuessPhase(k) {
  const g = k.game;
  clearGameTimers(g);
  g.status = 'guess';
  g.roundSeq++;
  g.collecting = false;
  const durMs = k.settings.guessSec * 1000;
  g.phaseEndTime = Date.now() + durMs;
  broadcast(k);

  // 각 학생에게 자기 차례 앞 그림 1장만 개별 전송
  for (const sk of socketsOf(k)) {
    if (sk.data.role === 'student' && sk.data.sid) {
      sendGuessImageToSocket(k, sk, sk.data.sid);
    }
  }

  const gid = g.id, seq = g.roundSeq;
  g.t.phase = setTimeout(() => safe(() => {
    if (stale(k, gid, seq) || g.status !== 'guess') return;
    beginAutoSubmitGrace(k);
  }), durMs);
}

// 시간 0초 도달 시 아직 제출하지 않은 접속 학생에게 현재 입력/그림 자동 수집 요청
function beginAutoSubmitGrace(k) {
  const g = k.game;
  if (!isActive(g.status) || g.collecting) return;
  clearGameTimers(g);
  g.collecting = true;
  g.phaseEndTime = Date.now() + CONFIG.AUTO_SUBMIT_GRACE_MS;

  io.to(CH(k)).emit('autoSubmit', {
    gameId: g.id,
    status: g.status,
    round: g.round,
    roundSeq: g.roundSeq,
  });
  broadcast(k);

  // 수집 대상(미제출 접속 학생)이 없으면 유예 없이 바로 다음 단계 진행
  if (allActiveConnectedSubmitted(k)) {
    finalizeCurrentPhase(k);
    return;
  }

  const gid = g.id, seq = g.roundSeq;
  g.t.grace = setTimeout(() => safe(() => {
    if (stale(k, gid, seq) || !isActive(g.status)) return;
    finalizeCurrentPhase(k);
  }), CONFIG.AUTO_SUBMIT_GRACE_MS);
}

function allActiveConnectedSubmitted(k) {
  const g = k.game;
  const activeGroups = g.groups.filter(gr => !gr.paused);
  if (!activeGroups.length) return true;
  for (const gr of activeGroups) {
    const L = gr.members.length;
    for (let mi = 0; mi < L; mi++) {
      const st = k.students.get(gr.members[mi].sid);
      if (!st || !st.connected) continue;
      if (g.status === 'topic') {
        const ch = gr.chains[mi];
        if (!ch.banned && !ch.topicSubmitted && !ch.topicSkipped) return false;
      } else if (g.status === 'draw' || g.status === 'guess') {
        const ch = gr.chains[chainIndexFor(mi, g.round, L)];
        if (!ch.banned && !findStep(ch, g.round)) return false;
      }
    }
  }
  return true;
}

function finalizeCurrentPhase(k) {
  const g = k.game;
  if (!isActive(g.status)) return;
  clearGameTimers(g);
  g.collecting = false;

  if (g.status === 'topic') {
    for (const gr of g.groups) {
      for (const ch of gr.chains) {
        if (!ch.topicSubmitted || !ch.topic) {
          ch.topic = '';
          ch.topicSubmitted = false;
          ch.topicSkipped = true;
        }
      }
    }
    g.round = 1;
    enterDrawPhase(k);
    return;
  }

  const kind = g.status; // 'draw' | 'guess'
  for (const gr of g.groups) {
    const L = gr.members.length;
    for (let mi = 0; mi < L; mi++) {
      const m = gr.members[mi];
      const ci = chainIndexFor(mi, g.round, L);
      const ch = gr.chains[ci];
      if (!findStep(ch, g.round)) {
        ch.steps.push({
          round: g.round,
          kind,
          actorSid: m.sid,
          actorName: m.name,
          imageData: null,
          text: '',
          skipped: true,
        });
      }
    }
  }

  if (g.round >= g.totalRounds) {
    finishGame(k, '');
  } else {
    g.round++;
    if (phaseOfRound(g.round) === 'draw') enterDrawPhase(k);
    else enterGuessPhase(k);
  }
}

function finishGame(k, reason) {
  const g = k.game;
  clearGameTimers(g);
  g.status = 'finished';
  g.roundSeq++;
  g.collecting = false;
  g.phaseEndTime = null;
  g.endReason = reason || '';
  broadcast(k);
}

// ===== 주기 정리 (1시간 미사용 반 / 15분 무입력 접속 종료) =====
setInterval(() => safe(() => {
  const now = Date.now();
  for (const k of [...classes.values()]) {
    const room = io.adapter.rooms.get(CH(k));
    if ((!room || room.size === 0) && now - k.lastActive > CONFIG.CLASS_IDLE_MS) {
      closeClass(k, '오래 사용하지 않아 반이 자동으로 닫혔어요.');
    }
  }
}), 5 * 60 * 1000).unref();

setInterval(() => safe(() => {
  const now = Date.now();
  for (const sk of io.sockets.values()) {
    const k = sk.data.key ? classes.get(sk.data.key) : null;
    if (k && k.id === sk.data.kid && isActive(k.game.status)) {
      sk.data.lastInput = now;
      continue;
    }
    if (now - (sk.data.lastInput || now) < CONFIG.IDLE_MS) continue;
    sk.emit('idleOff');
    sk.disconnect(true);
  }
}), LOOP_MS).unref();

// ===== 소켓 이벤트 =====
io.on('connection', (socket) => {
  socket.data.lastInput = Date.now();

  const on = (ev, fn) => socket.on(ev, (...args) => {
    if (ev !== 'disconnect') socket.data.lastInput = Date.now();
    try {
      const p = fn(...args);
      if (p && typeof p.catch === 'function') p.catch(e => console.error(`[텔레스트레이션 오류] ${ev}`, e));
    } catch (e) { console.error(`[텔레스트레이션 오류] ${ev}`, e); }
  });
  const cbOf = cb => (typeof cb === 'function' ? cb : () => {});
  const obj = d => (d && typeof d === 'object' ? d : {});

  const K = () => {
    const k = socket.data.key ? classes.get(socket.data.key) : null;
    if (!k || k.id !== socket.data.kid) return null;
    k.lastActive = Date.now();
    return k;
  };
  const T = () => { const k = K(); return k && socket.data.role === 'teacher' ? k : null; };
  const T_OR_P = () => { const k = K(); return k && (socket.data.role === 'teacher' || socket.data.role === 'present') ? k : null; };
  const ME = () => {
    const k = K();
    if (!k || socket.data.role !== 'student') return [null, null];
    const s = k.students.get(socket.data.sid);
    return s && s.socketId === socket.id ? [k, s] : [null, null];
  };

  const tooMany = () => {
    const now = Date.now();
    if (!socket.data.failAt || now - socket.data.failAt > 60000) { socket.data.failAt = now; socket.data.fails = 0; }
    return socket.data.fails >= 8;
  };
  const failed = () => { socket.data.fails = (socket.data.fails || 0) + 1; };

  const releaseStudent = (k) => {
    const s = k && socket.data.sid ? k.students.get(socket.data.sid) : null;
    if (s && s.socketId === socket.id) {
      if (k.game.status === 'lobby') removeStudent(k, s);
      else { s.connected = false; s.socketId = null; }
    }
    socket.data.sid = null;
  };
  const leaveCurrent = () => {
    const k = K();
    if (k && socket.data.role === 'student') { releaseStudent(k); detach(socket); broadcast(k); }
    else detach(socket);
  };

  socket.emit('serverInfo', { gateReady: !!TEACHER_PASSWORD });

  on('activity', () => {});

  // ---------- 학생 입장 ----------
  on('browse', (cb) => { socket.join('browse'); cbOf(cb)(classNames()); });

  on('joinClass', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const k = classes.get(keyOf(data.name));
    if (!k) return cb({ ok: false, noClass: true, msg: '그런 반이 없어요. 선생님이 반을 열었는지 확인해 주세요.' });
    if (socket.data.kid !== k.id) {
      if (tooMany()) return cb({ ok: false, msg: '너무 많이 시도했어요. 1분 뒤에 다시 해 주세요.' });
      if (String(data.pw || '').trim() !== k.spw) { failed(); return cb({ ok: false, badPw: true, msg: '학급 비밀번호가 맞지 않아요.' }); }
      const lim = limit.check('telestrations', k.key);
      if (lim) return cb({ ok: false, full: true, msg: lim });
      leaveCurrent();
      socket.data.key = k.key; socket.data.kid = k.id;
      socket.join(CH(k));
    }
    socket.leave('browse');
    k.lastActive = Date.now();
    cb({ ok: true, name: k.name });
    broadcast(k);
  });

  on('leaveClass', () => leaveCurrent());

  on('studentLogin', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const k = K();
    if (!k) return cb({ ok: false, needClass: true, msg: '반에 먼저 들어와 주세요.' });
    if (socket.data.role === 'teacher' || socket.data.role === 'present') {
      return cb({ ok: false, msg: '교사 화면에서는 학생으로 입장할 수 없어요.' });
    }
    const name = cleanStudentName(data.name);
    const nkey = studentKey(name);
    const token = String(data.token || '').slice(0, 64);
    if (!nkey) return cb({ ok: false, msg: '이름을 입력해 주세요.' });

    let s = findByName(k, nkey);
    if (s && s.connected && s.socketId !== socket.id && s.token !== token) {
      return cb({ ok: false, msg: '이미 같은 이름으로 접속 중인 친구가 있어요. 성까지 넣어 보세요.' });
    }
    if (!s && k.students.size >= CONFIG.MAX_STUDENTS) {
      return cb({ ok: false, msg: '이 반에 들어온 학생이 너무 많아요.' });
    }
    if (socket.data.role === 'student' && socket.data.sid && (!s || s.sid !== socket.data.sid)) {
      releaseStudent(k);
    }

    const isNew = !s;
    if (isNew) {
      s = { sid: newToken().slice(0, 12), name, nkey, token, socketId: null, connected: false, dropTimer: null };
      k.students.set(s.sid, s);
    }
    clearTimeout(s.dropTimer); s.dropTimer = null;

    const oldId = s.socketId;
    s.token = token; s.socketId = socket.id; s.connected = true;
    socket.data.role = 'student'; socket.data.sid = s.sid;

    if (oldId && oldId !== socket.id) {
      const old = io.sockets.get(oldId);
      if (old) {
        old.emit('replaced', '다른 화면에서 같은 이름으로 들어와서 이 화면은 연결을 끊었어요.');
        detach(old);
        old.disconnect(true);
      }
    }

    cb({ ok: true, name: s.name, sid: s.sid, resumed: !isNew });
    broadcast(k);
    // 재접속 시 현재 맞히기 단계라면 앞 그림 즉시 복원
    if (k.game.status === 'guess') sendGuessImageToSocket(k, socket, s.sid);
  });

  on('studentLogout', () => {
    const k = K();
    if (!k || socket.data.role !== 'student') return;
    releaseStudent(k);
    socket.data.role = null;
    broadcast(k);
  });

  // ---------- 학생: 첫 주제 제출 (마감 전 수정·재제출 허용, 조기 전환 없음) ----------
  on('submitTopic', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const [k, s] = ME();
    if (!k) return cb({ ok: false, msg: '다시 접속해 주세요.' });
    const g = k.game;
    if (g.status !== 'topic') return cb({ ok: false, msg: '지금은 주제를 제출하는 시간이 아니에요.' });
    if (data.roundSeq != null && Number(data.roundSeq) !== g.roundSeq) {
      return cb({ ok: false, stale: true, msg: '이미 지난 단계예요.' });
    }
    const asg = getStudentAssignment(k, s.sid);
    if (!asg || !asg.chain) return cb({ ok: false, msg: '이번 게임에 배정된 모둠이 없어요.' });
    if (asg.group.paused) return cb({ ok: false, msg: '선생님이 우리 모둠을 잠시 멈췄어요.' });
    if (asg.chain.banned) return cb({ ok: false, msg: '선생님이 이 주제를 숨겼어요.' });

    const isAuto = !!data.auto;
    const res = filter.checkTopic(data.text, k.settings.customBanned);
    if (!res.ok) {
      if (isAuto) {
        // 시간 초과 자동 수집 시 비어 있거나 금칙어면 기존 유효 제출본은 유지, 없었으면 빈 값 처리
        if (!asg.chain.topicSubmitted) {
          asg.chain.topic = '';
          asg.chain.topicSubmitted = false;
          asg.chain.topicSkipped = true;
        }
        cb({ ok: true, skipped: !asg.chain.topicSubmitted });
        if (g.collecting && allActiveConnectedSubmitted(k)) finalizeCurrentPhase(k);
        return;
      }
      return cb({ ok: false, blocked: true, msg: res.msg });
    }

    asg.chain.topic = res.text;
    asg.chain.topicSubmitted = true;
    asg.chain.topicSkipped = false;

    cb({ ok: true, topic: res.text });
    broadcast(k);
    if (g.collecting && allActiveConnectedSubmitted(k)) finalizeCurrentPhase(k);
  });

  // ---------- 학생: 그림 제출 (마감 전 수정·재제출 허용, 조기 전환 없음) ----------
  on('submitDrawing', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const [k, s] = ME();
    if (!k) return cb({ ok: false, msg: '다시 접속해 주세요.' });
    const g = k.game;
    if (g.status !== 'draw') return cb({ ok: false, msg: '지금은 그림을 제출하는 시간이 아니에요.' });
    if (Number(data.roundSeq) !== g.roundSeq) {
      return cb({ ok: false, stale: true, msg: '이미 지난 라운드예요.' });
    }
    const asg = getStudentAssignment(k, s.sid);
    if (!asg || !asg.chain) return cb({ ok: false, msg: '이번 게임에 배정된 모둠이 없어요.' });
    if (asg.group.paused) return cb({ ok: false, msg: '선생님이 우리 모둠을 잠시 멈췄어요.' });
    if (asg.chain.banned) return cb({ ok: false, msg: '선생님이 이 스케치북을 숨겼어요.' });

    const isAuto = !!data.auto;
    let img = null;
    if (typeof data.imageData === 'string' && data.imageData.length > 0) {
      if (!IMG_DATA_RE.test(data.imageData)) {
        return cb({ ok: false, msg: '지원하지 않는 그림 형식이에요.' });
      }
      if (Buffer.byteLength(data.imageData, 'utf8') > CONFIG.MAX_IMAGE_BYTES) {
        return cb({ ok: false, msg: '그림 용량이 너무 커요. 다시 제출해 주세요.' });
      }
      img = data.imageData;
    }

    if (!img && !isAuto) {
      return cb({ ok: false, msg: '그림을 먼저 그린 뒤 제출해 주세요.' });
    }
    // 수정 중 빈 캔버스로 자동 수집돼도 앞서 낸 그림은 지우지 않음 (주제·정답과 같은 규칙)
    const prevStep = findStep(asg.chain, g.round);
    if (!img && prevStep && !prevStep.skipped) {
      cb({ ok: true, skipped: false });
      if (g.collecting && allActiveConnectedSubmitted(k)) finalizeCurrentPhase(k);
      return;
    }

    upsertStep(asg.chain, {
      round: g.round,
      kind: 'draw',
      actorSid: s.sid,
      actorName: s.name,
      imageData: img,
      text: '',
      skipped: !img,
    });

    cb({ ok: true, skipped: !img });
    broadcast(k);
    if (g.collecting && allActiveConnectedSubmitted(k)) finalizeCurrentPhase(k);
  });

  // ---------- 학생: 그림 보고 맞히기 제출 (마감 전 수정·재제출 허용, 조기 전환 없음) ----------
  on('submitGuess', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const [k, s] = ME();
    if (!k) return cb({ ok: false, msg: '다시 접속해 주세요.' });
    const g = k.game;
    if (g.status !== 'guess') return cb({ ok: false, msg: '지금은 정답을 제출하는 시간이 아니에요.' });
    if (Number(data.roundSeq) !== g.roundSeq) {
      return cb({ ok: false, stale: true, msg: '이미 지난 라운드예요.' });
    }
    const asg = getStudentAssignment(k, s.sid);
    if (!asg || !asg.chain) return cb({ ok: false, msg: '이번 게임에 배정된 모둠이 없어요.' });
    if (asg.group.paused) return cb({ ok: false, msg: '선생님이 우리 모둠을 잠시 멈췄어요.' });
    if (asg.chain.banned) return cb({ ok: false, msg: '선생님이 이 스케치북을 숨겼어요.' });

    const isAuto = !!data.auto;
    const res = checkGuessText(data.text, k.settings.customBanned);
    if (!res.ok) {
      if (isAuto) {
        const existing = findStep(asg.chain, g.round);
        if (!existing) {
          upsertStep(asg.chain, {
            round: g.round,
            kind: 'guess',
            actorSid: s.sid,
            actorName: s.name,
            imageData: null,
            text: '',
            skipped: true,
          });
        }
        cb({ ok: true, skipped: !existing || existing.skipped });
        if (g.collecting && allActiveConnectedSubmitted(k)) finalizeCurrentPhase(k);
        return;
      }
      return cb({ ok: false, blocked: true, msg: res.msg });
    }

    upsertStep(asg.chain, {
      round: g.round,
      kind: 'guess',
      actorSid: s.sid,
      actorName: s.name,
      imageData: null,
      text: res.text,
      skipped: false,
    });

    cb({ ok: true, text: res.text });
    broadcast(k);
    if (g.collecting && allActiveConnectedSubmitted(k)) finalizeCurrentPhase(k);
  });

  // ---------- 교사 인증 · 반 관리 ----------
  const gateErr = (gate) => {
    if (!TEACHER_PASSWORD) return '서버에 교사 접속 비밀번호가 설정되지 않았어요. Render 환경변수 TEACHER_PASSWORD를 넣어 주세요.';
    if (tooMany()) return '너무 많이 시도했어요. 1분 뒤에 다시 해 주세요.';
    if (String(gate || '').trim() !== TEACHER_PASSWORD) { failed(); return '접속 비밀번호가 맞지 않아요.'; }
    return '';
  };

  on('teacherGate', (data, cb) => {
    cb = cbOf(cb);
    const err = gateErr(obj(data).gate);
    cb(err ? { ok: false, msg: err } : { ok: true });
  });

  on('createClass', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const gErr = gateErr(data.gate);
    if (gErr) return cb({ ok: false, gate: true, msg: gErr });
    const name = cleanName(data.name);
    const pw = String(data.pw || '');
    const spw = String(data.spw || '').trim();
    if (!NAME_RE.test(name)) return cb({ ok: false, msg: '반 이름은 띄어쓰기 없이 한글·영문·숫자 2~12자로 써 주세요.' });
    if (!SPW_RE.test(spw)) return cb({ ok: false, msg: '학급 비밀번호는 띄어쓰기 없이 2~20자로 정해 주세요. (예: 숫자 4자리)' });
    if (pw.length < 4 || pw.length > 20) return cb({ ok: false, msg: '학급 관리 비밀번호(교사용)는 4~20자로 정해 주세요.' });
    if (classes.has(keyOf(name))) return cb({ ok: false, msg: '이미 열려 있는 반 이름이에요. 「우리 반 들어가기」로 들어가거나 다른 이름을 써 주세요.' });
    if (classes.size >= CONFIG.MAX_CLASSES) return cb({ ok: false, msg: '지금 열린 반이 너무 많아요. 잠시 뒤에 다시 해 주세요.' });
    const lim = limit.check('telestrations', null);
    if (lim) return cb({ ok: false, full: true, msg: lim });
    const k = createClass(name, pw, spw);
    cb({ ok: true, name: k.name, token: addToken(k) });
  });

  on('teacherLogin', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const gErr = gateErr(data.gate);
    if (gErr) return cb({ ok: false, gate: true, msg: gErr });
    const k = classes.get(keyOf(data.name));
    if (!k) return cb({ ok: false, msg: '그런 반이 없어요. 「새 반 만들기」로 만들어 주세요.' });
    if (tooMany()) return cb({ ok: false, msg: '너무 많이 시도했어요. 1분 뒤에 다시 해 주세요.' });
    if (!samePw(String(data.pw || ''), k)) { failed(); return cb({ ok: false, msg: '학급 관리 비밀번호가 맞지 않아요.' }); }
    cb({ ok: true, name: k.name, token: addToken(k) });
  });

  on('teacherJoin', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const k = classes.get(keyOf(data.name));
    const token = String(data.token || '');
    if (!k || !k.tokens.has(token)) {
      return cb({ ok: false, msg: k ? '다시 로그인해 주세요.' : '반이 닫혔거나 서버가 다시 켜져서 반이 없어요. 반을 다시 만들어 주세요.' });
    }
    if (socket.data.kid !== k.id || socket.data.role !== 'teacher') {
      const lim = limit.check('telestrations', k.key);
      if (lim) return cb({ ok: false, full: true, msg: lim });
      leaveCurrent();
      socket.data.key = k.key; socket.data.kid = k.id; socket.data.role = 'teacher';
      socket.join(CH(k)); socket.join(TCH(k));
    }
    socket.leave('browse');
    k.lastActive = Date.now();
    cb({ ok: true, name: k.name });
    socket.emit('teacherInfo', teacherInfo(k));
    broadcast(k);
  });

  on('presentJoin', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const k = classes.get(keyOf(data.name));
    const token = String(data.token || '');
    if (!k || !k.tokens.has(token)) {
      return cb({ ok: false, msg: '교사 화면에서 먼저 로그인한 뒤 「결과 발표 화면 열기」로 열어 주세요.' });
    }
    if (socket.data.kid !== k.id || socket.data.role !== 'present') {
      leaveCurrent();
      socket.data.key = k.key; socket.data.kid = k.id; socket.data.role = 'present';
      socket.join(CH(k)); socket.join(TCH(k));
    }
    socket.leave('browse');
    k.lastActive = Date.now();
    const meta = buildPresentMeta(k);
    cb({ ok: true, name: k.name, meta });
    broadcast(k);
  });

  on('getPresentMeta', (cb) => {
    cb = cbOf(cb);
    const k = T_OR_P();
    if (!k) return cb({ ok: false, msg: '반 연결이 끊겼어요.' });
    cb({ ok: true, meta: buildPresentMeta(k) });
  });

  on('getChainDetail', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const k = T_OR_P();
    if (!k) return cb({ ok: false, msg: '반 연결이 끊겼어요.' });
    const gr = k.game.groups.find(x => x.gid === String(data.gid || ''));
    if (!gr) return cb({ ok: false, msg: '모둠을 찾을 수 없어요.' });
    const ch = gr.chains.find(x => x.cid === String(data.cid || ''));
    if (!ch) return cb({ ok: false, msg: '스케치북을 찾을 수 없어요.' });
    if (ch.banned) return cb({ ok: false, msg: '금지 처리된 스케치북은 발표 화면에 표시되지 않아요.' });
    cb({
      ok: true,
      detail: {
        gid: gr.gid,
        groupName: gr.name,
        cid: ch.cid,
        authorName: ch.authorName,
        topic: ch.topic || '',
        topicSkipped: ch.topicSkipped || !ch.topic,
        steps: ch.steps
          .slice()
          .sort((a, b) => a.round - b.round)
          .map(st => ({
            round: st.round,
            kind: st.kind,
            actorName: st.actorName,
            imageData: st.imageData,
            text: st.text || '',
            skipped: !!st.skipped,
          })),
      },
    });
  });

  on('teacherLogout', (data) => {
    const k = T();
    if (k && obj(data).token) k.tokens.delete(String(data.token));
    leaveCurrent();
  });

  on('closeClass', (cb) => {
    cb = cbOf(cb);
    const k = T();
    if (!k) return cb({ ok: false });
    closeClass(k, '선생님이 반을 닫았어요.');
    cb({ ok: true });
  });

  on('setStudentPw', (spw, cb) => {
    cb = cbOf(cb);
    const k = T();
    if (!k) return cb({ ok: false, msg: '반에 다시 들어와 주세요.' });
    spw = String(spw || '').trim();
    if (!SPW_RE.test(spw)) return cb({ ok: false, msg: '학급 비밀번호는 띄어쓰기 없이 2~20자로 정해 주세요.' });
    k.spw = spw;
    io.to(TCH(k)).emit('teacherInfo', teacherInfo(k));
    cb({ ok: true });
  });

  // ---------- 교사: 게임 설정 & 금칙어 관리 ----------
  on('saveSettings', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const k = T();
    if (!k) return cb({ ok: false, msg: '반에 다시 들어와 주세요.' });
    if (isActive(k.game.status)) return cb({ ok: false, msg: '게임 중에는 설정을 바꿀 수 없어요.' });
    const st = k.settings;
    st.groupCount = clampInt(data.groupCount, CONFIG.MIN_GROUPS, CONFIG.MAX_GROUPS, st.groupCount);
    st.groupSize = clampInt(data.groupSize, CONFIG.MIN_GROUP_SIZE, CONFIG.MAX_GROUP_SIZE, st.groupSize);
    st.topicSec = clampInt(data.topicSec, CONFIG.MIN_TOPIC_SEC, CONFIG.MAX_TOPIC_SEC, st.topicSec);
    st.drawSec = clampInt(data.drawSec, CONFIG.MIN_DRAW_SEC, CONFIG.MAX_DRAW_SEC, st.drawSec);
    st.guessSec = clampInt(data.guessSec, CONFIG.MIN_GUESS_SEC, CONFIG.MAX_GUESS_SEC, st.guessSec);
    io.to(TCH(k)).emit('teacherInfo', teacherInfo(k));
    cb({ ok: true, settings: teacherInfo(k).settings });
  });

  on('addBannedWord', (word, cb) => {
    cb = cbOf(cb);
    const k = T();
    if (!k) return cb({ ok: false, msg: '반에 다시 들어와 주세요.' });
    const clean = filter.normalizeCustomWord(word);
    if (!clean) return cb({ ok: false, msg: '금칙어를 입력해 주세요.' });
    if (k.settings.customBanned.length >= CONFIG.MAX_CUSTOM_BANNED) {
      return cb({ ok: false, msg: `금칙어는 최대 ${CONFIG.MAX_CUSTOM_BANNED}개까지 등록할 수 있어요.` });
    }
    const lower = clean.toLowerCase();
    if (k.settings.customBanned.some(w => w.toLowerCase() === lower)) {
      return cb({ ok: false, msg: '이미 등록된 금칙어예요.' });
    }
    k.settings.customBanned.push(clean);
    io.to(TCH(k)).emit('teacherInfo', teacherInfo(k));
    cb({ ok: true, customBanned: k.settings.customBanned.slice() });
  });

  on('removeBannedWord', (word, cb) => {
    cb = cbOf(cb);
    const k = T();
    if (!k) return cb({ ok: false, msg: '반에 다시 들어와 주세요.' });
    const target = String(word || '').toLowerCase();
    k.settings.customBanned = k.settings.customBanned.filter(w => w.toLowerCase() !== target);
    io.to(TCH(k)).emit('teacherInfo', teacherInfo(k));
    cb({ ok: true, customBanned: k.settings.customBanned.slice() });
  });

  // ---------- 교사: 게임 진행 제어 ----------
  on('startGame', (cb) => {
    cb = cbOf(cb);
    const k = T();
    if (!k) return cb({ ok: false, msg: '반에 다시 들어와 주세요.' });
    if (isActive(k.game.status)) return cb({ ok: false, msg: '이미 게임이 진행 중이에요.' });
    if (connectedStudents(k).length < 2) {
      return cb({ ok: false, msg: '학생이 2명 이상 들어와야 시작할 수 있어요.' });
    }
    cb({ ok: true });
    startGame(k);
  });

  on('nextPhase', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const k = T();
    if (!k) return cb({ ok: false });
    const g = k.game;
    if (Number(data.roundSeq) !== g.roundSeq) return cb({ ok: false, stale: true });
    if (isActive(g.status)) beginAutoSubmitGrace(k);
    cb({ ok: true });
  });

  on('endGame', (cb) => {
    cb = cbOf(cb);
    const k = T();
    if (k && isActive(k.game.status)) finishGame(k, '선생님이 게임을 끝냈어요.');
    cb({ ok: true });
  });

  on('toLobby', (cb) => {
    cb = cbOf(cb);
    const k = T();
    if (!k) return cb({ ok: false });
    releaseGameMemory(k.game);
    k.game = freshGame(k);
    for (const s of [...k.students.values()]) if (!s.connected) removeStudent(k, s);
    broadcast(k);
    cb({ ok: true });
  });

  // 개별 체인(스케치북) 숨기기 / 해제
  on('banChain', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const k = T();
    if (!k) return cb({ ok: false, msg: '반에 다시 들어와 주세요.' });
    const gr = k.game.groups.find(x => x.gid === String(data.gid || ''));
    const ch = gr && gr.chains.find(x => x.cid === String(data.cid || ''));
    if (!ch) return cb({ ok: false, msg: '스케치북을 찾을 수 없어요.' });
    ch.banned = data.banned !== undefined ? !!data.banned : !ch.banned;
    broadcast(k);
    if (k.game.status === 'guess') {
      for (const sk of socketsOf(k)) {
        if (sk.data.role === 'student' && sk.data.sid) {
          const asg = getStudentAssignment(k, sk.data.sid);
          if (asg && asg.chain === ch) sendGuessImageToSocket(k, sk, sk.data.sid);
        }
      }
    }
    if (k.game.collecting && allActiveConnectedSubmitted(k)) finalizeCurrentPhase(k);
    cb({ ok: true, banned: ch.banned });
  });

  // 특정 모둠 일시정지 / 재개
  on('toggleGroupPause', (data, cb) => {
    cb = cbOf(cb); data = obj(data);
    const k = T();
    if (!k) return cb({ ok: false, msg: '반에 다시 들어와 주세요.' });
    const gr = k.game.groups.find(x => x.gid === String(data.gid || ''));
    if (!gr) return cb({ ok: false, msg: '모둠을 찾을 수 없어요.' });
    gr.paused = !gr.paused;
    broadcast(k);
    if (k.game.status === 'guess') {
      for (const sk of socketsOf(k)) {
        if (sk.data.role === 'student' && sk.data.sid) {
          const asg = getStudentAssignment(k, sk.data.sid);
          if (asg && asg.group === gr) sendGuessImageToSocket(k, sk, sk.data.sid);
        }
      }
    }
    if (k.game.collecting && allActiveConnectedSubmitted(k)) finalizeCurrentPhase(k);
    cb({ ok: true, paused: gr.paused });
  });

  on('kick', (sid) => {
    const k = T();
    if (!k) return;
    const s = k.students.get(String(sid || ''));
    if (!s) return;
    const sk = s.socketId && io.sockets.get(s.socketId);
    if (k.game.status === 'lobby') removeStudent(k, s);
    else { s.connected = false; s.socketId = null; }
    if (sk) {
      sk.emit('kicked', '선생님이 이 반에서 내보냈어요.');
      sk.data.sid = null; sk.data.role = null;
    }
    broadcast(k);
  });

  // ---------- 연결 끊김 ----------
  on('disconnect', () => {
    const k = socket.data.key ? classes.get(socket.data.key) : null;
    if (!k || k.id !== socket.data.kid || socket.data.role !== 'student') return;
    const s = k.students.get(socket.data.sid);
    if (!s || s.socketId !== socket.id) return;
    s.connected = false; s.socketId = null;
    if (k.game.status === 'lobby') {
      s.dropTimer = setTimeout(() => safe(() => {
        if (!k.deleted && k.students.get(s.sid) === s && !s.connected && k.game.status === 'lobby') {
          removeStudent(k, s);
          broadcast(k);
        }
      }), CONFIG.LOBBY_GRACE_MS);
    } else if (isActive(k.game.status) && k.game.collecting && allActiveConnectedSubmitted(k)) {
      finalizeCurrentPhase(k);
    }
    broadcast(k);
  });
});

  return { classes };
};
