// =====================================================
//  지구 사수! 4X4 실천 비밀 경매 (환경 교육 · 모둠 비밀 입찰)
//  Node.js + Express + Socket.io  — 수업 게임 모음 서버에 /auction 으로 들어가요
//
//  · 선생님이 방 코드(예: 6-3)로 경매방을 열면 학생들은 그 코드로 들어와 1~6모둠 중 하나를 골라요.
//  · 모둠마다 100포인트를 16개 실천 항목에 나눠 비밀 입찰. 마감 전까지는 고쳐서 다시 낼 수 있어요.
//  · 가장 높은 금액을 혼자 쓴 모둠이 낙찰. 최고가가 동점이면 그다음 금액 모둠 … 끝까지 없으면 유찰.
//  · 쓴 포인트는 낙찰과 상관없이 사라져요.
//  · 학생 화면은 자기 모둠 입찰만, 발표 화면은 공개한 항목의 낙찰 모둠만 받아요 (금액은 교사 현황 화면만).
//  · 입찰 데이터는 서버 메모리에만 있어요 → 교사 현황 화면의 '백업 저장'으로 파일을 남겨 두세요.
// =====================================================
const express = require("express");
const path = require("path");

module.exports = function mount(app, nsp) {

/* ---------- 설정 ---------- */
const TEACHER_PASSWORD = (process.env.TEACHER_PASSWORD || "").trim();   // 다른 게임과 같은 교사 비밀번호
const MAX_ROOMS = 60;                       // 동시에 열 수 있는 경매방 수
const ROOM_IDLE_MS = 3 * 60 * 60 * 1000;    // 3시간 동안 안 쓴 방은 자동으로 닫음
const BUDGET = 100;
const TEAMS = 6;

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

/* ---------- 경매방 데이터 (메모리) ---------- */
// rooms[code] = { open, bids: {1:{b:[16], t}, ...}, revealed: {idx: winner|0}, touched }
const rooms = {};

function cleanRoom(s) { return String(s || "").trim().replace(/[^\w가-힣\-]/g, "_").slice(0, 30); }
function getRoom(code) { const r = rooms[code]; if (r) r.touched = Date.now(); return r; }
function newRoom() { return { open: true, bids: {}, revealed: {}, touched: Date.now() }; }

function normBids(raw) {
  const out = new Array(ITEMS.length).fill(0);
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < ITEMS.length; i++) {
    const v = Math.floor(Number(raw[i]));
    out[i] = Number.isFinite(v) && v > 0 ? Math.min(v, BUDGET) : 0;
  }
  return out;
}

/* 낙찰 판정: 혼자 쓴 금액 중 가장 높은 금액이 낙찰 (최고가 동점 → 다음 금액 …), 끝까지 없으면 유찰 */
function decide(room, idx) {
  const list = [];
  for (let t = 1; t <= TEAMS; t++) {
    const a = room.bids[t] ? room.bids[t].b[idx] : 0;
    if (a > 0) list.push({ team: t, amount: a });
  }
  const groups = {};
  list.forEach(x => (groups[x.amount] = groups[x.amount] || []).push(x.team));
  const prices = Object.keys(groups).map(Number).sort((a, b) => b - a);
  for (let i = 0; i < prices.length; i++) {
    if (groups[prices[i]].length === 1) return { winner: groups[prices[i]][0], skippedTie: i > 0, bidCount: list.length };
  }
  return { winner: 0, skippedTie: prices.length > 0, bidCount: list.length };
}

/* 교사 현황 화면에 보낼 전체 데이터 (교사만 받음) */
function statusData(code) {
  const r = rooms[code];
  return {
    room: code, open: r.open, bids: r.bids, revealed: r.revealed,
    results: ITEMS.map((_, i) => decide(r, i))
  };
}
/* 발표 화면에 보낼 데이터: 공개된 항목의 낙찰 모둠만 (금액 없음) */
function presentData(code) {
  const r = rooms[code];
  return { room: code, open: r.open, revealed: r.revealed };
}
function pushTeacher(code) {
  nsp.to("T:" + code).emit("status", statusData(code));
}
function pushPresent(code) {
  nsp.to("P:" + code).emit("present", presentData(code));
}
function pushStudents(code) {
  nsp.to("S:" + code).emit("state", { open: rooms[code].open });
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
    ok(cb, { ok: true, room: code, info: INFO, open: r.open });
  });

  socket.on("stu:join", ({ room, team } = {}, cb) => {
    const code = cleanRoom(room);
    const r = getRoom(code);
    team = Number(team);
    if (!r || !(team >= 1 && team <= TEAMS)) return ok(cb, { ok: false, msg: "입장할 수 없어요." });
    for (const s of socket.rooms) if (s.startsWith("S:")) socket.leave(s);
    socket.join("S:" + code);
    socket.data.room = code; socket.data.team = team;
    // 자기 모둠 입찰만 돌려줌
    ok(cb, { ok: true, open: r.open, myBid: r.bids[team] ? r.bids[team].b : null });
  });

  socket.on("stu:bid", ({ room, team, b } = {}, cb) => {
    const code = cleanRoom(room);
    const r = getRoom(code);
    team = Number(team);
    if (!r || !(team >= 1 && team <= TEAMS)) return ok(cb, { ok: false, msg: "경매방을 찾을 수 없어요." });
    if (!r.open) return ok(cb, { ok: false, msg: "입찰이 마감되었어요." });
    const bids = normBids(b);
    const sum = bids.reduce((a, c) => a + c, 0);
    if (sum > BUDGET) return ok(cb, { ok: false, msg: BUDGET + "포인트를 넘을 수 없어요." });
    r.bids[team] = { b: bids, t: Date.now() };
    ok(cb, { ok: true });
    pushTeacher(code);
  });

  /* ===== 교사 ===== */
  socket.on("tch:auth", ({ pin } = {}, cb) => {
    if (!TEACHER_PASSWORD) return ok(cb, { ok: false, msg: "서버에 교사 비밀번호(TEACHER_PASSWORD)가 설정되지 않았어요." });
    socket.data.teacher = String(pin || "").trim() === TEACHER_PASSWORD;
    ok(cb, { ok: socket.data.teacher, info: INFO, msg: socket.data.teacher ? "" : "교사 비밀번호가 틀렸어요." });
  });
  const needT = (cb) => { if (!socket.data.teacher) { ok(cb, { ok: false, msg: "교사 비밀번호가 필요해요." }); return false; } return true; };

  socket.on("tch:create", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room);
    if (!code) return ok(cb, { ok: false, msg: "방 코드를 입력하세요." });
    const existed = !!rooms[code];
    if (!existed && Object.keys(rooms).length >= MAX_ROOMS) return ok(cb, { ok: false, msg: "열린 경매방이 너무 많아요. 잠시 후 다시 시도하세요." });
    if (!existed) rooms[code] = newRoom();
    ok(cb, { ok: true, room: code, existed });
  });

  socket.on("tch:watchStatus", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room);
    if (!rooms[code]) {
      if (Object.keys(rooms).length >= MAX_ROOMS) return ok(cb, { ok: false, msg: "열린 경매방이 너무 많아요." });
      rooms[code] = newRoom();
    }
    socket.join("T:" + code);
    ok(cb, { ok: true, data: statusData(code) });
  });

  socket.on("tch:watchPresent", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room);
    if (!rooms[code]) {
      if (Object.keys(rooms).length >= MAX_ROOMS) return ok(cb, { ok: false, msg: "열린 경매방이 너무 많아요." });
      rooms[code] = newRoom();
    }
    socket.join("P:" + code);
    ok(cb, { ok: true, data: presentData(code) });
  });

  socket.on("tch:setOpen", ({ room, open } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room); const r = getRoom(code);
    if (!r) return ok(cb, { ok: false });
    r.open = !!open;
    ok(cb, { ok: true });
    pushStudents(code); pushTeacher(code); pushPresent(code);
  });

  socket.on("tch:reveal", ({ room, idx } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room); const r = getRoom(code);
    idx = Number(idx);
    if (!r || !(idx >= 0 && idx < ITEMS.length)) return ok(cb, { ok: false });
    const res = decide(r, idx);
    r.revealed[idx] = res.winner;            // 0 = 유찰
    ok(cb, { ok: true, winner: res.winner });
    pushTeacher(code);
  });

  socket.on("tch:resetReveal", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room); const r = getRoom(code);
    if (!r) return ok(cb, { ok: false });
    r.revealed = {};
    ok(cb, { ok: true });
    pushTeacher(code); pushPresent(code);
  });

  socket.on("tch:clearTeam", ({ room, team } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room); const r = getRoom(code);
    if (!r) return ok(cb, { ok: false });
    delete r.bids[Number(team)];
    ok(cb, { ok: true });
    pushTeacher(code);
  });

  socket.on("tch:clearAll", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room); const r = getRoom(code);
    if (!r) return ok(cb, { ok: false });
    r.bids = {}; r.revealed = {};
    ok(cb, { ok: true });
    pushTeacher(code); pushPresent(code);
  });

  /* 백업 / 복원 (서버가 재시작돼도 이어서 쓸 수 있게) */
  socket.on("tch:export", ({ room } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room); const r = getRoom(code);
    if (!r) return ok(cb, { ok: false });
    ok(cb, { ok: true, backup: { app: "eco-secret-auction", room: code, open: r.open, bids: r.bids, revealed: r.revealed, savedAt: Date.now() } });
  });

  socket.on("tch:import", ({ room, backup } = {}, cb) => {
    if (!needT(cb)) return;
    const code = cleanRoom(room);
    if (!backup || backup.app !== "eco-secret-auction") return ok(cb, { ok: false, msg: "경매 백업 파일이 아니에요." });
    const r = newRoom();
    r.open = !!backup.open;
    for (let t = 1; t <= TEAMS; t++) {
      const x = backup.bids && backup.bids[t];
      if (x) r.bids[t] = { b: normBids(x.b), t: Number(x.t) || Date.now() };
    }
    for (const k in (backup.revealed || {})) {
      const i = Number(k);
      if (i >= 0 && i < ITEMS.length) r.revealed[i] = Number(backup.revealed[k]) || 0;
    }
    if (!rooms[code] && Object.keys(rooms).length >= MAX_ROOMS) return ok(cb, { ok: false, msg: "열린 경매방이 너무 많아요." });
    rooms[code] = r;
    ok(cb, { ok: true });
    pushTeacher(code); pushPresent(code); pushStudents(code);
  });
});

/* 오래 안 쓴 방 정리 */
const timer = setInterval(() => {
  const limit = Date.now() - ROOM_IDLE_MS;
  for (const k in rooms) if (rooms[k].touched < limit) delete rooms[k];
}, 10 * 60 * 1000);
if (timer.unref) timer.unref();

};
