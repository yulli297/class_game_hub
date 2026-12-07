'use strict';
// =============================================================
//  육각 수학 영토전 — 6학년 1·2학기 12개 단원 × 7차시 = 84개 차시 문제 엔진
//  · 수학 카드 대전(card/game/units)의 단원 파일을 고치지 않고 그대로 불러 써요.
//  · 모든 문제는 100% 단답형 직접 입력으로 바꿔서 내보내요.
//      - 숫자/소수 → inputType 'number' (answer100: 100배 한 정수)
//      - 분수      → inputType 'frac'   (frac: {n, d} 기약분수)
//      - 선택형    → inputType 'symbol' (보기를 가·나·다·라 카드로, 학생은 기호를 직접 씀)
//  · 정답(answer, answer100, frac, answerSymbol, acceptTexts, answerLabel, meta)은
//    publicProblem()에서 모두 빠져요. 학생 화면에는 절대 가지 않아요.
// =============================================================
const K = require('../card/game/units/_common');
const UNIT_INDEX = require('../card/game/units');

const SYMBOLS = Object.freeze(['가', '나', '다', '라']);

// ---------- 단원 모듈 불러오기 (card 게임과 같은 모듈 인스턴스를 공유) ----------
const MODS = {};
for (const u of UNIT_INDEX.UNITS) if (u.file) MODS[u.id] = require('../card/game/units/' + u.file);

// ---------- 차시별 학습 주제 (각 단원 TYPES 순서 = 1~7차시) ----------
// 단원 파일의 TYPE_LABEL을 기본으로 하되, 이름이 겹치거나(분수÷자연수 두 가지) 없는 단원(2학기 2·4단원)은 여기서 정해요.
const LESSON_LABELS = {
  g6s1u1: { natDiv: '(자연수)÷(자연수)의 몫을 분수로 나타내기', fracDivMul: '(분수)÷(자연수) ① 분자가 자연수의 배수일 때', fracDivNat: '(분수)÷(자연수) ② 분자가 자연수의 배수가 아닐 때',
    toMul: '(분수)÷(자연수)를 분수의 곱셈으로 나타내기', mixedDiv: '(대분수)÷(자연수)', compare: '몫의 크기 비교하기', word: '분수의 나눗셈 활용하기' },
  g6s1u2: { identify: '각기둥과 각뿔 알아보기', name: '각기둥·각뿔의 이름', countPrism: '각기둥의 구성 요소', countPyramid: '각뿔의 구성 요소',
    reverse: '구성 요소의 수로 도형 알아보기', facts: '각기둥·각뿔의 성질', net: '각기둥의 전개도' },
  g6s1u3: { useNat: '자연수의 나눗셈을 이용한 (소수)÷(자연수)', gt1: '몫이 1보다 큰 (소수)÷(자연수)', lt1: '몫이 1보다 작은 (소수)÷(자연수)',
    zeroDown: '소수점 아래 0을 내려 계산하기', zeroInQuot: '몫의 소수 첫째 자리에 0이 있는 나눗셈', natNat: '(자연수)÷(자연수)의 몫을 소수로 나타내기', estimate: '몫의 소수점 위치 어림하기' },
  g6s1u4: { compare: '두 수 비교하기', ratio: '비 알아보기', toFrac: '비율을 분수로 나타내기', toDec: '비율을 소수로 나타내기',
    toPct: '백분율로 나타내기', fromPct: '백분율을 소수·분수로 나타내기', use: '비율이 사용되는 경우' },
  g6s1u5: { pictoRead: '그림그래프 읽기', pictoCompare: '그림그래프로 비교하기', tablePct: '표를 보고 백분율 구하기', band: '띠그래프 읽기',
    pie: '원그래프 읽기', kind: '알맞은 그래프 알아보기', amount: '비율그래프로 수량 구하기' },
  g6s1u6: { cubes: '쌓기나무로 부피 알아보기', volCuboid: '직육면체의 부피', volCube: '정육면체의 부피', unit: 'm³와 cm³의 관계',
    surfCuboid: '직육면체의 겉넓이', surfCube: '정육면체의 겉넓이', reverse: '부피로 길이 구하기' },
  g6s2u1: { sameDen: '분모가 같은 (분수)÷(분수)', diffDen: '분모가 다른 (분수)÷(분수)', natByFrac: '(자연수)÷(분수)', toMul: '(분수)÷(분수)를 분수의 곱셈으로 나타내기',
    mixedDiv: '대분수가 있는 나눗셈', compare: '몫의 크기 비교하기', word: '분수의 나눗셈 활용하기' },
  g6s2u2: { calc: '(소수)÷(소수)', natural: '(자연수)÷(소수)', shift: '소수점을 옮겨 계산하기', word: '소수의 나눗셈 활용하기',
    point: '몫의 소수점 위치 알아보기', inverse: '□ 안에 알맞은 수 구하기', compare: '몫의 크기 비교하기' },
  g6s2u3: { topCount: '위에서 본 모양으로 개수 구하기', layerCount: '층별 쌓기나무 개수', isoCount: '쌓기나무 개수 세기', topView: '위에서 본 모양',
    frontView: '앞에서 본 모양', layers: '층별로 나타낸 모양', complete: '정육면체 모양 만들기' },
  g6s2u4: { parts: '전항·후항, 외항·내항 알아보기', property: '비의 성질', simplify: '간단한 자연수의 비로 나타내기', find: '비례식 찾기',
    solve: '비례식의 성질로 □ 구하기', apply: '비례식 활용하기', distribute: '비례배분' },
  g6s2u5: { pi: '원주와 원주율', circum: '원주 구하기', diameter: '원주로 지름·반지름 구하기', estimate: '원의 넓이 어림하기',
    method: '원의 넓이 구하는 방법', area: '원의 넓이 구하기', shapes: '여러 가지 원의 넓이' },
  g6s2u6: { identify: '원기둥·원뿔·구 찾기', cylParts: '원기둥의 구성 요소', cylNet: '원기둥의 전개도', coneParts: '원뿔의 구성 요소',
    sphere: '구의 구성 요소', rotate: '돌려 만든 입체도형', compare: '원기둥·원뿔·구 비교하기' },
};

// 정답이 도형·그래프 이름인 차시: 기호뿐 아니라 이름을 직접 써도 정답
const NAME_ACCEPT = new Set(['g6s1u2:name', 'g6s1u2:reverse', 'g6s1u5:kind', 'g6s2u6:rotate', 'g6s2u6:compare']);

// 1·2학기에 이름이 같은 단원(분수의 나눗셈, 소수의 나눗셈)은 학기를 붙여 구분
const DUP_NAMES = new Set(UNIT_INDEX.UNITS.map(u => u.name).filter((n, i, a) => a.indexOf(n) !== i));
const chapterName = u => (DUP_NAMES.has(u.name) ? `${u.name}(${u.sem}학기)` : u.name);

// ---------- 차시 목록 (LESSON_CATALOG) ----------
const LESSON_CATALOG = [];      // 84개 차시, 교과서 순서
const LESSON_BY_ID = {};
const UNIT_LESSONS = {};
for (const u of UNIT_INDEX.UNITS) {
  const mod = MODS[u.id];
  if (!mod) continue;
  const labels = LESSON_LABELS[u.id] || {}, base = mod.TYPE_LABEL || {};
  UNIT_LESSONS[u.id] = [];
  mod.TYPES.forEach((type, i) => {
    const L = Object.freeze({
      id: `${u.id}:${type}`, unitId: u.id, type, no: i + 1,
      label: labels[type] || base[type] || type,
      sem: u.sem, unitNo: u.no, unitName: u.name, chapter: chapterName(u),
    });
    LESSON_CATALOG.push(L);
    LESSON_BY_ID[L.id] = L;
    UNIT_LESSONS[u.id].push(L);
  });
}
Object.freeze(LESSON_CATALOG);
const UNIT_BY_ID = Object.fromEntries(UNIT_INDEX.UNITS.map(u => [u.id, u]));

// 교사 화면용: 학기 → 단원 → 차시 (체크박스를 그대로 그릴 수 있는 모양)
function getCatalog() {
  return [1, 2].map(sem => ({
    sem, label: `${sem}학기`,
    units: UNIT_INDEX.UNITS.filter(u => u.sem === sem && UNIT_LESSONS[u.id]).map(u => ({
      id: u.id, sem: u.sem, no: u.no, name: u.name, label: `${u.no}단원 ${u.name}`,
      lessons: UNIT_LESSONS[u.id].map(L => ({ id: L.id, no: L.no, type: L.type, label: L.label, title: `${L.no}차시 ${L.label}` })),
    })),
  }));
}

// 유효한 차시 ID만 교과서 순서로 (중복·모르는 값 제거). 단원 ID('g6s1u1')를 넣으면 그 단원 7개 차시 전체
function validLessonIds(ids) {
  const want = new Set();
  for (const x of Array.isArray(ids) ? ids : []) {
    const s = String(x);
    if (LESSON_BY_ID[s]) want.add(s);
    else if (UNIT_LESSONS[s]) UNIT_LESSONS[s].forEach(L => want.add(L.id));
  }
  return LESSON_CATALOG.filter(L => want.has(L.id)).map(L => L.id);
}
// 차시 ID 목록 → 단원 ID 목록 (보너스 문제용, 교과서 순서)
function unitIdsOfLessons(ids) {
  const set = new Set(validLessonIds(ids).map(id => LESSON_BY_ID[id].unitId));
  return UNIT_INDEX.UNITS.filter(u => set.has(u.id)).map(u => u.id);
}

// ---------- 글자 도구 ----------
// 보기 HTML → 사람이 읽는 글자 (그림 SVG는 빼고, 분수는 3/4 꼴로)
function plainOf(html) {
  return String(html ?? '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<span class="fr"><i>([\s\S]*?)<\/i><i>([\s\S]*?)<\/i><\/span>/g, ' $1/$2')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}
const withComma = s => String(s).replace(/^(\d+)/, m => m.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
const normText = s => String(s ?? '').normalize('NFKC').replace(/[\s()[\]{}<>「」『』〈〉《》.,!?·:'"~-]/g, '').toLowerCase();

// 보기 수에 맞는 기호 안내: 4개 → '기호(가, 나, 다, 라)', 3개 → '기호(가, 나, 다)'
const symbolGuide = (count = 4) => `기호(${SYMBOLS.slice(0, Math.max(2, Math.min(SYMBOLS.length, count))).join(', ')})`;
// 선택형 문장 → 기호를 쓰는 문장
function toSymbolText(text, acceptsName, count = 4) {
  const guide = symbolGuide(count);
  const tail = acceptsName ? `찾아 ${guide}를 쓰거나 이름을 직접 쓰세요` : `찾아 ${guide}를 쓰세요`;
  const t = String(text ?? '');
  if (/고르세요/.test(t)) return t.replace(/고르세요/g, tail);
  if (/찾으세요/.test(t)) return t.replace(/찾으세요/g, tail);
  return `${t}<br>알맞은 것을 ${tail}.`;
}

// ---------- 정답 붙이기 (차시 문제·보너스 문제 공용) ----------
// src: { answer100 } 또는 { frac: {n, d} } → p에 inputType과 정답 필드를 채움
//  · 분수 답이 자연수로 약분되면 숫자 입력으로 바꿔요 (학생이 헷갈리지 않게)
function attachAnswer(p, src) {
  if (src.frac) {
    const r = K.red(Number(src.frac.n), Number(src.frac.d));
    if (!Number.isInteger(r.n) || !Number.isInteger(r.d) || r.d <= 0 || r.n <= 0) throw new Error('분수 정답이 올바르지 않아요');
    if (r.d === 1) return attachAnswer(p, { answer100: r.n * 100 });
    p.inputType = 'frac';
    p.frac = r;
    p.answer = K.fracKey(r.n, r.d);          // 'w|n|d' (테스트에서 그대로 제출 가능)
    return p;
  }
  const a = Number(src.answer100);
  if (!Number.isInteger(a) || a < 0) throw new Error('숫자 정답이 1/100 단위 정수가 아니에요: ' + src.answer100);
  p.inputType = 'number';
  p.answer100 = a;
  p.answer = K.dec(a, 2);                    // 글자 정답 (테스트에서 그대로 제출 가능)
  return p;
}

let SEQ = 0;
const newId = prefix => `${prefix}-${Date.now().toString(36)}-${(++SEQ).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

// ---------- 단답형 변환 ----------
// rawProblem: 단원 파일 makeProblem() 결과, publicRaw: 단원 파일 publicProblem() 결과
function convertToShortAnswer(unitId, rawProblem, publicRaw) {
  const raw = rawProblem || {}, pub = publicRaw || raw;
  const lessonId = `${unitId}:${raw.type}`, L = LESSON_BY_ID[lessonId];
  if (!L) throw new Error('알 수 없는 차시예요: ' + lessonId);
  const p = {
    id: newId('hx'), isBonus: false,
    lessonId, unitId, type: raw.type, no: L.no, label: L.label, chapter: L.chapter,
    text: pub.text, figs: Array.isArray(pub.figs) ? pub.figs : [], unit: pub.unit || raw.unit || '',
    options: null, choices: null, inputType: 'number',
  };
  if (Array.isArray(raw.options) && raw.options.length) {
    // 선택형 → 가·나·다·라 참조 카드 + 기호 직접 입력
    const idx = Number(raw.answer);
    if (!Number.isInteger(idx) || idx < 0 || idx >= raw.options.length || raw.options.length > SYMBOLS.length) throw new Error('선택형 정답 번호가 올바르지 않아요: ' + lessonId);
    const labels = raw.options.map(plainOf);
    const right = labels[idx];
    const acceptsName = NAME_ACCEPT.has(lessonId) && /^[가-힣]{1,10}$/.test(right) && new Set(labels).size === labels.length;
    p.inputType = 'symbol';
    p.choices = raw.options.map((html, i) => ({ symbol: SYMBOLS[i], html }));
    p.answerSymbol = SYMBOLS[idx];
    p.answerLabel = right;                                  // 교사 해설용 (보기의 글자, 그림뿐이면 '')
    p.acceptTexts = acceptsName ? [right] : [];
    p.acceptsName = acceptsName;
    p.text = toSymbolText(pub.text, acceptsName, raw.options.length);
    p.unit = '';
    p.answer = p.answerSymbol;
    return p;
  }
  if (raw.frac) return attachAnswer(p, { frac: raw.frac });
  if (raw.answer100 !== undefined) return attachAnswer(p, { answer100: raw.answer100 });
  // 2학기 2·4단원 파일은 answer(숫자)만 있어요 → 1/100 단위 정수로
  const n = Number(raw.answer);
  if (!Number.isFinite(n)) throw new Error('정답이 없는 문제예요: ' + lessonId);
  const a100 = Math.round(n * 100);
  if (Math.abs(n * 100 - a100) > 1e-6) throw new Error('소수 둘째 자리를 넘는 정답이에요: ' + lessonId);
  return attachAnswer(p, { answer100: a100 });
}

// 원의 넓이 1차시(g6s2u5:pi) 계산 문제: 원주÷지름 답이 3·3.1·3.14로 고정되지 않게 다양한 측정값으로 출제
const CIRCLE_PI_ITEMS = ['접시', '시계', '컵 밑면', '훌라후프', '자전거 바퀴', '원형 탁자', '북', '원반', '쟁반', '냄비 뚜껑'];
const CIRCLE_PI_CASES = [
  // 정확히 나누어떨어지는 측정값 (d: 지름 cm, c: 원주 cm, a100: 정답×100, roundPlace: 0=정확)
  { d: '5', c: '16', a100: 320, roundPlace: 0 },
  { d: '4', c: '12.6', a100: 315, roundPlace: 0 },
  { d: '6', c: '18.9', a100: 315, roundPlace: 0 },
  { d: '5', c: '15.8', a100: 316, roundPlace: 0 },
  { d: '5', c: '15.65', a100: 313, roundPlace: 0 },
  { d: '4', c: '12.52', a100: 313, roundPlace: 0 },
  { d: '10', c: '31.2', a100: 312, roundPlace: 0 },
  { d: '10', c: '31.8', a100: 318, roundPlace: 0 },
  { d: '20', c: '63', a100: 315, roundPlace: 0 },
  { d: '25', c: '79', a100: 316, roundPlace: 0 },
  // 반올림 문제 (경계 오차 없는 확실한 값)
  { d: '6', c: '18.8', a100: 313, roundPlace: 2 },   // 3.1333... → 3.13
  { d: '7', c: '21.9', a100: 313, roundPlace: 2 },   // 3.1285... → 3.13
  { d: '9', c: '28.4', a100: 316, roundPlace: 2 },   // 3.1555... → 3.16
  { d: '11', c: '34.7', a100: 315, roundPlace: 2 },  // 3.1545... → 3.15
  { d: '11', c: '34.9', a100: 317, roundPlace: 2 },  // 3.1727... → 3.17
  { d: '6', c: '18.7', a100: 312, roundPlace: 2 },   // 3.1166... → 3.12
  { d: '9', c: '28.7', a100: 320, roundPlace: 1 },   // 3.1888... → 3.2
  { d: '7', c: '22.2', a100: 320, roundPlace: 1 },   // 3.1714... → 3.2
];
function makeCirclePiMeasureProblem(L) {
  const item = CIRCLE_PI_ITEMS[Math.floor(Math.random() * CIRCLE_PI_ITEMS.length)];
  const cs = CIRCLE_PI_CASES[Math.floor(Math.random() * CIRCLE_PI_CASES.length)];
  const ask = cs.roundPlace === 1
    ? '반올림하여 <b>소수 첫째 자리</b>까지 나타내세요.'
    : cs.roundPlace === 2
      ? '반올림하여 <b>소수 둘째 자리</b>까지 나타내세요.'
      : '소수로 나타내세요.';
  const p = {
    id: newId('hx'), isBonus: false,
    lessonId: L.id, unitId: L.unitId, type: L.type, no: L.no, label: L.label, chapter: L.chapter,
    text: `둥근 ${item}의 원주와 지름을 재었더니 원주가 <b>${cs.c} cm</b>, 지름이 <b>${cs.d} cm</b>였어요.<br>(원주) ÷ (지름)을 계산하여 ${ask}`,
    figs: [], unit: '', options: null, choices: null, inputType: 'number',
  };
  return attachAnswer(p, { answer100: cs.a100 });
}

// 차시 문제 1개 (정답 포함 — 서버에만 보관)
function makeLessonProblem(lessonId) {
  const L = LESSON_BY_ID[lessonId];
  if (!L) throw new Error('알 수 없는 차시예요: ' + lessonId);
  const mod = MODS[L.unitId];
  let lastErr;
  for (let t = 0; t < 5; t++) {
    try {
      const raw = mod.makeProblem(L.type);
      if (lessonId === 'g6s2u5:pi' && !Array.isArray(raw.options)) {
        return makeCirclePiMeasureProblem(L);
      }
      return convertToShortAnswer(L.unitId, raw, mod.publicProblem(raw));
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// 모둠별 셔플 주머니에서 다음 차시 문제 (모둠마다 따로 섞어서 서로 다른 문제·숫자)
//  · teamBagState: 모둠마다 하나씩 두는 객체 (lessonBag, lessonBagKey를 여기에 기억)
//  · opts.avoidTexts: 이번 라운드에 다른 모둠이 받은 문제 글 → 똑같은 문제는 피함
function nextProblemForTeam(teamBagState, lessonIds, opts = {}) {
  const ids = validLessonIds(lessonIds);
  if (!ids.length) return null;
  const st = teamBagState && typeof teamBagState === 'object' ? teamBagState : {};
  const key = ids.join(',');
  if (st.lessonBagKey !== key || !Array.isArray(st.lessonBag) || !st.lessonBag.length) {
    st.lessonBagKey = key;
    st.lessonBag = K.shuffle(ids.slice());
  }
  const lessonId = st.lessonBag.pop();
  const avoid = new Set(Array.isArray(opts.avoidTexts) ? opts.avoidTexts : opts.avoidTexts instanceof Set ? [...opts.avoidTexts] : []);
  let p = makeLessonProblem(lessonId);
  for (let t = 0; t < 8 && avoid.has(p.text); t++) p = makeLessonProblem(lessonId);
  st.lastLessonId = lessonId;
  return p;
}

// ---------- 학생에게 보낼 문제 (정답 제거) ----------
function publicProblem(p) {
  if (!p) return null;
  return {
    id: p.id, isBonus: !!p.isBonus,
    lessonId: p.lessonId || null, unitId: p.unitId, type: p.type, no: p.no || 0, label: p.label, chapter: p.chapter,
    text: p.text, figs: (p.figs || []).map(f => ({ svg: f.svg, cap: f.cap || '' })), unit: p.unit || '',
    inputType: p.inputType, options: null,
    choices: p.choices ? p.choices.map(c => ({ symbol: c.symbol, html: c.html })) : null,
    acceptsName: !!p.acceptsName,
  };
}

// ---------- 채점 ----------
// 숫자 입력 → 1/100 단위 정수 (안 되면 null)
//  · 공백, 단위(cm, cm², m³, %, 개, 명 …), 천 단위 쉼표 허용. '4,2'처럼 쉼표 뒤가 3자리가 아니면 소수점으로 봄
//  · 소수 셋째 자리 이하가 0이 아니면 1/100 단위로 맞지 않으므로 null
function parseNumber100(value) {
  let s = String(value ?? '').normalize('NFKC').replace(/\s+/g, '');
  s = s.replace(/(?:[a-zA-Z]+[23]?|[가-힣]+|%|°)+$/, '');     // 뒤에 붙은 단위
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^\d+,\d+$/.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  if (/^\d+\.$/.test(s)) s = s.slice(0, -1);
  const m = /^(\d*)(?:\.(\d+))?$/.exec(s);
  if (!m || (m[1] === '' && !m[2])) return null;
  const ip = m[1] || '0', fp = m[2] || '';
  if (/[1-9]/.test(fp.slice(2))) return null;
  const v = Number(ip) * 100 + Number(fp.slice(0, 2).padEnd(2, '0'));
  return Number.isSafeInteger(v) ? v : null;
}
// 분수 입력 정리: 'w|n|d'는 그대로, '2와 1/3', '3/4 L', '2 1 / 3' 등을 _common.parseFrac이 읽는 꼴로
function normalizeFracInput(value) {
  let s = String(value ?? '').normalize('NFKC').trim();
  if (s.includes('|')) return s;
  s = s.replace(/(\d)\s*와\s*(?=\d)/, '$1 ');
  s = s.replace(/(?:[a-zA-Z]+[23]?|[가-힣]+|%)$/, '').trim();
  return s.replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ');
}
// 기호 입력 정리: 공백·괄호·마침표 제거, ㉮㉯㉰㉱ → 가나다라
const normalizeSymbolInput = value => normText(value);

function checkAnswer(problem, value) {
  if (!problem) return false;
  if (String(value ?? '').trim() === '') return false;
  if (problem.inputType === 'symbol') {
    const v = normalizeSymbolInput(value);
    if (SYMBOLS.includes(v)) return v === problem.answerSymbol;
    return (problem.acceptTexts || []).some(t => normText(t) === v);
  }
  if (problem.inputType === 'frac') return K.fracCheck(problem, normalizeFracInput(value));
  const v = parseNumber100(value);
  return v !== null && v === problem.answer100;
}
// 값은 맞지만 약분하지 않은 분수인지 (예: 정답 1/2에 2/4를 씀) → "약분해서 기약분수로 써 보세요!" 힌트용
function isUnreducedFraction(problem, value) {
  if (!problem || problem.inputType !== 'frac' || !problem.frac) return false;
  const f = K.parseFrac(normalizeFracInput(value));
  return !!f && !f.reduced && f.n * problem.frac.d === problem.frac.n * f.d;
}
// 오답일 때 학생에게 보여 줄 짧은 힌트 (없으면 '')
function answerHint(problem, value) {
  if (isUnreducedFraction(problem, value)) return '약분해서 기약분수로 써 보세요!';
  if (problem && problem.inputType === 'symbol') {
    const v = normalizeSymbolInput(value), count = (problem.choices || []).length || 4;
    if (!SYMBOLS.slice(0, count).includes(v) && !(problem.acceptTexts || []).length) return `${symbolGuide(count)} 중 하나를 써 주세요.`;
  }
  return '';
}

// ---------- 정답 보여 주기 ----------
function fracPlain(n, d) {
  const r = K.red(n, d);
  if (r.d === 1) return String(r.n);
  return r.n > r.d ? `${Math.floor(r.n / r.d)} ${r.n % r.d}/${r.d}` : `${r.n}/${r.d}`;
}
// 결과 화면·교사 해설용 정답 글자 (예: '3.1 cm', '2 1/3 kg', '나 (삼각기둥)')
function formatAnswer(problem) {
  if (!problem) return '';
  const unit = problem.unit ? ` ${problem.unit}` : '';
  if (problem.inputType === 'symbol') return problem.answerLabel ? `${problem.answerSymbol} (${problem.answerLabel})` : String(problem.answerSymbol);
  if (problem.inputType === 'frac') return fracPlain(problem.frac.n, problem.frac.d) + unit;
  return withComma(K.dec(problem.answer100, 2)) + unit;
}
// 같은 정답을 HTML로 (분수는 위아래 모양)
function formatAnswerHtml(problem) {
  if (!problem) return '';
  const unit = problem.unit ? ` ${K.xml(problem.unit)}` : '';
  if (problem.inputType === 'symbol') return `<b>${problem.answerSymbol}</b>${problem.answerLabel ? ` <span class="ans-label">${K.xml(problem.answerLabel)}</span>` : ''}`;
  if (problem.inputType === 'frac') return `<b>${K.frText(problem.frac.n, problem.frac.d)}</b>${unit}`;
  return `<b>${withComma(K.dec(problem.answer100, 2))}</b>${unit}`;
}

module.exports = {
  SYMBOLS, LESSON_CATALOG, LESSON_BY_ID, UNIT_LESSONS, UNIT_BY_ID, MODS,
  getCatalog, validLessonIds, unitIdsOfLessons,
  convertToShortAnswer, attachAnswer, makeLessonProblem, nextProblemForTeam, publicProblem,
  checkAnswer, isUnreducedFraction, answerHint, formatAnswer, formatAnswerHtml,
  parseNumber100, normalizeFracInput, plainOf, chapterName, newId,
};
