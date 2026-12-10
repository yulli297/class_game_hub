'use strict';
// =============================================================
//  수학 땅 따먹기 — 자동화 검증 스위트
//  실행: node hexmath/test_hexmath.js   (성공 exit 0 / 실패 exit 1)
//  · 새 npm 패키지 없이 Node 내장 모듈 + express만 사용해요.
//  · Socket.IO는 메모리 안의 가짜(Mock) 네임스페이스로 대신해요.
// =============================================================
const assert = require('assert');
const http = require('http');

// 테스트 환경: 교사 비밀번호 사용, 정답 디버그 끔 (mount 전에 정해야 해요)
process.env.TEACHER_PASSWORD = 'hex-test-pw';
delete process.env.DEBUG_ANSWERS;

const express = require('express');
const hexGrid = require('./hexGrid');
const lessons = require('./lessons');
const bonus = require('./bonusProblems');
const mount = require('./app');

/* ---------- 작은 테스트 도구 ---------- */
let passed = 0, failed = 0;
const failures = [];
let aborted = '';   // 통합 테스트에서 앞 단계가 실패하면 뒤 단계는 건너뛰어요
function section(title) { console.log(`\n■ ${title}`); }
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✔ ${name}`); }
  catch (e) { failed++; failures.push(name); console.log(`  ✘ ${name}\n      ${(e && e.stack ? e.stack : String(e)).split('\n').slice(0, 4).join('\n      ')}`); }
}
async function step(name, fn) {
  if (aborted) { failed++; failures.push(name + ' (건너뜀)'); console.log(`  - ${name} (앞 단계 실패로 건너뜀: ${aborted})`); return; }
  const before = failed;
  await test(name, fn);
  if (failed > before) aborted = name;
}
const sleep = ms => new Promise(res => setTimeout(res, ms));
async function waitFor(pred, ms = 2000, what = '조건') {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (pred()) return; await sleep(5); }
  throw new Error(`시간 안에 ${what}이(가) 충족되지 않았어요.`);
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const setEq = (a, b) => a.length === b.length && [...a].every(x => b.includes(x));

/* ---------- 정답·오답 글자 만들기 ---------- */
const SECRET_KEYS = ['answer', 'answer100', 'frac', 'meta', 'answerSymbol', 'acceptTexts', 'answerLabel', 'debugAnswer'];
function findKeys(obj, keys, path = '$', out = []) {
  if (obj && typeof obj === 'object') {
    for (const k of Object.keys(obj)) {
      if (keys.includes(k)) out.push(`${path}.${k}`);
      findKeys(obj[k], keys, `${path}.${k}`, out);
    }
  }
  return out;
}
function assertNoSecrets(obj, where) {
  const found = findKeys(obj, SECRET_KEYS);
  assert.deepStrictEqual(found, [], `${where}: 정답 비밀 필드가 노출됐어요 → ${found.join(', ')}`);
}
function fmt100(a) {
  let s = String(Math.floor(a / 100));
  const f = a % 100;
  if (f) s += '.' + String(f).padStart(2, '0').replace(/0$/, '');
  return s;
}
function fracText(n, d) {
  if (d === 1) return String(n);
  if (n > d) return `${Math.floor(n / d)} ${n % d}/${d}`;
  return `${n}/${d}`;
}
function unreducedText(n, d) {
  if (n > d) return `${Math.floor(n / d)} ${2 * (n % d)}/${2 * d}`;
  return `${2 * n}/${2 * d}`;
}
function correctText(p) {
  if (p.inputType === 'symbol') return p.answerSymbol;
  if (p.inputType === 'frac') return fracText(p.frac.n, p.frac.d);
  return fmt100(p.answer100);
}
function wrongText(p) {
  if (p.inputType === 'symbol') {
    const cnt = p.choices.length, idx = lessons.SYMBOLS.indexOf(p.answerSymbol);
    return lessons.SYMBOLS[(idx + 1) % cnt];
  }
  if (p.inputType === 'frac') return fracText(p.frac.n + p.frac.d, p.frac.d);
  return fmt100(p.answer100 + 100);
}
const INPUT_TYPES = ['number', 'frac', 'symbol', 'name'];

// 문제 1개 공통 검사 (차시·보너스 공용)
function checkProblem(p, pub, where) {
  assert.ok(p, `${where}: 문제가 없어요`);
  assert.ok(INPUT_TYPES.includes(p.inputType), `${where}: 단답형 입력 종류가 아니에요 (${p.inputType})`);
  assert.ok(!Array.isArray(p.options) || !p.options.length, `${where}: 클릭형 보기(options)가 남아 있어요`);
  assert.strictEqual(pub.options, null, `${where}: 공개 문제에 options가 있어요`);
  assert.strictEqual(pub.inputType, p.inputType, `${where}: 공개 문제의 입력 종류가 달라요`);
  assertNoSecrets(pub, where);
  assert.ok(typeof pub.text === 'string' && pub.text.length > 0, `${where}: 문제 글이 비었어요`);
  // 정답 통과 · 오답 거부
  const ok = correctText(p), bad = wrongText(p);
  assert.strictEqual(lessons.checkAnswer(p, ok), true, `${where}: 정답 「${ok}」이 통과하지 못했어요`);
  assert.strictEqual(lessons.checkAnswer(p, bad), false, `${where}: 오답 「${bad}」이 통과했어요`);
  assert.strictEqual(lessons.checkAnswer(p, ''), false, `${where}: 빈 답이 통과했어요`);
  if (p.inputType === 'symbol') {
    assert.ok(Array.isArray(pub.choices) && pub.choices.length >= 2 && pub.choices.length <= 4, `${where}: 기호 카드 수가 이상해요`);
    assert.strictEqual(lessons.checkAnswer(p, ` ( ${p.answerSymbol} ) `), true, `${where}: 괄호·공백이 있는 기호 정답이 통과하지 못했어요`);
    if (p.acceptsName) assert.strictEqual(lessons.checkAnswer(p, p.acceptTexts[0]), true, `${where}: 이름으로 쓴 정답이 통과하지 못했어요`);
  } else if (p.inputType === 'frac') {
    const un = unreducedText(p.frac.n, p.frac.d);
    assert.strictEqual(lessons.isUnreducedFraction(p, un), true, `${where}: 약분 안 한 분수 「${un}」을 알아채지 못했어요`);
    assert.strictEqual(lessons.checkAnswer(p, un), false, `${where}: 약분 안 한 분수 「${un}」이 정답 처리됐어요`);
    assert.ok(p.frac.d > 1, `${where}: 분모가 1인 분수는 숫자 입력이어야 해요`);
  } else {
    const tz = ok.includes('.') ? ok + '0' : ok + '.00';
    assert.strictEqual(lessons.checkAnswer(p, tz), true, `${where}: 끝자리 0을 붙인 정답 「${tz}」이 통과하지 못했어요`);
    const unit = String(p.unit || '').normalize('NFKC');
    if (unit && /^[a-zA-Z가-힣%°23]+$/.test(unit)) {
      assert.strictEqual(lessons.checkAnswer(p, `${ok} ${p.unit}`), true, `${where}: 단위를 붙인 정답 「${ok} ${p.unit}」이 통과하지 못했어요`);
    }
  }
}

/* =============================================================
 * 1. 육각 맵 엔진
 * ============================================================= */
async function testHexGrid() {
  section('1. 육각 맵 엔진 (hexGrid.js)');

  await test('2~6모둠 × 10/15/20라운드 맵 생성: 반경 · 시작 거점 대칭 · 황금 타일 위치', () => {
    for (let tc = 2; tc <= 6; tc++) {
      for (const rounds of [10, 15, 20]) {
        for (let seed = 1; seed <= 3; seed++) {
          const where = `${tc}모둠 ${rounds}라운드 seed${seed}`;
          const g = hexGrid.createGrid({ teamCount: tc, totalRounds: rounds, rng: mulberry32(seed * 100 + tc * 10 + rounds) });
          const wantR = (tc <= 3 || rounds <= 10) ? 4 : (tc >= 5 && rounds >= 20) ? 6 : 5;
          assert.strictEqual(g.radius, wantR, `${where}: 반경`);
          assert.strictEqual(g.tileCount, 3 * wantR * (wantR + 1) + 1, `${where}: 칸 수`);
          assert.strictEqual(g.order.length, g.tileCount, `${where}: order 길이`);
          // 시작 거점
          const startKeys = Object.values(g.starts);
          assert.strictEqual(startKeys.length, tc, `${where}: 시작 거점 수`);
          assert.strictEqual(new Set(startKeys).size, tc, `${where}: 시작 거점이 겹쳐요`);
          let sq = 0, sr = 0;
          for (let t = 1; t <= tc; t++) {
            const tile = g.tiles[g.starts[t]];
            assert.ok(tile && tile.isStart && tile.owner === t && !tile.gold, `${where}: ${t}모둠 시작 칸`);
            assert.strictEqual(hexGrid.hexDistance(tile, { q: 0, r: 0 }), wantR, `${where}: 시작 칸이 외곽 꼭짓점이 아니에요`);
            sq += tile.q; sr += tile.r;
          }
          if ([2, 3, 4, 6].includes(tc)) assert.ok(sq === 0 && sr === 0, `${where}: 시작 거점이 중심 대칭이 아니에요`);
          // 시작 거점끼리의 거리가 모두 R 이상 (서로 멀리)
          for (let i = 0; i < startKeys.length; i++) for (let j = i + 1; j < startKeys.length; j++) {
            assert.ok(hexGrid.hexDistance(startKeys[i], startKeys[j]) >= wantR, `${where}: 시작 거점이 너무 가까워요`);
          }
          // 황금 타일
          assert.ok(g.goldKeys.length > 0, `${where}: 황금 타일이 없어요`);
          assert.strictEqual(g.order.filter(k => g.tiles[k].gold).length, g.goldKeys.length, `${where}: 황금 타일 수 불일치`);
          for (const k of g.goldKeys) {
            const tile = g.tiles[k];
            assert.ok(tile.gold && !tile.isStart && tile.owner === 0, `${where}: 황금 타일 ${k} 상태`);
            for (const s of startKeys) assert.ok(hexGrid.hexDistance(s, k) > 1, `${where}: 황금 타일 ${k}가 시작 거점 ${s}와 너무 가까워요`);
          }
        }
      }
    }
  });

  const freshGrid = () => hexGrid.createGrid({ teamCount: 2, totalRounds: 10, rng: mulberry32(7) });   // R=4, 1모둠 (4,0), 2모둠 (-4,0)

  await test('getClaimableKeys: 일반 1칸 인접 선택', () => {
    const g = freshGrid();
    assert.strictEqual(g.starts[1], '4,0');
    const c = hexGrid.getClaimableKeys(g, 1);
    assert.strictEqual(c.isolated, false);
    assert.ok(setEq(c.keys, ['4,-1', '3,0', '3,1']), `인접 빈 칸이 달라요: ${c.keys}`);
    assert.ok(hexGrid.validateTeamPicks(g, 1, ['3,0']).ok);
    const far = hexGrid.validateTeamPicks(g, 1, ['1,0']);
    assert.ok(!far.ok && far.code === 'notClaimable');
  });

  await test('getClaimableKeys: 2칸 연속 확장 (1번째 칸 옆 빈 칸 허용)', () => {
    const g = freshGrid();
    const c = hexGrid.getClaimableKeys(g, 1, { alreadySelected: ['3,0'] });
    assert.ok(c.keys.includes('2,0') && c.keys.includes('2,1'), '1번째 칸 옆 칸이 허용되지 않아요');
    assert.ok(!c.keys.includes('3,0'), '이미 고른 칸이 다시 나와요');
    assert.ok(hexGrid.validateTeamPicks(g, 1, ['3,0', '2,0'], { picksNeeded: 2 }).ok, '연속 확장 2칸이 거부됐어요');
    assert.strictEqual(hexGrid.validateTeamPicks(g, 1, ['3,0', '1,0'], { picksNeeded: 2 }).code, 'notClaimable');
    assert.strictEqual(hexGrid.validateTeamPicks(g, 1, ['2,0', '3,0'], { picksNeeded: 2 }).code, 'notClaimable', '순서가 바뀐 연속 선택은 거부돼야 해요');
    assert.strictEqual(hexGrid.validateTeamPicks(g, 1, ['3,0'], { picksNeeded: 2 }).code, 'tooFew');
    assert.strictEqual(hexGrid.validateTeamPicks(g, 1, ['3,0', '3,0'], { picksNeeded: 2 }).code, 'duplicate');
  });

  await test('getClaimableKeys: jump5 원격 점프 (거리 ≤ 5 허용, > 5 불가)', () => {
    const g = freshGrid();
    const c = hexGrid.getClaimableKeys(g, 1, { mode: 'jump5' });
    const empties = hexGrid.getEmptyKeys(g);
    const want = empties.filter(k => hexGrid.hexDistance('4,0', k) <= 5);
    assert.ok(setEq(c.keys, want), 'jump5 후보 칸이 거리 5 이내 빈 칸과 달라요');
    assert.ok(c.keys.includes('-1,0'), '거리 5 칸이 빠졌어요');
    assert.ok(!c.keys.includes('-3,0'), '거리 7 칸이 들어 있어요');
    assert.ok(hexGrid.validateTeamPicks(g, 1, ['-1,0'], { mode: 'jump5' }).ok, '거리 5 칸이 거부됐어요');
    assert.strictEqual(hexGrid.validateTeamPicks(g, 1, ['-2,0'], { mode: 'jump5' }).code, 'notClaimable', '거리 6 칸이 허용됐어요');
    assert.strictEqual(hexGrid.validateTeamPicks(g, 1, ['-1,0']).code, 'notClaimable', '일반 모드에서 먼 칸이 허용됐어요');
  });

  await test('고립 구제: 주변이 모두 막히면 전체 빈 칸 허용 + isolated: true', () => {
    const g = freshGrid();
    for (const k of ['4,-1', '3,0', '3,1']) g.tiles[k].owner = 2;
    const c = hexGrid.getClaimableKeys(g, 1);
    assert.strictEqual(c.isolated, true);
    assert.ok(setEq(c.keys, hexGrid.getEmptyKeys(g)), '고립 시 모든 빈 칸이 허용되지 않아요');
    const v = hexGrid.validateTeamPicks(g, 1, ['-1,2']);
    assert.ok(v.ok && v.isolated, '고립 구제 선택이 거부됐어요');
    const auto = hexGrid.autoPicks(g, 1, { count: 1 });
    assert.strictEqual(auto.length, 1);
    assert.strictEqual(g.tiles[auto[0]].owner, 0);
  });

  await test('resolveClaims: 서로 다른 칸은 모두 점령', () => {
    const g = freshGrid();
    const res = hexGrid.resolveClaims(g, 3, [
      { teamId: 1, solvedAt: 100, solveSeq: 1, picks: ['3,0'], picksNeeded: 1 },
      { teamId: 2, solvedAt: 200, solveSeq: 2, picks: ['-3,0'], picksNeeded: 1 },
    ]);
    assert.strictEqual(res.claimed.length, 2);
    assert.strictEqual(res.conflicts.length, 0);
    assert.strictEqual(res.needRepick.length, 0);
    assert.ok(g.tiles['3,0'].owner === 1 && g.tiles['3,0'].claimedRound === 3);
    assert.ok(g.tiles['-3,0'].owner === 2);
  });

  await test('resolveClaims: 동시 충돌 — solvedAt 빠른 모둠 우선, 밀린 모둠은 conflicts/needRepick', () => {
    const g = hexGrid.createGrid({ teamCount: 3, totalRounds: 10, rng: mulberry32(11) });
    const res = hexGrid.resolveClaims(g, 1, [
      { teamId: 1, solvedAt: 500, solveSeq: 2, picks: ['0,0'], picksNeeded: 1 },
      { teamId: 2, solvedAt: 300, solveSeq: 1, picks: ['0,0'], picksNeeded: 1 },
    ]);
    assert.strictEqual(g.tiles['0,0'].owner, 2, '먼저 푼 2모둠이 가져가야 해요');
    assert.deepStrictEqual(res.conflicts, [{ teamId: 1, key: '0,0', winnerTeamId: 2 }]);
    assert.deepStrictEqual(res.needRepick.map(p => [p.teamId, p.remainingPicks]), [[1, 1]]);
    assert.deepStrictEqual(res.order, [2, 1]);
  });

  await test('resolveClaims: 같은 ms면 solveSeq가 작은 모둠 우선', () => {
    const g = hexGrid.createGrid({ teamCount: 3, totalRounds: 10, rng: mulberry32(12) });
    const res = hexGrid.resolveClaims(g, 1, [
      { teamId: 3, solvedAt: 1000, solveSeq: 9, picks: ['0,0'], picksNeeded: 1 },
      { teamId: 1, solvedAt: 1000, solveSeq: 4, picks: ['0,0'], picksNeeded: 1 },
    ]);
    assert.strictEqual(g.tiles['0,0'].owner, 1);
    assert.deepStrictEqual(res.conflicts, [{ teamId: 3, key: '0,0', winnerTeamId: 1 }]);
  });

  await test('resolveClaims: 3모둠이 같은 칸 → 1모둠만 점령, 2모둠 모두 conflicts', () => {
    const g = hexGrid.createGrid({ teamCount: 3, totalRounds: 10, rng: mulberry32(13) });
    const res = hexGrid.resolveClaims(g, 2, [
      { teamId: 1, solvedAt: 30, solveSeq: 3, picks: ['0,0'], picksNeeded: 1 },
      { teamId: 2, solvedAt: 20, solveSeq: 2, picks: ['0,0'], picksNeeded: 1 },
      { teamId: 3, solvedAt: 10, solveSeq: 1, picks: ['0,0'], picksNeeded: 1 },
    ]);
    assert.strictEqual(g.tiles['0,0'].owner, 3);
    assert.strictEqual(res.claimed.length, 1);
    assert.ok(setEq(res.conflicts.map(c => c.teamId), [1, 2]));
    assert.ok(res.conflicts.every(c => c.winnerTeamId === 3 && c.key === '0,0'));
    assert.ok(setEq(res.needRepick.map(p => p.teamId), [1, 2]));
  });

  await test('resolveClaims: 이미 점령된 칸(상대 땅·자기 땅)은 절대 바뀌지 않음', () => {
    const g = hexGrid.createGrid({ teamCount: 3, totalRounds: 10, rng: mulberry32(14) });
    const enemy = g.starts[3], mine = g.starts[1];
    const res = hexGrid.resolveClaims(g, 4, [
      { teamId: 1, solvedAt: 1, solveSeq: 1, picks: [enemy], picksNeeded: 1 },
      { teamId: 2, solvedAt: 2, solveSeq: 2, picks: [mine], picksNeeded: 1 },
      { teamId: 1, solvedAt: 3, solveSeq: 3, picks: [mine], picksNeeded: 1 },
    ]);
    assert.strictEqual(g.tiles[enemy].owner, 3, '상대 땅을 빼앗았어요');
    assert.strictEqual(g.tiles[mine].owner, 1, '1모둠 땅을 빼앗았어요');
    assert.strictEqual(g.tiles[enemy].claimedRound, 0);
    assert.strictEqual(res.claimed.length, 0);
    assert.ok(res.conflicts.some(c => c.teamId === 1 && c.key === enemy && c.winnerTeamId === 3));
    assert.ok(res.conflicts.some(c => c.teamId === 2 && c.key === mine && c.winnerTeamId === 1));
    assert.ok(res.invalid.some(c => c.teamId === 1 && c.key === mine), '자기 땅 재선택은 invalid로 기록돼야 해요');
  });

  await test('computeScores: 일반 1점 · 황금 2점 · 순위', () => {
    const g = hexGrid.createGrid({ teamCount: 2, totalRounds: 10, rng: mulberry32(15) });
    const gold = g.goldKeys[0];
    g.tiles[gold].owner = 2;
    const sc = hexGrid.computeScores(g);
    const t1 = sc.teams.find(s => s.teamId === 1), t2 = sc.teams.find(s => s.teamId === 2);
    assert.deepStrictEqual([t1.score, t1.normalTiles, t1.goldTiles], [1, 1, 0]);
    assert.deepStrictEqual([t2.score, t2.normalTiles, t2.goldTiles], [3, 1, 1]);
    assert.strictEqual(sc.ranking[0].teamId, 2);
    assert.strictEqual(sc.emptyTiles + 3, sc.totalTiles);
  });

  await test('serializeGrid → restoreGrid 왕복', () => {
    const g = hexGrid.createGrid({ teamCount: 4, totalRounds: 15, rng: mulberry32(16) });
    g.tiles['0,0'].owner = 2; g.tiles['0,0'].claimedRound = 5;
    const back = hexGrid.restoreGrid(hexGrid.serializeGrid(g));
    assert.ok(back);
    assert.deepStrictEqual(hexGrid.publicGrid(back), hexGrid.publicGrid(g));
    assert.deepStrictEqual(back.starts, g.starts);
    assert.strictEqual(hexGrid.restoreGrid({ radius: 9 }), null);
  });
}

/* =============================================================
 * 2. 84개 차시 문제 전수 검증
 * ============================================================= */
async function testLessons() {
  section('2. 6학년 1·2학기 84개 차시 문제 & 채점 (lessons.js)');

  await test('getCatalog(): 2학기 × 6단원 × 7차시 = 84차시', () => {
    const cat = lessons.getCatalog();
    assert.strictEqual(cat.length, 2);
    let total = 0;
    const ids = new Set();
    for (const sem of cat) {
      assert.strictEqual(sem.units.length, 6, `${sem.label} 단원 수`);
      for (const u of sem.units) {
        assert.strictEqual(u.lessons.length, 7, `${u.label} 차시 수`);
        u.lessons.forEach((L, i) => { assert.strictEqual(L.no, i + 1); ids.add(L.id); total++; });
      }
    }
    assert.strictEqual(total, 84);
    assert.strictEqual(ids.size, 84, '차시 ID가 겹쳐요');
    assert.strictEqual(lessons.LESSON_CATALOG.length, 84);
    assert.strictEqual(lessons.validLessonIds(['g6s1u1']).length, 7, '단원 ID → 7차시 펼치기');
    assert.deepStrictEqual(lessons.validLessonIds(['없는차시', 123]), []);
  });

  const PER_LESSON = 4;
  const typeCount = { number: 0, frac: 0, symbol: 0, name: 0 };
  const bad = [];
  await test(`84개 차시 × ${PER_LESSON}문제 생성 · 정답 비노출 · 단답형 · 자가채점`, () => {
    for (const L of lessons.LESSON_CATALOG) {
      for (let i = 0; i < PER_LESSON; i++) {
        const where = `${L.id} (${L.label}) #${i + 1}`;
        try {
          const p = lessons.makeLessonProblem(L.id);
          assert.strictEqual(p.lessonId, L.id, `${where}: 차시 ID`);
          assert.strictEqual(p.isBonus, false);
          checkProblem(p, lessons.publicProblem(p), where);
          typeCount[p.inputType]++;
          assert.ok(lessons.formatAnswer(p).length > 0, `${where}: 정답 표시 글자가 비었어요`);
        } catch (e) { bad.push(e.message); }
      }
    }
    assert.deepStrictEqual(bad.slice(0, 10), [], `실패 ${bad.length}건`);
    console.log(`      (입력 종류: 숫자 ${typeCount.number} · 분수 ${typeCount.frac} · 기호 ${typeCount.symbol})`);
  });

  await test('모둠별 셔플 주머니: 선택한 차시 안에서만 출제', () => {
    const ids = lessons.validLessonIds(['g6s1u4:toPct', 'g6s2u5']);
    const state = {};
    for (let i = 0; i < 20; i++) {
      const p = lessons.nextProblemForTeam(state, ids);
      assert.ok(ids.includes(p.lessonId), `범위 밖 차시 ${p.lessonId}`);
    }
    assert.strictEqual(lessons.nextProblemForTeam({}, []), null);
  });

  await test('원의 넓이 단원: 숫자 정답이 한 값으로 고정되지 않음', () => {
    for (const L of lessons.UNIT_LESSONS.g6s2u5) {
      const answers = new Set();
      let numeric = 0;
      for (let i = 0; i < 20; i++) {
        const p = lessons.makeLessonProblem(L.id);
        if (p.inputType === 'symbol') continue;
        numeric++;
        answers.add(p.inputType === 'frac' ? `${p.frac.n}/${p.frac.d}` : p.answer100);
      }
      if (numeric >= 10) assert.ok(answers.size >= 2, `${L.id}: 정답이 항상 같아요 (${[...answers]})`);
    }
  });

  await test('채점 경계: 소수·반올림·쉼표·단위', () => {
    const mk = a => lessons.attachAnswer({}, { answer100: a });
    const p314 = mk(314), p310 = mk(310), pBig = mk(123400), p0 = mk(5);
    assert.ok(lessons.checkAnswer(p314, '3.14'));
    assert.ok(lessons.checkAnswer(p314, '3.140'));
    assert.ok(lessons.checkAnswer(p314, ' 3.14 cm² '));
    assert.ok(lessons.checkAnswer(p314, '3,14'), '쉼표 소수점');
    assert.ok(!lessons.checkAnswer(p314, '3.145'), '셋째 자리 소수가 통과됐어요');
    assert.ok(!lessons.checkAnswer(p314, '3.1'));
    assert.ok(!lessons.checkAnswer(p314, '3.15'));
    assert.ok(lessons.checkAnswer(p310, '3.1'));
    assert.ok(lessons.checkAnswer(p310, '3.10'));
    assert.ok(!lessons.checkAnswer(p310, '3.13'));
    assert.ok(!lessons.checkAnswer(p310, '3'));
    assert.ok(lessons.checkAnswer(pBig, '1,234'));
    assert.ok(lessons.checkAnswer(pBig, '1234개'));
    assert.ok(lessons.checkAnswer(p0, '0.05'));
    assert.ok(lessons.checkAnswer(p0, '.05'));
    assert.ok(!lessons.checkAnswer(p0, '0.5'));
    assert.ok(!lessons.checkAnswer(p314, '삼점일사'));
    assert.strictEqual(lessons.parseNumber100('abc'), null);
    assert.strictEqual(lessons.parseNumber100('2.50'), 250);
  });

  await test('채점 경계: 기약분수 · 대분수 · 자연수 · 약분 안 한 분수 안내', () => {
    const p73 = lessons.attachAnswer({}, { frac: { n: 7, d: 3 } });
    assert.strictEqual(p73.inputType, 'frac');
    assert.ok(lessons.checkAnswer(p73, '2 1/3'));
    assert.ok(lessons.checkAnswer(p73, '2와 1/3'));
    assert.ok(lessons.checkAnswer(p73, '2 1 / 3'));
    assert.ok(lessons.checkAnswer(p73, p73.answer), "'w|n|d' 키 형식 정답");
    assert.ok(!lessons.checkAnswer(p73, '2 2/3'));
    assert.ok(lessons.isUnreducedFraction(p73, '2 2/6'), '약분 안 한 대분수 안내');
    assert.ok(!lessons.checkAnswer(p73, '2 2/6'));
    assert.ok(!lessons.isUnreducedFraction(p73, '2 1/3'));

    const p34 = lessons.attachAnswer({}, { frac: { n: 6, d: 8 } });   // 3/4로 약분돼 저장
    assert.deepStrictEqual([p34.frac.n, p34.frac.d], [3, 4]);
    assert.ok(lessons.checkAnswer(p34, '3/4'));
    assert.ok(lessons.checkAnswer(p34, '3/4 L'));
    assert.ok(lessons.isUnreducedFraction(p34, '6/8'));
    assert.ok(!lessons.checkAnswer(p34, '6/8'));
    assert.ok(!lessons.checkAnswer(p34, '4/3'));

    const pNat = lessons.attachAnswer({}, { frac: { n: 6, d: 2 } });   // 자연수 3 → 숫자 입력
    assert.strictEqual(pNat.inputType, 'number');
    assert.ok(lessons.checkAnswer(pNat, '3'));
    assert.ok(!lessons.checkAnswer(pNat, '6/2') && !lessons.checkAnswer(pNat, '2'));

    assert.throws(() => lessons.attachAnswer({}, { answer100: 3.5 }), '100배 정수가 아닌 정답은 거부돼야 해요');
  });

  await test('기호 문제: 가·나·다·라 이외 입력은 형식 안내', () => {
    const L = lessons.LESSON_CATALOG.find(x => { const p = lessons.makeLessonProblem(x.id); return p.inputType === 'symbol' && !p.acceptsName; });
    assert.ok(L, '기호형 차시가 없어요');
    let p;
    do { p = lessons.makeLessonProblem(L.id); } while (p.inputType !== 'symbol' || p.acceptsName);
    assert.ok(lessons.answerHint(p, '마').length > 0);
    assert.strictEqual(lessons.answerHint(p, p.answerSymbol), '');
    assert.ok(lessons.formatAnswer(p).startsWith(p.answerSymbol));
  });
}

/* =============================================================
 * 3. 12개 단원 보너스 심화 문제
 * ============================================================= */
const AREA_KINDS = ['circumToArea', 'areaToCircum', 'wireCircleArea', 'radiusChangeArea'];   // 원의 넓이 6차시
const SHAPE_KINDS = ['trackArea', 'leaf', 'rectMinusCircles'];                                // 원의 넓이 7차시
async function testBonus() {
  section('3. 12개 단원 보너스 심화 문제 (bonusProblems.js)');

  await test('보너스 단원 12개, 단원별 2종 이상', () => {
    const units = Object.keys(bonus.BONUS_KINDS);
    assert.strictEqual(units.length, 12);
    assert.ok(setEq(units, Object.keys(lessons.UNIT_LESSONS)), '차시 단원과 보너스 단원이 달라요');
    for (const u of units) assert.ok(bonus.BONUS_KINDS[u].length >= 2, `${u} 보너스 종류 수`);
  });

  const bad = [];
  await test('12개 단원 × 모든 종류 × 3문제: 자가채점 · 오답 거부 · 정답 비노출 · 원주율 3.14 미사용', () => {
    let n = 0;
    for (const [u, kinds] of Object.entries(bonus.BONUS_KINDS)) {
      for (const kind of kinds) {
        for (let i = 0; i < 3; i++) {
          const where = `${u}/${kind} #${i + 1}`;
          try {
            const p = bonus.makeBonusOf(u, kind);
            const pub = bonus.publicBonusProblem(p);
            assert.strictEqual(p.isBonus, true);
            assert.strictEqual(pub.isBonus, true);
            assert.ok(['number', 'frac'].includes(p.inputType), `${where}: 입력 종류 ${p.inputType}`);
            checkProblem(p, pub, where);
            assert.strictEqual(bonus.checkBonusAnswer(p, correctText(p)), true);
            assert.ok(!/3\.14/.test(p.text), `${where}: 원주율 3.14가 들어 있어요`);
            if (/원주율/.test(p.text)) assert.ok(/원주율:\s*(3\.1|3)\s*\)/.test(lessons.plainOf(p.text)), `${where}: 원주율 안내가 3.1/3이 아니에요`);
            n++;
          } catch (e) { bad.push(e.message); }
        }
      }
    }
    assert.deepStrictEqual(bad.slice(0, 10), [], `실패 ${bad.length}건`);
    console.log(`      (보너스 문제 ${n}개 검사)`);
  });

  await test('makeBonusProblem: 단원별 셔플 주머니 (선택 단원만, 단원마다 3문제 이상)', () => {
    for (const u of Object.keys(bonus.BONUS_KINDS)) {
      const st = {};
      for (let i = 0; i < 3; i++) {
        const p = bonus.makeBonusProblem([u + ':x'], st);
        assert.strictEqual(p.unitId, u);
        assert.ok(bonus.checkBonusAnswer(p, correctText(p)) && !bonus.checkBonusAnswer(p, wrongText(p)));
      }
    }
    assert.strictEqual(bonus.validBonusUnits([]).length, 12, '비어 있으면 전 단원');
    const st = {};
    const seen = new Set();
    for (let i = 0; i < 12; i++) seen.add(bonus.makeBonusProblem(['g6s1u1', 'g6s2u5'], st).unitId);
    assert.ok(setEq([...seen], ['g6s1u1', 'g6s2u5']));
  });

  /* ---- 원의 넓이(g6s2u5): 선택한 차시에 맞는 보너스만 ---- */
  const draw = (ids, n, st = {}) => Array.from({ length: n }, () => bonus.makeBonusProblem(ids, st));
  const onlyKinds = (list, kinds, where) => { for (const p of list) assert.ok(p.unitId === 'g6s2u5' && kinds.includes(p.kind), `${where}: 범위 밖 보너스 ${p.unitId}/${p.kind}`); };

  await test('원의 넓이 보너스: 모든 종류가 차시에 연결되고, 1~7차시마다 1종 이상', () => {
    const map = bonus.KIND_LESSONS.g6s2u5, types = lessons.UNIT_LESSONS.g6s2u5.map(L => L.type);
    assert.ok(setEq(Object.keys(map), bonus.BONUS_KINDS.g6s2u5), '차시가 정해지지 않은 종류가 있어요');
    for (const [k, ts] of Object.entries(map)) assert.ok(ts.length && ts.every(t => types.includes(t)), `${k}: 없는 차시 ${ts}`);
    for (const t of types) assert.ok(Object.values(map).some(ts => ts.includes(t)), `${t} 차시 보너스가 없어요`);
    // 단원 ID만 · 모르는 차시 · 표에 없는 단원은 단원 전체
    for (const id of ['g6s2u5', 'g6s2u5:x']) assert.deepStrictEqual(bonus.allowedKindsByUnit([id]), { g6s2u5: [...bonus.BONUS_KINDS.g6s2u5] });
    const other = lessons.UNIT_LESSONS.g6s1u1[0].id;
    assert.deepStrictEqual(bonus.allowedKindsByUnit([other]), { g6s1u1: [...bonus.BONUS_KINDS.g6s1u1] });
  });

  await test('원의 넓이 6차시만 선택: 30회 모두 원의 넓이 구하기 4종 (7차시·둘레 문제 없음)', () => {
    const list = draw(['g6s2u5:area'], 30);
    onlyKinds(list, AREA_KINDS, '6차시');
    assert.strictEqual(new Set(list.map(p => p.kind)).size, 4, '4종이 골고루 나오지 않아요');
    assert.ok(!list.some(p => [...SHAPE_KINDS, 'semiPerimeter', 'trackPerimeter'].includes(p.kind)));
    for (const p of list) assert.ok(!/색칠|반원|직사각형|정사각형|운동장/.test(p.text) && !p.figs.length, `6차시에 복합 도형 문제: ${p.text}`);
  });

  await test('원의 넓이 1~6차시 선택: 40회에 7차시 3종이 나오지 않음', () => {
    const ids = ['pi', 'circum', 'diameter', 'estimate', 'method', 'area'].map(t => 'g6s2u5:' + t);
    const list = draw(ids, 40);
    onlyKinds(list, bonus.BONUS_KINDS.g6s2u5.filter(k => !SHAPE_KINDS.includes(k)), '1~6차시');
    assert.strictEqual(new Set(list.map(p => p.kind)).size, 9, '1~6차시 9종이 골고루 나오지 않아요');
  });

  await test('원의 넓이 7차시만 선택: 20회 모두 여러 가지 원의 넓이 3종 (그림 포함)', () => {
    const list = draw(['g6s2u5:shapes'], 20);
    onlyKinds(list, SHAPE_KINDS, '7차시');
    for (const p of list) assert.ok(p.figs.length === 1 && /^<svg[\s\S]*<\/svg>$/.test(p.figs[0].svg), `${p.kind}: 그림이 없어요`);
  });

  await test('원의 넓이 1차시만 선택: 20회 모두 측정 문제, 정답이 3·3.1·3.14로 고정되지 않음', () => {
    const list = draw(['g6s2u5:pi'], 20);
    onlyKinds(list, ['piMeasure'], '1차시');
    const answers = new Set(list.map(p => p.answer100));
    assert.ok(answers.size >= 3, `정답이 다양하지 않아요 (${[...answers]})`);
    for (const a of [300, 310, 314]) assert.ok(!answers.has(a), `정답 ${a / 100}이 나왔어요`);
    for (const p of list) {   // 문제 글의 숫자로 다시 계산해도 나누어떨어지고 정답과 같아야 해요
      const m = /반지름이 (\d+) cm, 원주가 ([\d.]+) cm/.exec(lessons.plainOf(p.text));
      assert.ok(m, `1차시 문제 글: ${p.text}`);
      assert.strictEqual(Math.round(Number(m[2]) * 100), p.answer100 * 2 * Number(m[1]));
    }
  });

  await test('수업 중 차시를 바꾸면 보너스 주머니가 바로 바뀜', () => {
    const st = {};
    onlyKinds(draw(['g6s2u5:shapes'], 1, st), SHAPE_KINDS, '7차시');
    onlyKinds(draw(['g6s2u5:area'], 8, st), AREA_KINDS, '6차시로 바꾼 뒤');
  });
}

/* =============================================================
 * 4. 서버 HTTP & Socket.IO 통합 테스트
 * ============================================================= */
// ---- 메모리 안의 가짜 Socket.IO 네임스페이스 ----
class MockSocket {
  constructor(nsp, id, label) {
    this.nsp = nsp; this.id = id; this.label = label;
    this.data = {}; this.rooms = new Set(); this.handlers = {}; this.connected = true;
    this.inbox = []; this.last = {}; this.state = null;
  }
  // 서버 쪽 API
  join(ch) {
    this.rooms.add(ch);
    let set = this.nsp.adapter.rooms.get(ch);
    if (!set) this.nsp.adapter.rooms.set(ch, set = new Set());
    set.add(this.id);
  }
  leave(ch) {
    this.rooms.delete(ch);
    const set = this.nsp.adapter.rooms.get(ch);
    if (set) { set.delete(this.id); if (!set.size) this.nsp.adapter.rooms.delete(ch); }
  }
  on(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); }
  emit(ev, data) { this.deliver(ev, data); }   // 서버 → 이 기기
  disconnect() {
    if (!this.connected) return;
    this.connected = false;
    for (const ch of [...this.rooms]) this.leave(ch);
    this.nsp.sockets.delete(this.id);
    for (const fn of this.handlers.disconnect || []) fn('server namespace disconnect');
  }
  // 기기(클라이언트) 쪽 도구
  deliver(ev, data) {
    if (!this.connected) return;
    const v = clone(data);
    this.inbox.push({ ev, data: v });
    this.last[ev] = v;
    if (ev === 'state') this.state = v;
  }
  call(ev, data) {   // 기기 → 서버 (서버 처리는 동기라서 답장을 바로 돌려받아요)
    assert.ok(this.connected, `${this.label}: 연결이 끊긴 기기예요`);
    let ack;
    for (const fn of this.handlers[ev] || []) fn(data === undefined ? {} : clone(data), v => { ack = clone(v); });
    return ack;
  }
  count(ev) { return this.inbox.filter(x => x.ev === ev).length; }
}
class MockNamespace {
  constructor() { this.adapter = { rooms: new Map() }; this.sockets = new Map(); this.listeners = {}; this.seq = 0; }
  on(ev, fn) { this.listeners[ev] = fn; }
  to(ch) {
    return { emit: (ev, data) => {
      const ids = this.adapter.rooms.get(ch);
      if (!ids) return;
      for (const id of [...ids]) { const s = this.sockets.get(id); if (s) s.deliver(ev, data); }
    } };
  }
  connect(label) {
    const sk = new MockSocket(this, `mock-${++this.seq}`, label);
    this.sockets.set(sk.id, sk);
    sk.join(sk.id);
    this.listeners.connection(sk);
    return sk;
  }
}

function httpGet(port, path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body, type: String(res.headers['content-type'] || '') }));
    }).on('error', reject);
  });
}

async function testServer() {
  section('4. 서버 HTTP & Socket.IO 전체 게임 사이클 (app.js)');
  const TEST_CONFIG = { RETRY_COOLDOWN_MS: 60, AUTO_ADVANCE_MS: 20, IDLE_DISCONNECT_MS: 30 * 60 * 1000 };
  const nsp = new MockNamespace();
  const app = express();
  const router = express.Router();
  app.use('/hexmath', router);
  const ctl = mount(router, nsp, TEST_CONFIG);
  const server = http.createServer(app);
  await new Promise(res => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;

  const CODE = 'HXTEST';
  const LESSON_UNITS = ['g6s1u1', 'g6s1u4', 'g6s2u5'];   // 분수 · 백분율 · 원의 넓이 (숫자/분수/기호 섞임)
  const room = () => ctl.rooms.get(CODE);
  const T = {};          // 모둠 기기 1~3
  let teacher = null, display = null;
  const problemOf = t => room().rs.problems[t];
  const submit = (t, text) => T[t].call('student:submitAnswer', { answer: text });
  const withRandom = (v, fn) => { const orig = Math.random; Math.random = () => v; try { return fn(); } finally { Math.random = orig; } };
  const teamView = (client, t) => client.state.teams.find(x => x.id === t);

  function checkTeamStatesSecret(where) {
    for (const t of [1, 2, 3]) {
      assert.ok(T[t].state, `${where}: ${t}모둠이 상태를 못 받았어요`);
      assertNoSecrets(T[t].state, `${where} ${t}모둠 상태`);
    }
    if (display && display.state) { assertNoSecrets(display.state, `${where} 발표 화면`); assert.ok(!('answerKey' in display.state), '발표 화면에 정답표가 있어요'); }
  }

  // 모든 모둠이 정답(또는 지정한 모둠은 2번 오답) → 점령 단계까지
  async function solveRound({ order = [1, 2, 3], wrong = [], rand = {} } = {}) {
    assert.strictEqual(room().phase, 'solve');
    checkTeamStatesSecret(`${room().round}라운드 풀이`);
    const acks = {};
    for (const t of order) {
      const p = problemOf(t);
      if (wrong.includes(t)) {
        const a1 = submit(t, wrongText(p));
        assert.ok(a1.ok && a1.correct === false && a1.final === false, `${t}모둠 1차 오답 응답`);
        await sleep(TEST_CONFIG.RETRY_COOLDOWN_MS + 15);
        const a2 = submit(t, wrongText(p));
        assert.ok(a2.ok && a2.correct === false && a2.final === true, `${t}모둠 2차 오답 응답`);
        acks[t] = a2;
      } else {
        acks[t] = rand[t] !== undefined ? withRandom(rand[t], () => submit(t, correctText(p))) : submit(t, correctText(p));
        assert.ok(acks[t] && acks[t].ok && acks[t].correct === true, `${t}모둠 정답 제출 실패: ${JSON.stringify(acks[t])}`);
      }
      await sleep(3);
    }
    await waitFor(() => room().phase !== 'solve', 2000, '점령 단계 진입');
    return acks;
  }

  // 점령/다시 고르기 단계를 모둠 기기 화면 정보로 끝까지 진행 (서로 다른 칸을 골라 겹치지 않게)
  function pickFor(t, mc, used) {
    const grid = room().grid, picks = [];
    for (let i = 0; i < mc.picksNeeded; i++) {
      const c = hexGrid.getClaimableKeys(grid, t, { mode: mc.mode, alreadySelected: picks });
      const k = c.keys.find(x => !used.has(x));
      if (!k) break;
      picks.push(k); used.add(k);
    }
    return picks;
  }
  function claimAll(preset = {}) {
    for (let guard = 0; guard < 12; guard++) {
      const r = room();
      if (r.phase !== 'claim' && r.phase !== 'repick') return;
      const stepObj = r.rs.step, used = new Set();
      for (const t of stepObj.targets) {
        if (room().rs.step !== stepObj) break;
        const mc = T[t].state.me.claim;
        assert.ok(mc, `${t}모둠 화면에 점령 정보가 없어요`);
        if (mc.submitted) continue;
        const picks = preset[t] && guard === 0 ? preset[t] : pickFor(t, mc, used);
        for (const k of picks) used.add(k);
        const ack = T[t].call('student:submitClaim', { picks });
        assert.ok(ack.ok, `${t}모둠 점령 제출 실패: ${JSON.stringify(ack)}`);
      }
    }
    assert.ok(!['claim', 'repick'].includes(room().phase), '점령 단계가 끝나지 않아요');
  }

  try {
    /* ---- HTTP ---- */
    await step('HTTP: /health · /catalog · /qr · / · /teacher 모두 200', async () => {
      const h = await httpGet(port, '/hexmath/health');
      assert.strictEqual(h.status, 200); assert.strictEqual(h.body, 'ok');
      const c = await httpGet(port, '/hexmath/catalog');
      assert.strictEqual(c.status, 200);
      const cat = JSON.parse(c.body);
      assert.strictEqual(cat.length, 2);
      assert.strictEqual(cat.reduce((a, s) => a + s.units.reduce((b, u) => b + u.lessons.length, 0), 0), 84);
      const q = await httpGet(port, '/hexmath/qr?c=1234');
      assert.strictEqual(q.status, 200); assert.ok(q.type.includes('svg') && q.body.includes('<svg'), 'QR이 SVG가 아니에요');
      const s = await httpGet(port, '/hexmath/');
      assert.strictEqual(s.status, 200); assert.ok(/<html/i.test(s.body));
      const t = await httpGet(port, '/hexmath/teacher');
      assert.strictEqual(t.status, 200); assert.ok(/<html/i.test(t.body));
    });

    /* ---- 교사 인증 ---- */
    await step('교사 인증: 틀린 비밀번호 거부, 토큰 없는 교사 이벤트 거부', () => {
      const anon = nsp.connect('익명');
      const bad = anon.call('teacher:create', { password: 'wrong', room: CODE });
      assert.ok(!bad.ok, '틀린 비밀번호로 방이 만들어졌어요');
      assert.ok(!ctl.rooms.has(CODE));
      for (const ev of ['teacher:start', 'teacher:nextRound', 'teacher:closePhase', 'teacher:resetGame', 'teacher:importBackup', 'teacher:updateSettings']) {
        const a = anon.call(ev, {});
        assert.ok(a && !a.ok && a.auth, `${ev}가 인증 없이 통과됐어요`);
      }
      teacher = nsp.connect('교사');
      const ok = teacher.call('teacher:create', { password: 'hex-test-pw', room: CODE });
      assert.ok(ok.ok && ok.token && ok.room === CODE, '교사 방 만들기 실패');
      teacher.token = ok.token;
      // 다른 기기에서 토큰으로 재접속
      const t2 = nsp.connect('교사2');
      assert.ok(!t2.call('teacher:resume', { room: CODE, token: 'nope' }).ok);
      assert.ok(t2.call('teacher:resume', { room: CODE, token: ok.token }).ok);
      t2.disconnect(); anon.disconnect();
    });

    await step('방 설정 → 3모둠 입장 (범위 밖 모둠 거부) → 학생 기기의 교사 이벤트 거부', () => {
      const s = teacher.call('teacher:updateSettings', { teamCount: 3, totalRounds: 10, lessonIds: LESSON_UNITS });
      assert.ok(s.ok, JSON.stringify(s));
      assert.strictEqual(room().settings.lessonIds.length, 21);
      for (const t of [1, 2, 3]) {
        T[t] = nsp.connect(`${t}모둠`);
        const a = T[t].call('student:join', { room: CODE.toLowerCase(), team: t });
        assert.ok(a.ok && a.team === t, `${t}모둠 입장 실패`);
      }
      const x = nsp.connect('4모둠');
      assert.ok(!x.call('student:join', { room: CODE, team: 4 }).ok, '3모둠 방에 4모둠이 들어왔어요');
      x.disconnect();
      const st = T[1].call('teacher:start', {});
      assert.ok(st && !st.ok && st.auth, '학생 기기에서 게임 시작이 됐어요');
      assert.ok(T[1].call('teacher:nextRound', {}).auth);
      display = nsp.connect('TV');
      assert.ok(display.call('display:join', { room: CODE }).ok);
      assert.strictEqual(room().phase, 'lobby');
    });

    /* ---- 1라운드: 오답 → 쿨다운 → 정답, 충돌 → 다시 고르기 ---- */
    let X = null;
    await step('게임 시작 → 1라운드 문제 (모둠마다 다른 문제, 정답 비노출, 교사만 정답표)', () => {
      const a = teacher.call('teacher:start', {});
      assert.ok(a.ok, JSON.stringify(a));
      const r = room();
      assert.strictEqual(r.phase, 'solve'); assert.strictEqual(r.round, 1);
      assert.strictEqual(r.grid.radius, 4);
      const ids = [1, 2, 3].map(t => T[t].state.me.problem.id);
      assert.strictEqual(new Set(ids).size, 3, '모둠끼리 같은 문제를 받았어요');
      for (const t of [1, 2, 3]) assert.strictEqual(T[t].state.me.problem.id, problemOf(t).id);
      checkTeamStatesSecret('1라운드');
      assert.ok(Array.isArray(teacher.state.answerKey) && teacher.state.answerKey.every(x => typeof x.answer === 'string' && x.answer), '교사 정답표가 없어요');
      // 충돌 실험을 위해 맵 가운데 빈 칸 X 양옆을 1모둠·2모둠 땅으로 만들어 둬요 (서버 맵 직접 조정)
      const g = r.grid;
      for (const k of g.order) {
        const tile = g.tiles[k];
        if (tile.owner || tile.gold || hexGrid.hexDistance(k, g.starts[1]) !== 2) continue;
        const nb = hexGrid.neighborKeys(k).filter(n => g.tiles[n] && g.tiles[n].owner === 0);
        if (nb.length < 2) continue;
        X = k; g.tiles[nb[0]].owner = 1; g.tiles[nb[1]].owner = 2;
        break;
      }
      assert.ok(X, '충돌 실험용 칸을 찾지 못했어요');
    });

    await step('1라운드 풀이: 1차 오답 → 쿨다운 안내 → 2차 정답, solvedAt 순서 기록', async () => {
      const w = submit(1, wrongText(problemOf(1)));
      assert.ok(w.ok && w.correct === false && w.final === false && w.attemptsLeft === 1, JSON.stringify(w));
      const cd = submit(1, correctText(problemOf(1)));
      assert.ok(!cd.ok && cd.cooldown && cd.retryAfterMs > 0, '쿨다운 안내가 없어요');
      assert.strictEqual(T[1].state.me.attemptsLeft, 1);
      const a2 = submit(2, correctText(problemOf(2)));
      assert.ok(a2.ok && a2.correct && a2.order === 1 && a2.effect === null, '2모둠 정답');
      await sleep(TEST_CONFIG.RETRY_COOLDOWN_MS + 15);
      const a1 = submit(1, correctText(problemOf(1)));
      assert.ok(a1.ok && a1.correct && a1.order === 2, '1모둠 2차 정답');
      assert.ok(!submit(1, correctText(problemOf(1))).ok, '이미 맞힌 모둠이 또 제출됐어요');
      await sleep(3);
      const a3 = submit(3, correctText(problemOf(3)));
      assert.ok(a3.ok && a3.correct && a3.order === 3);
      const st = room().rs.status;
      assert.ok(st[2].solvedAt <= st[1].solvedAt && st[1].solvedAt <= st[3].solvedAt, 'solvedAt 순서');
      assert.ok(st[2].solveSeq < st[1].solveSeq && st[1].solveSeq < st[3].solveSeq, 'solveSeq 순서');
      await waitFor(() => room().phase === 'claim', 2000, '점령 단계');
      assert.deepStrictEqual(room().rs.solvers, [2, 1, 3]);
      checkTeamStatesSecret('1라운드 점령');
    });

    await step('1라운드 점령: 같은 칸 동시 선택 → 충돌 → repick → 밀린 모둠 재선택 → reveal', () => {
      const g = room().grid;
      assert.ok(T[1].state.me.claim.claimable.includes(X) && T[2].state.me.claim.claimable.includes(X), '두 모둠 모두 X를 고를 수 있어야 해요');
      // 잘못된 선택은 거부
      assert.strictEqual(T[3].call('student:submitClaim', { picks: [g.starts[2]] }).code, 'taken');
      const far = g.order.find(k => g.tiles[k].owner === 0 && !T[3].state.me.claim.claimable.includes(k));
      assert.strictEqual(T[3].call('student:submitClaim', { picks: [far] }).code, 'notClaimable');
      assert.ok(T[1].call('student:submitClaim', { picks: [X] }).ok);
      assert.ok(T[1].call('student:submitClaim', { picks: [X] }).done, '두 번 제출이 됐어요');
      assert.ok(T[2].call('student:submitClaim', { picks: [X] }).ok);
      assert.strictEqual(room().phase, 'claim', '3모둠이 아직 안 골랐는데 판정됐어요');
      const y = T[3].state.me.claim.claimable.find(k => k !== X);
      assert.ok(T[3].call('student:submitClaim', { picks: [y] }).ok);
      const r = room();
      assert.strictEqual(r.phase, 'repick', 'repick 단계로 가지 않았어요');
      assert.strictEqual(g.tiles[X].owner, 2, '먼저 푼 2모둠이 X를 가져가야 해요');
      assert.strictEqual(g.tiles[y].owner, 3);
      assert.deepStrictEqual(r.rs.step.targets, [1]);
      const rp = T[1].last.repick;
      assert.ok(rp && rp.remainingPicks === 1 && rp.lost[0].key === X && rp.lost[0].winnerTeamId === 2, `repick 알림: ${JSON.stringify(rp)}`);
      assert.strictEqual(T[2].count('repick'), 0);
      const mc = T[1].state.me.claim;
      assert.ok(mc.kind === 'repick' && !mc.claimable.includes(X));
      assert.ok(T[2].state.me.claimDone, '2모둠은 기다리는 화면이어야 해요');
      const z = mc.claimable[0];
      assert.ok(T[1].call('student:submitClaim', { picks: [z] }).ok);
      assert.strictEqual(room().phase, 'reveal');
      assert.strictEqual(g.tiles[z].owner, 1);
      const res = T[1].state.result;
      assert.ok(res && res.repickRounds === 1 && res.conflicts.length === 1 && res.conflicts[0].teamId === 1);
      assert.deepStrictEqual(res.teams.find(x => x.teamId === 1).claimed, [z]);
      assert.ok(res.teams.every(x => x.outcome === 'correct'));
      assert.ok(res.teams.every(x => typeof x.answer === 'string' && x.answer.length > 0), '결과 화면에 정답 해설이 없어요');
    });

    /* ---- 2~4라운드 ---- */
    await step('2라운드: 3모둠 2번 오답 → 오답 확정, 나머지 점령', async () => {
      assert.ok(T[1].call('teacher:nextRound', {}).auth, '학생이 다음 라운드를 눌렀어요');
      const n = teacher.call('teacher:nextRound', {});
      assert.ok(n.ok && n.round === 2);
      await solveRound({ wrong: [3] });
      assert.ok(!room().rs.step.targets.includes(3), '오답 모둠이 점령 대상이에요');
      assert.ok(!T[3].state.me.claim);
      claimAll();
      const res = room().rs.result;
      assert.strictEqual(res.teams.find(x => x.teamId === 3).outcome, 'wrong');
      assert.strictEqual(res.teams.find(x => x.teamId === 3).claimed.length, 0);
    });

    for (const rnd of [3, 4]) {
      await step(`${rnd}라운드: 일반 라운드 진행`, async () => {
        assert.ok(teacher.call('teacher:nextRound', {}).ok);
        assert.strictEqual(room().round, rnd);
        assert.strictEqual(T[1].state.isBonusRound, false);
        await solveRound({ order: rnd === 3 ? [3, 1, 2] : [1, 3, 2] });
        claimAll();
        assert.strictEqual(room().phase, 'reveal');
      });
    }

    /* ---- 5라운드: 보너스 ---- */
    let jumpKey = null;
    await step('5라운드 보너스: 심화 문제 + 특수효과 extra_now / jump5 / double_next 추첨·적용', async () => {
      assert.ok(teacher.call('teacher:nextRound', {}).ok);
      const r = room();
      assert.strictEqual(r.round, 5);
      assert.ok(T[1].state.isBonusRound, '보너스 라운드 표시가 없어요');
      for (const t of [1, 2, 3]) { assert.ok(T[t].state.me.problem.isBonus, `${t}모둠 문제가 보너스가 아니에요`); assert.ok(problemOf(t).isBonus); }
      const acks = await solveRound({ rand: { 1: 0.0, 2: 0.5, 3: 0.9 } });   // 3종 풀: 0→extra_now, 1→jump5, 2→double_next
      assert.strictEqual(acks[1].effect.id, 'extra_now');
      assert.strictEqual(acks[2].effect.id, 'jump5');
      assert.strictEqual(acks[3].effect.id, 'double_next');
      assert.strictEqual(room().phase, 'claim');
      const m1 = T[1].state.me.claim, m2 = T[2].state.me.claim, m3 = T[3].state.me.claim;
      assert.ok(m1.picksNeeded === 2 && m1.bonusExtra === 1 && m1.mode === 'adjacent', `extra_now 적용: ${JSON.stringify(m1)}`);
      assert.ok(m2.picksNeeded === 1 && m2.mode === 'jump5', `jump5 적용: ${JSON.stringify(m2)}`);
      assert.ok(m3.picksNeeded === 1, 'double_next는 이번 라운드엔 1칸');
      const g = r.grid, own2 = () => hexGrid.getTeamTiles(g, 2);
      const minDist = k => Math.min(...own2().map(t => hexGrid.hexDistance(t, k)));
      const empties = hexGrid.getEmptyKeys(g);
      // jump5: 거리 6 이상 칸은 거부 (있을 때만), 2~5칸 떨어진 칸은 허용
      const tooFar = empties.find(k => minDist(k) > 5);
      if (tooFar) assert.strictEqual(T[2].call('student:submitClaim', { picks: [tooFar] }).code, 'notClaimable', '거리 5 초과 점프가 허용됐어요');
      jumpKey = empties.filter(k => minDist(k) >= 2 && minDist(k) <= 5).sort((a, b) => minDist(b) - minDist(a))[0];
      assert.ok(jumpKey, '점프할 칸이 없어요');
      assert.ok(m2.claimable.includes(jumpKey));
      // extra_now: 1번째 칸 + 그 칸에만 붙은 2번째 칸 (연속 확장)
      const own1 = new Set(hexGrid.getTeamTiles(g, 1).map(t => t.key));
      const touchesOwn1 = k => hexGrid.neighborKeys(k).some(n => own1.has(n));
      let a = null, b = null;
      for (const k of m1.claimable) {
        if (k === jumpKey) continue;
        const ext = hexGrid.neighborKeys(k).find(n => g.tiles[n] && g.tiles[n].owner === 0 && n !== jumpKey && !touchesOwn1(n));
        if (ext) { a = k; b = ext; break; }
      }
      if (!a) { a = m1.claimable.find(k => k !== jumpKey); b = hexGrid.getClaimableKeys(g, 1, { alreadySelected: [a] }).keys.find(k => k !== jumpKey); }
      assert.strictEqual(T[1].call('student:submitClaim', { picks: [a] }).code, 'tooFew', '2칸인데 1칸만 내도 통과됐어요');
      assert.ok(T[2].call('student:submitClaim', { picks: [jumpKey] }).ok, '점프 선택 거부');
      assert.ok(T[1].call('student:submitClaim', { picks: [a, b] }).ok, '연속 2칸 선택 거부');
      const used = new Set([jumpKey, a, b]);
      const c = pickFor(3, m3, used);
      assert.ok(T[3].call('student:submitClaim', { picks: c }).ok);
      claimAll();   // 혹시 남은 단계가 있으면 마무리
      assert.strictEqual(room().phase, 'reveal');
      assert.strictEqual(g.tiles[jumpKey].owner, 2);
      assert.ok(g.tiles[a].owner === 1 && g.tiles[b].owner === 1);
      const res = T[3].state.result;
      assert.strictEqual(res.teams.find(x => x.teamId === 1).claimed.length, 2);
      assert.strictEqual(res.teams.find(x => x.teamId === 2).effect.id, 'jump5');
      assert.ok(res.teams.find(x => x.teamId === 3).buffGained);
      assert.strictEqual(teamView(T[3], 3).nextDouble, true, '3모둠 다음 턴 2칸 버프');
      assert.strictEqual(room().history.length, 5);
    });

    /* ---- 6라운드: 재접속 · 기기 교체 · double_next 사용 ---- */
    await step('6라운드: 모둠 재접속 복구 · 기기 교체 · double_next 2칸 점령', async () => {
      assert.ok(teacher.call('teacher:nextRound', {}).ok);
      assert.strictEqual(room().round, 6);
      assert.strictEqual(T[1].state.isBonusRound, false);
      // 1모둠: 끊겼다가 다시 들어오면 같은 문제로 복구
      const pid = T[1].state.me.problem.id;
      T[1].disconnect();
      assert.strictEqual(teamView(teacher, 1).connected, false, '교사 화면에 연결 끊김이 안 보여요');
      const n1 = nsp.connect('1모둠(재접속)');
      assert.ok(n1.call('student:join', { room: CODE, team: 1 }).ok);
      assert.strictEqual(n1.state.me.problem.id, pid, '재접속 후 문제가 바뀌었어요');
      assert.strictEqual(n1.state.phase, 'solve');
      T[1] = n1;
      // 2모둠: 새 기기가 들어오면 예전 기기는 'replaced'
      const old2 = T[2], n2 = nsp.connect('2모둠(새 기기)');
      assert.ok(n2.call('student:join', { room: CODE, team: 2 }).ok);
      assert.strictEqual(old2.count('replaced'), 1, '예전 기기에 교체 알림이 없어요');
      assert.ok(old2.call('student:submitAnswer', { answer: '1' }).rejoin, '교체된 기기가 계속 제출할 수 있어요');
      assert.ok(n2.call('sync').ok);
      T[2] = n2;
      await solveRound();
      const m3 = T[3].state.me.claim;
      assert.ok(m3.picksNeeded === 2 && m3.carryDouble === 1, `double_next 적용: ${JSON.stringify(m3)}`);
      claimAll();
      const res = room().rs.result;
      assert.strictEqual(res.teams.find(x => x.teamId === 3).claimed.length, 2);
      assert.ok(res.teams.find(x => x.teamId === 3).buffUsed);
      assert.strictEqual(teamView(T[3], 3).nextDouble, false);
      old2.disconnect();
    });

    /* ---- 백업 저장 · 불러오기 ---- */
    let snapshot = null;
    await step('교사 백업 저장 → 잘못된 백업 거부 → 불러오기(9라운드까지 끝난 상태)', () => {
      const ex = teacher.call('teacher:exportBackup');
      assert.ok(ex.ok && ex.backup && ex.backup.app === 'hexmath');
      assert.strictEqual(ex.backup.completedRound, 6);
      assert.strictEqual(ex.backup.phase, 'playing');
      assert.ok(T[1].call('teacher:exportBackup').auth, '학생이 백업을 받았어요');
      snapshot = hexGrid.publicGrid(room().grid).tiles.map(t => [t.key, t.owner, t.gold]);
      assert.ok(!teacher.call('teacher:importBackup', { data: '{깨진 json' }).ok);
      assert.ok(!teacher.call('teacher:importBackup', { data: { app: 'other', version: 1 } }).ok);
      const broken = clone(ex.backup); broken.grid.tiles = broken.grid.tiles.slice(1);
      assert.ok(!teacher.call('teacher:importBackup', { data: broken }).ok, '맵이 망가진 백업이 통과됐어요');
      const b = clone(ex.backup); b.completedRound = 9;
      const im = teacher.call('teacher:importBackup', { data: JSON.stringify(b) });
      assert.ok(im.ok && im.phase === 'reveal' && im.round === 9, JSON.stringify(im));
      assert.deepStrictEqual(hexGrid.publicGrid(room().grid).tiles.map(t => [t.key, t.owner, t.gold]), snapshot, '불러온 맵이 달라요');
      assert.strictEqual(T[1].state.phase, 'reveal');
      assert.ok(/백업/.test(teacher.state.notice));
    });

    /* ---- 10라운드: 마지막 보너스 (double_next 제외) ---- */
    await step('10라운드(마지막 보너스): double_next 추첨 제외 · extra_now 2칸 동시 점령', async () => {
      const n = teacher.call('teacher:nextRound', {});
      assert.ok(n.ok && n.round === 10);
      assert.ok(T[1].state.isBonusRound);
      // 3종 풀이었다면 0.99·0.7 → double_next가 나와야 하는 값
      const acks = await solveRound({ rand: { 1: 0.99, 2: 0.7, 3: 0.0 } });
      for (const t of [1, 2, 3]) assert.notStrictEqual(acks[t].effect.id, 'double_next', `${t}모둠 마지막 라운드에 double_next`);
      assert.strictEqual(acks[1].effect.id, 'jump5');
      assert.strictEqual(acks[3].effect.id, 'extra_now');
      // extra_now를 받은 3모둠: 마지막 라운드에도 이번 라운드에 바로 2칸
      assert.strictEqual(room().phase, 'claim');
      const m3 = T[3].state.me.claim, used = new Set();
      assert.ok(m3.picksNeeded === 2 && m3.bonusExtra === 1 && m3.carryDouble === 0 && m3.mode === 'adjacent', `마지막 라운드 extra_now 적용: ${JSON.stringify(m3)}`);
      const two = pickFor(3, m3, used);
      assert.strictEqual(new Set(two).size, 2);
      assert.strictEqual(T[3].call('student:submitClaim', { picks: two.slice(0, 1) }).code, 'tooFew', '2칸인데 1칸만 내도 통과됐어요');
      assert.ok(T[3].call('student:submitClaim', { picks: two }).ok, '2칸 동시 선택 거부');
      for (const t of [1, 2]) assert.ok(T[t].call('student:submitClaim', { picks: pickFor(t, T[t].state.me.claim, used) }).ok, `${t}모둠 점령 제출 실패`);
      assert.strictEqual(room().phase, 'reveal');
      const r3 = T[3].state.result.teams.find(x => x.teamId === 3);
      assert.ok(setEq(r3.claimed, two), `라운드 결과에 2칸이 기록되지 않았어요: ${JSON.stringify(r3.claimed)}`);
      assert.ok(two.every(k => room().grid.tiles[k].owner === 3 && room().grid.tiles[k].claimedRound === 10));
      assert.strictEqual(room().history.at(-1).teams.find(x => x.teamId === 3).claimed, 2);
      assert.ok([1, 2, 3].every(t => !teamView(T[t], t).nextDouble));
    });

    /* ---- 게임 종료 ---- */
    await step('게임 종료(gameover): 최종 순위·점수 = 일반 1점 + 황금 2점', () => {
      const n = teacher.call('teacher:nextRound', {});
      assert.ok(n.ok && n.phase === 'gameover', JSON.stringify(n));
      const st = T[1].state;
      assert.strictEqual(st.phase, 'gameover');
      const fin = st.final;
      assert.ok(fin && fin.reason === 'rounds' && fin.roundsPlayed === 10);
      assert.strictEqual(fin.ranking.length, 3);
      // 화면에 받은 맵으로 직접 계산
      const cnt = { 1: { n: 0, g: 0 }, 2: { n: 0, g: 0 }, 3: { n: 0, g: 0 } };
      let empty = 0;
      for (const t of st.grid.tiles) { if (!t.owner) { empty++; continue; } cnt[t.owner][t.gold ? 'g' : 'n']++; }
      for (const s of fin.ranking) {
        assert.strictEqual(s.normalTiles, cnt[s.teamId].n, `${s.teamId}모둠 일반 칸`);
        assert.strictEqual(s.goldTiles, cnt[s.teamId].g, `${s.teamId}모둠 황금 칸`);
        assert.strictEqual(s.score, s.normalTiles + 2 * s.goldTiles, `${s.teamId}모둠 점수`);
      }
      for (let i = 1; i < fin.ranking.length; i++) assert.ok(fin.ranking[i - 1].score >= fin.ranking[i].score, '순위 정렬');
      assert.strictEqual(fin.emptyTiles, empty);
      assert.strictEqual(fin.totalTiles, st.grid.tiles.length);
      const sc = hexGrid.computeScores(room().grid, 3);
      assert.deepStrictEqual(fin.ranking.map(s => [s.teamId, s.score, s.rank]), sc.ranking.map(s => [s.teamId, s.score, s.rank]));
      assert.ok(!teacher.call('teacher:nextRound', {}).ok, 'gameover 뒤 다음 라운드가 됐어요');
      assert.strictEqual(room().timer, null, '종료 뒤 타이머가 남아 있어요');
    });

    await step('대기실로 초기화 → 방 닫기 (타이머 정리)', () => {
      assert.ok(teacher.call('teacher:resetGame').ok);
      assert.strictEqual(room().phase, 'lobby');
      assert.ok(teacher.call('teacher:closeRoom').ok);
      assert.ok(!ctl.rooms.has(CODE), '방이 남아 있어요');
      assert.strictEqual(T[1].count('roomClosed'), 1);
    });

    /* ---- 원의 넓이 6차시만 고른 방: 5라운드 보너스도 6차시 문제만 ---- */
    await step('6차시(원의 넓이 구하기)만 선택한 방: 5라운드 보너스가 6차시 4종 안에서만 출제', () => {
      const code = 'HXAREA', tc = nsp.connect('교사(6차시 방)');
      assert.ok(tc.call('teacher:create', { password: 'hex-test-pw', room: code }).ok);
      assert.ok(tc.call('teacher:start', { teamCount: 3, totalRounds: 10, lessonIds: ['g6s2u5:area'] }).ok);
      const r = ctl.rooms.get(code);
      assert.deepStrictEqual(r.settings.lessonIds, ['g6s2u5:area']);
      const data = tc.call('teacher:exportBackup').backup;
      data.completedRound = 4;   // 4라운드까지 끝난 상태로 불러와 5라운드를 여러 번 열어 봐요
      for (let i = 0; i < 10; i++) {
        assert.ok(tc.call('teacher:importBackup', { data }).ok);
        const n = tc.call('teacher:nextRound', {});
        assert.ok(n.ok && n.round === 5 && r.rs.isBonus);
        for (const t of [1, 2, 3]) {
          const p = r.rs.problems[t];
          assert.ok(p.isBonus && p.unitId === 'g6s2u5' && AREA_KINDS.includes(p.kind), `${t}모둠 보너스가 6차시 문제가 아니에요: ${p.unitId}/${p.kind}`);
        }
      }
      assert.ok(tc.call('teacher:closeRoom').ok);
    });
  } finally {
    // 남은 방·타이머 정리 후 서버 종료
    for (const r of [...ctl.rooms.values()]) { if (r.timer) clearTimeout(r.timer); r.timer = null; ctl.rooms.delete(r.code); }
    for (const sk of [...nsp.sockets.values()]) sk.disconnect();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise(res => server.close(() => res()));
  }
}

/* ---------- 실행 ---------- */
(async () => {
  const guard = setTimeout(() => { console.error('\n✘ 테스트 시간 초과 (60초)'); process.exit(1); }, 60000);
  const t0 = Date.now();
  try {
    await testHexGrid();
    await testLessons();
    await testBonus();
    await testServer();
  } catch (e) {
    failed++; failures.push('예상치 못한 오류');
    console.error('\n✘ 예상치 못한 오류:', e);
  }
  clearTimeout(guard);
  console.log(`\n결과: 통과 ${passed} · 실패 ${failed} (${((Date.now() - t0) / 1000).toFixed(1)}초)`);
  if (failed) console.log('실패 목록:\n  - ' + failures.join('\n  - '));
  process.exit(failed ? 1 : 0);
})();
