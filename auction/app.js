// =====================================================
//  지구 사수! 4X4 실천 비밀 경매 (환경 교육 · 모둠 비밀 입찰)
//  Node.js + Express + Socket.io  — 수업 게임 모음 서버에 /auction 으로 들어가요
//
//  · 선생님이 방 코드(예: 6-3)로 경매방을 열면 학생들은 그 코드로 들어와 1~6모둠 중 하나를 골라요.
//  · 선생님이 발표 화면에서 항목을 '하나씩' 열면, 모둠들은 그 항목에만 비밀 입찰해요.
//    (마감 전까지는 고쳐서 다시 낼 수 있어요)
//  · 마감하면 바로 낙찰 모둠을 공개해요. 가장 높은 금액을 혼자 쓴 모둠이 낙찰.
//    최고가가 동점이면 그다음 금액 모둠 … 끝까지 없으면 유찰.
//  · 모둠마다 100포인트로 시작. 마감된 항목에 쓴 포인트는 낙찰과 상관없이 사라져요.
//  · 학생 화면은 자기 모둠 입찰·남은 포인트만, 발표 화면은 낙찰 모둠과 제출 수만 받아요.
//    금액은 교사 '입찰 현황' 화면에서만 보여요.
//  · 데이터는 서버 메모리에만 있어요 → 교사 현황 화면의 '백업 저장'으로 파일을 남겨 두세요.
// =====================================================
const express = require("express");
const path = require("path");
const adminHub = require("../adminHub");

module.exports = function mount(app, nsp) {

/* ---------- 설정 ---------- */
const TEACHER_PASSWORD = (process.env.TEACHER_PASSWORD || "").trim();   // 다른 게임과 같은 교사 비밀번호
const MAX_ROOMS = 60;                       // 동시에 열 수 있는 경매방 수
const ROOM_IDLE_MS = 3 * 60 * 60 * 1000;    // 3시간 동안 안 쓴 방은 자동으로 닫음
const BUDGET = 100;                         // 모둠별 시작 포인트
const TEAMS = 6;                            // 모둠 수

const CATEGORIES = ["에너지를\n쓸 때", "자원을\n사용할 때", "음식을\n먹을 때", "소비할\n때"];
const ITEMS = [
  "빈 방의\n전등 끄기", "안 쓰는\n코드 뽑기", "계단 이용하기\n(엘리베이터x)", "가까운 거리\n걸어가기",
  "장볼 때\n장바구니 사용", "이면지\n활용하기", "양치할 때\n양치컵 쓰기", "학교에서\n텀블러 사용하기",
  "급식\n남기지 않기", "먹을 만큼만\n요리하기", "친환경\n재료 선택하기", "배달 음식\n일회용품 안 받기",
  "사기 전에\n한번 더 고민하기", "고장난 물건\n고쳐쓰기", "안 쓰는 물건\n친구와 바꾸기", "오래 쓸 수\n있는 물건 사기"
];
const INFO = { categories: CATEGORIES, items: ITEMS, teams: TEAMS, budget: BUDGET };

app.use(express.static(path.join(__dirname, "public")));
app.get("/teacher", (req, res) => res.sendFile(path.join(__dirname, "public", "teacher.html")));
app.get("/health", (req, res) => res.send("ok"));

/* ---------- 경매방 데이터 (메모리) ----------
   rooms[code] = {
     current: 지금 입찰 중인 항목 번호(0~15) 또는 null,
     items: [{ st: "idle"|"open"|"done", bids: {모둠: {a: 금액, t: 시각}}, w: 낙찰 모둠(0=유찰), skip: 동점으로 내려갔는지 }],
     touched
   } */
const rooms = {};

function cleanRoom(s) { return String(s || "").trim().replace(/[^\w가-힣\-]/g, "_").slice(0, 30); }
function getRoom(code) { const r = rooms[code]; if (r) r.touched = Date.now(); return r; }
function newRoom() {
  return { current: null, items: ITEMS.map(() => ({ st: "idle", bids: {}, w: 0, skip: false })), createdAt: Date.now(), touched: Date.now() };
}
function roomCount() { return Object.keys(rooms).length; }

adminHub.register("auction", {
  list: () => Object.entries(rooms).map(([code, r]) => {
    const stu = nsp.adapter.rooms.get("S:" + code)?.size || 0;
    const tch = (nsp.adapter.rooms.get("T:" + code)?.size || 0) + (nsp.adapter.rooms.get("P:" + code)?.size || 0);
    const done = r.items.filter(it => it.st === "done").length;
    const isLive = r.current !== null;
    const phase = isLive ? "입찰 진행 중" : (done >= ITEMS.length ? "경매 종료" : "대기 중");
    return {
      id: code,
      name: code,
      phase,
      isLive,
      detail: isLive ? `${r.current + 1}번 항목 입찰 중 (${done}/${ITEMS.length} 완료)` : `${done}/${ITEMS.length} 완료`,
      online: stu + tch,
      teachers: tch,
      students: stu,
      createdAt: r.createdAt || r.touched,
      lastActive: r.touched,
    };
  }),
  close: (code) => {
    if (!rooms[code]) return { ok: false, msg: "이미 닫힌 경매방이에요." };
    for (const ch of ["S:" + code, "P:" + code, "T:" + code]) {
      const ids = nsp.adapter.rooms.get(ch);
      if (!ids) continue;
      for (const id of [...ids]) {
        const sk = nsp.sockets.get(id);
        if (!sk) continue;
        sk.emit("roomClosed", { msg: "관리자가 경매방을 닫았어요." });
        sk.leave(ch);
        if (sk.data.room === code) { sk.data.room = null; sk.data.team = null; }
      }
    }
    delete rooms[code];
    return { ok: true };
  },
});

/* 모둠이 지금까지 쓴 포인트 (마감된 항목만) */
function spent(r, team) {
  let s = 0;
  for (const it of r.items) if (it.st === "done" && it.bids[team]) s += it.bids[team].a;
  return s;
}
function left(r, team) { return BUDGET - spent(r, team); }

/* 낙찰 판정: 혼자 쓴 금액 중 가장 높은 금액이 낙찰 (최고가 동점 → 다음 금액 …), 끝까지 없으면 유찰 */
function decide(it) {
  const groups = {};
  for (let t = 1; t <= TEAMS; t++) {
    const a = it.bids[t] ? it.bids[t].a : 0;
    if (a > 0) (groups[a] = groups[a] || []).push(t);
  }
  const prices = Object.keys(groups).map(Number).sort((a, b) => b - a);
  for (let i = 0; i < prices.length; i++) {
    if (groups[prices[i]].length === 1) return { w: groups[prices[i]][0], skip: i > 0 };
  }
  return { w: 0, skip: prices.length > 0 };
}
function submittedCount(r) {
  if (r.current === null) return 0;
  return Object.keys(r.items[r.current].bids).length;
}

/* 누구나 봐도 되는 진행 상황 (금액·낙찰 모둠 없음) → 학생 */
function publicState(r) {
  return { current: r.current, items: r.items.map(it => it.st) };
}
/* 발표 화면: 공개된 낙찰 모둠 + 지금 항목 제출 수 (금액 없음) */
function presentData(code) {
  const r = rooms[code];
  return {
    room: code, current: r.current, submitted: submittedCount(r),
    items: r.items.map(it => ({ st: it.st, w: it.st === "done" ? it.w : null }))
  };
}
/* 교사 현황: 전부 */
function statusData(code) {
  const r = rooms[code];
  const lefts = {};
  for (let t = 1; t <= TEAMS; t++) lefts[t] = left(r, t);
  return { room: code, current: r.current, items: r.items, left: lefts };
}

function pushAll(code) {
  const r = rooms[code]; if (!r) return;
  nsp.to("S:" + code).emit("state", publicState(r));
  nsp.to("P:" + code).emit("present", presentData(code));
  nsp.to("T:" + code).emit("status", statusData(code));
}
function pushWatchers(code) {   // 입찰이 들어왔을 때: 교사 화면들만
  nsp.to("P:" + code).emit("present", presentData(code));
  nsp.to("T:" + code).emit("status", statusData(code));
}

/* 학생 한 모둠에게 보낼 내 정보 */
function myInfo(r, team) {
  const it = r.current !== null ? r.items[r.current] : null;
  return { left: left(r, team), myBid: it && it.bids[team] ? it.bids[team].a : null };
}

/* ---------- 소켓 ---------- */
nsp.on("connection", socket => {
  socket.data.teacher = false;
  const ok = (cb, v) => typeof cb === "function" && cb(v);

  /* ===== 학생 ===== */
  socket.on("stu:check", ({ room } = {}, cb) => {
    const code = cleanRoom(room);
    const r = getRoom(code);
    if (!r) return ok(cb, { ok: false, msg: "그런 경매방이 없어요. 코드를 다시 확인하세요." });
    ok(cb, { ok: true, room: code, info: INFO });
  });

  socket.on("stu:join", ({ room, team } = {}, cb) => {
    const code = cleanRoom(room);
    const r = getRoom(code);
    team = Number(team);
    if (!r || !(team >= 1 && team <= TEAMS)) return ok(cb, { ok: false, msg: "입장할 수 없어요." });
    for (const s of socket.rooms) if (s.startsWith("S:")) socket.leave(s);
    socket.join("S:" + code);
    socket.data.room = code; socket.data.team = team;
    ok(cb, { ok: true, info: INFO, state: publicState(r), ...myInfo(r, team) });
  });

  /* 내 남은 포인트·내 입찰 다시 받기 (항목이 열리거나 마감될 때 학생 화면이 요청) */
  socket.on("stu:me", ({ room, team } = {}, cb) => {
    const r = getRoom(cleanRoom(room));
    team = Number(team);
    if (!r || !(team >= 1 && team <= TEAMS)) return ok(cb, { ok: false });
    ok(cb, { ok: true, state: publicState(r), ...myInfo(r, team) });
  });

  socket.on("stu:bid", ({ room, team, idx, amount } = {}, cb) => {
    const code = cleanRoom(room);
    const r = getRoom(code);
    team = Number(team); idx = Number(idx);
    if (!r || !(team >= 1 && team <= TEAMS)) return ok(cb, { ok: false, msg: "경매방을 찾을 수 없어요." });
    if (r.current === null || r.current !== idx) return ok(cb, { ok: false, msg: "지금은 이 항목에 입찰할 수 없어요." });
    const a = Math.floor(Number(amount));
    if (!Number.isFinite(a) || a < 0) return ok(cb, { ok: false, msg: "금액을 다시 확인하세요." });
    const myLeft = left(r, team);
    if (a > myLeft) return ok(cb, { ok: false, msg: `남은 포인트(${myLeft})보다 많이 쓸 수 없어요.` });
    r.items[idx].bids[team] = { a, t: Date.now() };
    ok(cb, { ok: true, amount: a, left: myLeft });
    pushWatchers(code);
  });

  /* ===== 교사 ===== */
  socket.on("tch:auth", ({ pin } = {}, cb) => {
    if (!TEACHER_PASSWORD) return ok(cb, { ok: false, msg: "서버에 교사 비밀번호(TEACHER_PASSWORD)가 설정되지 않았어요." });
    socket.data.teacher = String(pin || "").trim() === TEACHER_PASSWORD;
    ok(cb, { ok: socket.data.teacher, info: INFO, msg: socket.data.teacher ? "" : "교사 비밀번호가 틀렸어요." });
  });
  const needT = (cb) => { if (!socket.data.teacher) { ok(cb, { ok: false, msg: "교사 비밀번호가 필요해요." }); return false; } return true; };
  const ensureRoom = (code, cb) => {
    if (rooms[code]) return getRoom(code);
    if (roomCount() >= MAX_ROOMS) { ok(cb, { ok: false, msg: "열린 경매방이 너무 많아요. 잠시 후 다시 시도하세요." }); return null; }
    rooms[code] = newRoom();
    return rooms[code];
  };

  socket.on("tch:create", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room);
    if (!code) return ok(cb, { ok: false, msg: "방 코드를 입력하세요." });
    const existed = !!rooms[code];
    if (!ensureRoom(code, cb)) return;
    ok(cb, { ok: true, room: code, existed });
  });

  socket.on("tch:watchStatus", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room);
    if (!ensureRoom(code, cb)) return;
    socket.join("T:" + code);
    ok(cb, { ok: true, data: statusData(code) });
  });

  socket.on("tch:watchPresent", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room);
    if (!ensureRoom(code, cb)) return;
    socket.join("P:" + code);
    ok(cb, { ok: true, data: presentData(code) });
  });

  /* 항목 열기 */
  socket.on("tch:openItem", ({ room, idx } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room); const r = getRoom(code);
    idx = Number(idx);
    if (!r || !(idx >= 0 && idx < ITEMS.length)) return ok(cb, { ok: false, msg: "항목을 찾을 수 없어요." });
    if (r.current !== null && r.current !== idx) return ok(cb, { ok: false, msg: `${r.current + 1}번 입찰을 먼저 마감하거나 취소하세요.` });
    if (r.items[idx].st === "done") return ok(cb, { ok: false, msg: "이미 끝난 항목이에요." });
    r.items[idx] = { st: "open", bids: r.current === idx ? r.items[idx].bids : {}, w: 0, skip: false };
    r.current = idx;
    ok(cb, { ok: true });
    pushAll(code);
  });

  /* 마감 → 낙찰 결정 (포인트 차감) */
  socket.on("tch:closeItem", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room); const r = getRoom(code);
    if (!r || r.current === null) return ok(cb, { ok: false, msg: "진행 중인 입찰이 없어요." });
    const idx = r.current;
    const it = r.items[idx];
    const res = decide(it);
    it.st = "done"; it.w = res.w; it.skip = res.skip;
    r.current = null;
    ok(cb, { ok: true, idx, winner: res.w });
    pushAll(code);
  });

  /* 진행 중인 입찰 취소 (포인트 안 빠짐, 항목은 다시 열 수 있게) */
  socket.on("tch:cancelItem", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room); const r = getRoom(code);
    if (!r || r.current === null) return ok(cb, { ok: false });
    r.items[r.current] = { st: "idle", bids: {}, w: 0, skip: false };
    r.current = null;
    ok(cb, { ok: true });
    pushAll(code);
  });

  /* 끝난 항목 하나 되돌리기 (쓴 포인트도 돌려줌) */
  socket.on("tch:undoItem", ({ room, idx } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room); const r = getRoom(code);
    idx = Number(idx);
    if (!r || !(idx >= 0 && idx < ITEMS.length) || r.items[idx].st !== "done") return ok(cb, { ok: false });
    r.items[idx] = { st: "idle", bids: {}, w: 0, skip: false };
    ok(cb, { ok: true });
    pushAll(code);
  });

  /* 경매 전체 처음부터 */
  socket.on("tch:resetAll", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room);
    if (!rooms[code]) return ok(cb, { ok: false });
    rooms[code] = newRoom();
    ok(cb, { ok: true });
    pushAll(code);
  });

  /* 백업 / 복원 (서버가 재시작돼도 이어서 쓸 수 있게) */
  socket.on("tch:export", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room); const r = getRoom(code);
    if (!r) return ok(cb, { ok: false });
    ok(cb, { ok: true, backup: { app: "eco-secret-auction", ver: 2, room: code, current: r.current, items: r.items, savedAt: Date.now() } });
  });

  socket.on("tch:import", ({ room, backup } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room);
    if (!backup || backup.app !== "eco-secret-auction" || backup.ver !== 2 || !Array.isArray(backup.items))
      return ok(cb, { ok: false, msg: "이 경매의 백업 파일이 아니에요." });
    if (!rooms[code] && roomCount() >= MAX_ROOMS) return ok(cb, { ok: false, msg: "열린 경매방이 너무 많아요." });
    const r = newRoom();
    backup.items.slice(0, ITEMS.length).forEach((x, i) => {
      if (!x) return;
      const st = ["idle", "open", "done"].includes(x.st) ? x.st : "idle";
      const bids = {};
      for (let t = 1; t <= TEAMS; t++) {
        const b = x.bids && x.bids[t];
        const a = b ? Math.floor(Number(b.a)) : NaN;
        if (Number.isFinite(a) && a >= 0 && a <= BUDGET) bids[t] = { a, t: Number(b.t) || Date.now() };
      }
      r.items[i] = { st, bids, w: Number(x.w) || 0, skip: !!x.skip };
    });
    const cur = Number(backup.current);
    r.current = backup.current !== null && cur >= 0 && cur < ITEMS.length && r.items[cur].st === "open" ? cur : null;
    r.items.forEach((it, i) => { if (it.st === "open" && i !== r.current) it.st = "idle"; });
    rooms[code] = r;
    ok(cb, { ok: true });
    pushAll(code);
  });
});

/* 오래 안 쓴 방 정리 */
const timer = setInterval(() => {
  const limit = Date.now() - ROOM_IDLE_MS;
  for (const k in rooms) if (rooms[k].touched < limit) delete rooms[k];
}, 10 * 60 * 1000);
if (timer.unref) timer.unref();

};
