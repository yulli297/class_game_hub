'use strict';
// =============================================================
//  수학 땅 따먹기 — 육각 맵 · 점령 규칙 엔진 (순수 함수 모음)
//  · 서버(app.js)와 테스트에서 같이 써요. 화면·소켓과는 관계없어요.
//  · 좌표: Pointy-top axial (q, r), 타일 키는 "q,r" 글자
//  · 거리: cube 좌표 거리 (|dq| + |dr| + |dq + dr|) / 2
//  · 맵 반경 R: 4 → 61칸, 5 → 91칸, 6 → 127칸
// =============================================================

// 6방향 이웃 (각도 순서대로 → 꼭짓점 번호 0~5가 시계 반대 방향으로 이어짐)
const DIRECTIONS = Object.freeze([
  Object.freeze({ q: 1, r: 0 }),
  Object.freeze({ q: 1, r: -1 }),
  Object.freeze({ q: 0, r: -1 }),
  Object.freeze({ q: -1, r: 0 }),
  Object.freeze({ q: -1, r: 1 }),
  Object.freeze({ q: 0, r: 1 }),
]);

const MIN_TEAMS = 2;
const MAX_TEAMS = 6;
const JUMP_DIST = 5;                 // 원격 점프 효과 거리
const GOLD_RATIO = 0.16;             // 황금 타일 비율 (후보 칸 기준)
const GOLD_MIN = 8;
const GOLD_MAX = 18;
const GOLD_TRIES = 40;               // 황금 타일 배치 후보 수 (가장 공평한 배치를 고름)

// 모둠 수 → 사용할 외곽 꼭짓점 번호 (서로 최대한 멀고 대칭이 되게)
const START_CORNERS = Object.freeze({
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 1, 3, 4],
  5: [0, 1, 2, 3, 4],
  6: [0, 1, 2, 3, 4, 5],
});

// ---------- 좌표 도구 ----------
const keyOf = (q, r) => `${q},${r}`;
function parseKey(key) {
  const m = /^(-?\d+),(-?\d+)$/.exec(String(key));
  return m ? { q: Number(m[1]), r: Number(m[2]) } : null;
}
// 타일 객체 · {q, r} · "q,r" 키 모두 받아서 {q, r}로
const toQR = x => (typeof x === 'string' ? parseKey(x) : x);

function hexDistance(a, b) {
  const A = toQR(a), B = toQR(b);
  if (!A || !B) return Infinity;
  const dq = A.q - B.q, dr = A.r - B.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}
// 6방향 이웃 키 (맵 밖 좌표도 포함 — 쓰는 쪽에서 grid.tiles로 거름)
function neighborKeys(x) {
  const c = toQR(x);
  return DIRECTIONS.map(d => keyOf(c.q + d.q, c.r + d.r));
}

// ---------- 설정 보정 ----------
function clampTeamCount(n) {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v)) return MAX_TEAMS;
  return Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, v));
}
// 모둠 수 · 라운드 수 → 맵 반경
function chooseRadius(teamCount, totalRounds) {
  const t = clampTeamCount(teamCount);
  const rounds = Number(totalRounds) || 15;
  if (t <= 3 || rounds <= 10) return 4;          // 61칸
  if (t >= 5 && rounds >= 20) return 6;          // 127칸
  return 5;                                      // 91칸 (기본)
}

// 0 이상 1 미만 난수 함수 (테스트에서 고정 시드 rng를 넣을 수 있어요)
const safeRng = rng => (typeof rng === 'function' ? rng : Math.random);
function shuffleWith(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------- 맵 만들기 ----------
// 반경 R 안의 모든 칸 좌표 (r 위→아래, q 왼→오 순서: 화면에 그리기 좋은 순서)
function hexCoords(R) {
  const out = [];
  for (let r = -R; r <= R; r++) {
    const qMin = Math.max(-R, -r - R), qMax = Math.min(R, -r + R);
    for (let q = qMin; q <= qMax; q++) out.push({ q, r });
  }
  return out;
}
const tileCountOf = R => 3 * R * (R + 1) + 1;

// 황금 타일이 각 모둠 시작점과 얼마나 가까운지 → 모둠별 몫 (가장 가까운 모둠이 나눠 가짐)
function goldSpread(goldKeys, startTiles) {
  const share = startTiles.map(() => 0);
  for (const k of goldKeys) {
    const ds = startTiles.map(s => hexDistance(s, k)), min = Math.min(...ds);
    const near = ds.map((d, i) => (d === min ? i : -1)).filter(i => i >= 0);
    for (const i of near) share[i] += 1 / near.length;
  }
  return Math.max(...share) - Math.min(...share);
}

function createGrid({ teamCount = 6, totalRounds = 15, rng } = {}) {
  const rand = safeRng(rng);
  const tc = clampTeamCount(teamCount);
  const rounds = Number(totalRounds) || 15;
  const R = chooseRadius(tc, rounds);
  const tiles = {}, order = [];
  for (const { q, r } of hexCoords(R)) {
    const key = keyOf(q, r);
    tiles[key] = { key, q, r, owner: 0, gold: false, isStart: false, claimedRound: 0 };
    order.push(key);
  }
  // 대칭 시작 거점: 외곽 꼭짓점 (방향 × R)
  const starts = {};
  START_CORNERS[tc].forEach((corner, i) => {
    const teamId = i + 1, d = DIRECTIONS[corner], key = keyOf(d.q * R, d.r * R);
    Object.assign(tiles[key], { owner: teamId, isStart: true, gold: false });
    starts[teamId] = key;
  });
  // 황금 타일 후보: 시작 거점과 거리 1 이하인 칸은 빼서 공평하게
  const startTiles = Object.values(starts).map(k => tiles[k]);
  const candidates = order.filter(k => startTiles.every(s => hexDistance(s, tiles[k]) > 1));
  const goldN = Math.min(candidates.length, Math.max(GOLD_MIN, Math.min(GOLD_MAX, Math.round(candidates.length * GOLD_RATIO))));
  // 랜덤 배치를 여러 번 뽑아 모둠별로 가장 고르게 퍼진 배치를 사용
  let best = null, bestSpread = Infinity;
  for (let t = 0; t < GOLD_TRIES; t++) {
    const pickSet = shuffleWith(candidates.slice(), rand).slice(0, goldN);
    const spread = goldSpread(pickSet, startTiles);
    if (spread < bestSpread - 1e-9) { best = pickSet; bestSpread = spread; }
    if (bestSpread < 1e-9) break;
  }
  const goldKeys = order.filter(k => best && best.includes(k));     // 맵 순서로 정리
  for (const k of goldKeys) tiles[k].gold = true;

  return { radius: R, teamCount: tc, totalRounds: rounds, tileCount: order.length, tiles, order, starts, goldKeys };
}

// ---------- 조회 ----------
const getEmptyKeys = grid => grid.order.filter(k => grid.tiles[k].owner === 0);
const getTeamTiles = (grid, teamId) => grid.order.map(k => grid.tiles[k]).filter(t => t.owner === teamId);

// 이번에 고를 수 있는 빈 칸
//  · mode 'adjacent': 내 땅(+ 이번 라운드에 먼저 고른 칸)과 붙어 있는 빈 칸
//  · mode 'jump5'   : 내 땅에서 육각 거리 jumpDist(5) 이내의 빈 칸
//  · 고를 칸이 하나도 없으면 맵의 모든 빈 칸 허용 (isolated: true, 고립 구제)
function getClaimableKeys(grid, teamId, { mode = 'adjacent', alreadySelected = [], jumpDist = JUMP_DIST } = {}) {
  const selected = new Set((Array.isArray(alreadySelected) ? alreadySelected : []).map(String));
  const empties = grid.order.filter(k => grid.tiles[k].owner === 0 && !selected.has(k));
  if (!empties.length) return { keys: [], isolated: false };
  const own = getTeamTiles(grid, teamId);
  let keys;
  if (mode === 'jump5') {
    const dist = Number.isFinite(Number(jumpDist)) ? Number(jumpDist) : JUMP_DIST;
    keys = empties.filter(k => own.some(t => hexDistance(t, grid.tiles[k]) <= dist));
  } else {
    const src = new Set(own.map(t => t.key));
    for (const k of selected) if (grid.tiles[k]) src.add(k);      // 먼저 고른 칸도 내 땅처럼 (연속 확장)
    keys = empties.filter(k => neighborKeys(grid.tiles[k]).some(n => src.has(n)));
  }
  if (!keys.length) return { keys: empties, isolated: true };
  return { keys, isolated: false };
}

// 모둠이 낸 선택(picks)을 엄격하게 검사
//  · 반환: { ok, error?, code?, picks, maxPicks, isolated }
//  · allowPartial: true면 maxPicks보다 적게 골라도 통과 (서버 자동 배정 등)
function validateTeamPicks(grid, teamId, picks, { picksNeeded = 1, mode = 'adjacent', jumpDist = JUMP_DIST, allowPartial = false } = {}) {
  const need = Math.max(1, Math.floor(Number(picksNeeded) || 1));
  const emptyCount = getEmptyKeys(grid).length;
  const maxPicks = Math.min(need, emptyCount);
  const fail = (code, error) => ({ ok: false, code, error, picks: [], maxPicks, isolated: false });
  if (!Array.isArray(picks)) return fail('format', '고른 칸 정보가 올바르지 않아요.');
  if (picks.some(k => typeof k !== 'string')) return fail('format', '고른 칸 정보가 올바르지 않아요.');
  const list = picks.slice();
  if (list.length > maxPicks) return fail('tooMany', `${maxPicks}칸까지만 고를 수 있어요.`);
  if (!allowPartial && list.length < maxPicks) return fail('tooFew', `${maxPicks}칸을 골라 주세요.`);
  if (new Set(list).size !== list.length) return fail('duplicate', '같은 칸을 두 번 고를 수 없어요.');
  let isolated = false;
  for (let i = 0; i < list.length; i++) {
    const tile = grid.tiles[list[i]];
    if (!tile) return fail('notFound', '맵에 없는 칸이에요.');
    if (tile.owner !== 0) return fail('taken', '이미 점령된 칸은 고를 수 없어요.');
    const c = getClaimableKeys(grid, teamId, { mode, alreadySelected: list.slice(0, i), jumpDist });
    if (!c.keys.includes(list[i])) {
      return fail('notClaimable', mode === 'jump5' ? `내 땅에서 ${jumpDist}칸 이내의 빈 칸만 고를 수 있어요.` : '내 땅과 붙어 있는 빈 칸만 고를 수 있어요.');
    }
    if (c.isolated) isolated = true;
  }
  return { ok: true, picks: list, maxPicks, isolated };
}

// 시간이 끝났는데 칸을 못 고른 모둠에게 서버가 대신 골라 줌 (2점 칸은 숨겨져 있으므로 랜덤)
//  · 맵을 바꾸지 않고 키 배열만 돌려줌 → resolveClaims에 그대로 넣으면 돼요
function autoPicks(grid, teamId, { count = 1, mode = 'adjacent', jumpDist = JUMP_DIST, alreadySelected = [], rng, preferGold = false } = {}) {
  const rand = safeRng(rng), chosen = [];
  const n = Math.max(0, Math.floor(Number(count) || 0));
  for (let i = 0; i < n; i++) {
    const c = getClaimableKeys(grid, teamId, { mode, alreadySelected: [...alreadySelected, ...chosen], jumpDist });
    if (!c.keys.length) break;
    const golds = preferGold ? c.keys.filter(k => grid.tiles[k].gold) : [];
    const pool = golds.length ? golds : c.keys;
    chosen.push(pool[Math.floor(rand() * pool.length)]);
  }
  return chosen;
}

// ---------- 점령 판정 ----------
// submissions: [{ teamId, solvedAt, solveSeq, picks: string[], mode, picksNeeded }]
//  · 문제를 먼저 푼 모둠(solvedAt 오름차순, 같으면 solveSeq 오름차순)부터 차례로 점령
//  · 이미 주인이 있는 칸(owner !== 0)은 절대 덮어쓰지 않음 → 충돌로 기록하고 남은 선택 수 +1
//  · 2칸 선택 중 1번째 칸을 놓쳐도 2번째 칸은 (고를 때 유효했으므로) 그대로 점령 인정
//  · grid를 직접 바꿔요 (owner, claimedRound)
function resolveClaims(grid, round, submissions) {
  const num = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : Infinity);
  const subs = (Array.isArray(submissions) ? submissions : [])
    .filter(s => s && Number.isInteger(s.teamId) && s.teamId >= 1 && s.teamId <= MAX_TEAMS)
    .map((s, idx) => ({ s, idx }))
    .sort((a, b) => (num(a.s.solvedAt) - num(b.s.solvedAt)) || (num(a.s.solveSeq) - num(b.s.solveSeq)) || (a.idx - b.idx));

  const claimed = [], conflicts = [], invalid = [], pending = [];
  const rnd = Number(round) || 0;
  for (const { s } of subs) {
    const picks = [...new Set((Array.isArray(s.picks) ? s.picks : []).filter(k => typeof k === 'string'))];
    let remaining = 0;
    for (const key of picks) {
      const tile = grid.tiles[key];
      if (!tile) { invalid.push({ teamId: s.teamId, key }); remaining++; continue; }
      if (tile.owner === 0) {
        tile.owner = s.teamId;
        tile.claimedRound = rnd;
        claimed.push({ teamId: s.teamId, key, gold: !!tile.gold });
      } else {
        if (tile.owner !== s.teamId) conflicts.push({ teamId: s.teamId, key, winnerTeamId: tile.owner });
        else invalid.push({ teamId: s.teamId, key });
        remaining++;
      }
    }
    // 고른 칸 수가 모자라면(미제출 등) 그만큼도 다시 골라야 함
    const need = Math.floor(Number(s.picksNeeded) || 0);
    if (need > picks.length) remaining += need - picks.length;
    if (remaining > 0) pending.push({ teamId: s.teamId, remainingPicks: remaining, mode: s.mode === 'jump5' ? 'jump5' : 'adjacent' });
  }
  // 빈 칸이 남아 있을 때만 재선택 (남은 빈 칸 수를 넘지 않게)
  const emptyLeft = getEmptyKeys(grid).length;
  const needRepick = emptyLeft > 0
    ? pending.map(p => ({ ...p, remainingPicks: Math.min(p.remainingPicks, emptyLeft) }))
    : [];
  return { claimed, conflicts, needRepick, invalid, order: subs.map(x => x.s.teamId), emptyLeft };
}

// ---------- 점수 ----------
// 일반 칸 1점, 황금 칸 2점 (시작 칸은 일반 칸 1점)
// 순위: 점수 → 황금 칸 수 → 일반 칸 수 → 모둠 번호 순. 점수·황금·일반이 모두 같으면 같은 등수
function computeScores(grid, teamCount) {
  const n = clampTeamCount(teamCount === undefined ? grid.teamCount : teamCount);
  const teams = [];
  for (let id = 1; id <= n; id++) teams.push({ teamId: id, tiles: 0, goldTiles: 0, normalTiles: 0, score: 0 });
  let empty = 0;
  for (const k of grid.order) {
    const t = grid.tiles[k];
    if (t.owner === 0) { empty++; continue; }
    const s = teams[t.owner - 1];
    if (!s) continue;
    s.tiles++;
    if (t.gold) s.goldTiles++; else s.normalTiles++;
  }
  for (const s of teams) s.score = s.normalTiles + s.goldTiles * 2;
  const ranking = teams.map(s => ({ ...s })).sort((a, b) =>
    (b.score - a.score) || (b.goldTiles - a.goldTiles) || (b.normalTiles - a.normalTiles) || (a.teamId - b.teamId));
  ranking.forEach((s, i) => {
    const prev = ranking[i - 1];
    s.rank = prev && prev.score === s.score && prev.goldTiles === s.goldTiles && prev.normalTiles === s.normalTiles ? prev.rank : i + 1;
  });
  return { teams, ranking, emptyTiles: empty, totalTiles: grid.order.length };
}

// ---------- 화면 전송 · 백업 ----------
// 화면에 보낼 맵 — 2점(황금) 칸은 '뒤집힌 카드'처럼 숨김
//  · 아직 아무도 점령하지 않은 칸은 gold를 항상 false로 보내요 (개발자 도구로도 못 엿봐요)
//  · 점령된 칸만 진짜 값을 보내고, 게임이 끝나면(revealAll) 남은 2점 칸도 공개해요
function publicGrid(grid, { revealAll = false } = {}) {
  return {
    radius: grid.radius, teamCount: grid.teamCount, totalRounds: grid.totalRounds,
    tiles: grid.order.map(k => {
      const t = grid.tiles[k];
      const gold = (revealAll || t.owner > 0) ? !!t.gold : false;
      return { key: t.key, q: t.q, r: t.r, owner: t.owner, gold, isStart: t.isStart, claimedRound: t.claimedRound };
    }),
  };
}
// 백업용은 숨김 없이 전부 저장
const serializeGrid = grid => JSON.parse(JSON.stringify({ ...publicGrid(grid, { revealAll: true }), starts: grid.starts }));

// 백업 JSON → 맵 복원 (모양·값을 꼼꼼히 검사, 이상하면 null)
function restoreGrid(data) {
  try {
    if (!data || typeof data !== 'object') return null;
    const R = Number(data.radius), tc = Number(data.teamCount);
    if (![4, 5, 6].includes(R) || !Number.isInteger(tc) || tc < MIN_TEAMS || tc > MAX_TEAMS) return null;
    if (!Array.isArray(data.tiles) || data.tiles.length !== tileCountOf(R)) return null;
    const tiles = {}, order = [];
    for (const { q, r } of hexCoords(R)) {
      const key = keyOf(q, r);
      tiles[key] = { key, q, r, owner: 0, gold: false, isStart: false, claimedRound: 0 };
      order.push(key);
    }
    for (const t of data.tiles) {
      const key = t && keyOf(Number(t.q), Number(t.r));
      if (!key || !tiles[key]) return null;
      const owner = Number(t.owner);
      if (!Number.isInteger(owner) || owner < 0 || owner > tc) return null;
      const cr = Number(t.claimedRound) || 0;
      Object.assign(tiles[key], { owner, gold: !!t.gold, isStart: !!t.isStart, claimedRound: Number.isInteger(cr) && cr >= 0 ? cr : 0 });
    }
    const starts = {};
    for (const k of order) if (tiles[k].isStart && tiles[k].owner) starts[tiles[k].owner] = k;
    return {
      radius: R, teamCount: tc, totalRounds: Number(data.totalRounds) || 15, tileCount: order.length,
      tiles, order, starts, goldKeys: order.filter(k => tiles[k].gold),
    };
  } catch (e) {
    return null;
  }
}

module.exports = {
  DIRECTIONS, START_CORNERS, MIN_TEAMS, MAX_TEAMS, JUMP_DIST,
  keyOf, parseKey, hexDistance, neighborKeys, hexCoords, tileCountOf,
  clampTeamCount, chooseRadius, createGrid,
  getEmptyKeys, getTeamTiles, getClaimableKeys, validateTeamPicks, autoPicks,
  resolveClaims, computeScores,
  publicGrid, serializeGrid, restoreGrid,
};
