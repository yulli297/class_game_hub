'use strict';
// =============================================================
//  수학 땅 따먹기 — 5라운드마다 나오는 "약간 어려운" 보너스 심화 문제
//  · 12개 단원마다 3종류 이상 (2단계 계산 · 거꾸로 구하기 · 문장제 · 복합 도형)
//  · 원의 넓이 단원은 선택한 차시에 맞는 종류만 나와요 (아래 KIND_LESSONS)
//  · 100% 단답형: inputType 'number'(answer100) 또는 'frac'(기약분수 {n, d})
//  · 모든 계산은 정수 / 100배 정수 / 분수로만 해서 소수 계산 오차가 없어요.
//  · 원의 넓이·원기둥 문제의 원주율은 3.1 또는 3만 써요 (3.14 쓰지 않음). 문제 글에 원주율을 꼭 적어요.
//  · 채점·정답 표시는 lessons.js와 똑같은 함수를 써요.
// =============================================================
const K = require('../card/game/units/_common');
const Lessons = require('./lessons');
const { between, pick, shuffle, gcd, fr, mixed, b, dec, h2s, C, svgOpen, lab, line } = K;

const ALL_UNITS = Object.keys(Lessons.UNIT_LESSONS);
const piNote = P => `(원주율: ${b(P === 310 ? '3.1' : '3')})`;   // P: 원주율 × 100 (310 또는 300)
const PI_LIST = [310, 310, 300];
const cm = v => `${v} cm`;

// 기약 진분수 n/d (d: lo~hi)
function properFrac(lo, hi) { for (;;) { const d = between(lo, hi), n = between(1, d - 1); if (gcd(n, d) === 1) return [n, d]; } }
// 합이 100인 백분율 n개 (5의 배수, 각각 min 이상)
function percents(n, min) {
  for (;;) {
    const ps = []; let left = 100;
    for (let i = 0; i < n - 1; i++) { const hi = left - min * (n - 1 - i); if (hi < min) break; ps.push(between(min / 5, hi / 5) * 5); left -= ps[i]; }
    if (ps.length !== n - 1 || left < min) continue;
    ps.push(left);
    return shuffle(ps);
  }
}
const NUMKO = { 3: '삼', 4: '사', 5: '오', 6: '육', 7: '칠', 8: '팔', 9: '구', 10: '십' };

// ---------- 간단한 그림 (원의 넓이 심화용) ----------
const SH = 'rgba(242,184,75,.55)';
function semiFig(d) {
  const cx = 190, cy = 160, R = 130;
  return `${svgOpen(380, 206)}<path d="M${cx - R} ${cy} A${R} ${R} 0 0 1 ${cx + R} ${cy} Z" fill="${SH}" stroke="${C.GOLD}" stroke-width="4"/>${lab(cx, cy + 32, cm(d))}</svg>`;
}
function trackFig(a, d) {
  const x0 = 110, x1 = 270, cy = 110, R = 70;
  return `${svgOpen(380, 230)}<path d="M${x0} ${cy - R} H${x1} A${R} ${R} 0 0 1 ${x1} ${cy + R} H${x0} A${R} ${R} 0 0 1 ${x0} ${cy - R} Z" fill="${SH}" stroke="${C.GOLD}" stroke-width="4"/>`
    + `${line(x0, cy - R, x0, cy + R, C.LIGHT, 2, '6 5')}${line(x1, cy - R, x1, cy + R, C.LIGHT, 2, '6 5')}${lab((x0 + x1) / 2, cy - R - 10, cm(a), 20)}${lab(x1 + 8, cy + 8, cm(d), 20, 'start')}</svg>`;
}
function leafFig(a) {
  const x0 = 100, y0 = 20, S = 180;
  return `${svgOpen(380, 236)}<rect x="${x0}" y="${y0}" width="${S}" height="${S}" fill="none" stroke="${C.GOLD}" stroke-width="3"/>`
    + `<path d="M${x0} ${y0} A${S} ${S} 0 0 1 ${x0 + S} ${y0 + S} A${S} ${S} 0 0 1 ${x0} ${y0} Z" fill="${SH}" stroke="${C.GOLD}" stroke-width="3"/>`
    + `${lab(x0 + S / 2, y0 + S + 28, cm(a), 20)}</svg>`;
}
function inOutSquareFig(d) {   // 원 밖의 정사각형 + 원 + 원 안의 정사각형 (대각선 = 지름)
  const cx = 190, cy = 110, R = 90;
  return `${svgOpen(380, 236)}<rect x="${cx - R}" y="${cy - R}" width="${2 * R}" height="${2 * R}" fill="none" stroke="${C.GOLD}" stroke-width="3"/>`
    + `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${C.LIGHT}" stroke-width="3"/>`
    + `<path d="M${cx} ${cy - R} L${cx + R} ${cy} L${cx} ${cy + R} L${cx - R} ${cy} Z" fill="${SH}" stroke="${C.GOLD}" stroke-width="3"/>`
    + `${line(cx - R, cy, cx + R, cy, C.LIGHT, 2, '6 5')}${lab(cx, cy - 8, cm(d), 20)}</svg>`;
}
function rectCirclesFig(r) {   // 직사각형 − 꼭 맞는 원 2개
  const x0 = 60, y0 = 20, R = 60, W = 4 * R, H = 2 * R;
  const hole = cx => `M${cx - R} ${y0 + R} A${R} ${R} 0 1 0 ${cx + R} ${y0 + R} A${R} ${R} 0 1 0 ${cx - R} ${y0 + R} Z`;
  return `${svgOpen(380, 180)}<path d="M${x0} ${y0} H${x0 + W} V${y0 + H} H${x0} Z ${hole(x0 + R)} ${hole(x0 + 3 * R)}" fill="${SH}" fill-rule="evenodd" stroke="${C.GOLD}" stroke-width="3"/>`
    + `${lab(x0 + W / 2, y0 + H + 28, cm(4 * r), 20)}${lab(x0 + W + 8, y0 + R + 8, cm(2 * r), 20, 'start')}</svg>`;
}

// 원의 넓이 1차시용 측정값 [반지름 cm, (원주÷지름)×100] — 모두 나누어떨어져서 반올림이 필요 없어요 (3 · 3.1 · 3.14는 넣지 않음)
const MEASURE_ITEMS = ['접시', '시계', '컵 밑면', '훌라후프', '자전거 바퀴', '원형 탁자', '북', '원반', '쟁반', '냄비 뚜껑'];
const MEASURE_CASES = [
  [2, 313], [2, 315], [2, 316], [2, 320], [3, 312], [3, 315], [3, 318], [4, 315], [4, 317], [4, 320],
  [5, 312], [5, 313], [5, 316], [5, 317], [5, 318], [6, 315], [6, 318], [10, 312], [10, 316], [10, 317], [15, 313], [15, 320], [25, 316], [25, 318],
];

// =============================================================
//  단원별 생성기: 각 함수는 { text, answer100 | frac, unit, figs? } 를 돌려줘요
//  (조건이 안 맞으면 null → 다시 만듦)
// =============================================================
const GEN = {
  // ---------- 1학기 1단원: 분수의 나눗셈 (분수 ÷ 자연수) ----------
  g6s1u1: {
    unknownTwoStep() {      // □ × m = 분수 → □ ÷ k
      const [n, d] = properFrac(3, 9), w = pick([0, 0, 1, 2]), m = between(2, 5), k = between(2, 4), N = w * d + n;
      if (d * m * k > 150) return null;
      const shown = w ? mixed(w, n, d) : fr(n, d);
      return { text: `어떤 수에 ${b(m)}${K.J(m, '을를')} 곱했더니 ${b(shown)}${K.J(n, '이가')} 되었어요. 어떤 수를 ${b(k)}${K.RO(k)} 나눈 몫을 기약분수로 나타내세요.`, frac: { n: N, d: d * m * k } };
    },
    ropePart() {            // 대분수 ÷ 자연수 × 도막 수
      const w = between(1, 4), [n, d] = properFrac(2, 7), m = between(3, 7), k = between(2, m - 1), N = w * d + n;
      return { text: `길이가 ${b(mixed(w, n, d) + ' m')}인 끈을 ${b(m + '도막')}으로 똑같이 나누었어요. 그중 ${b(k + '도막')}의 길이는 몇 m일까요? (기약분수로 나타내세요)`, frac: { n: N * k, d: d * m }, unit: 'm' };
    },
    wireTriangles() {       // 철사 ÷ 삼각형 수 ÷ 3
      const w = between(1, 5), [n, d] = properFrac(2, 6), k = between(2, 4), N = w * d + n, shape = pick([['정삼각형', 3], ['정사각형', 4]]);
      return { text: `철사 ${b(mixed(w, n, d) + ' m')}를 남김없이 모두 사용하여 크기가 같은 ${shape[0]} ${b(k + '개')}를 만들었어요. ${shape[0]}의 한 변의 길이는 몇 m일까요? (기약분수로 나타내세요)`, frac: { n: N, d: d * k * shape[1] }, unit: 'm' };
    },
  },

  // ---------- 1학기 2단원: 각기둥과 각뿔 ----------
  g6s1u2: {
    sumParts() {            // 꼭짓점 + 면 + 모서리
      const n = between(4, 10), isP = Math.random() < 0.5, nm = (isP ? '각기둥' : '각뿔');
      const total = isP ? 2 * n + (n + 2) + 3 * n : (n + 1) + (n + 1) + 2 * n;
      return { text: `${b(NUMKO[n] + nm)}의 꼭짓점의 수, 면의 수, 모서리의 수를 모두 더하면 몇 개일까요?`, answer100: total * 100, unit: '개' };
    },
    sameBase() {            // 각기둥 모서리 수 → 밑면이 같은 각뿔의 꼭짓점 / 각뿔 면 수 → 각기둥 모서리
      const n = between(4, 10);
      if (Math.random() < 0.5) return { text: `모서리가 ${b(3 * n + '개')}인 각기둥이 있어요. 이 각기둥과 밑면의 모양이 같은 각뿔의 꼭짓점은 몇 개일까요?`, answer100: (n + 1) * 100, unit: '개' };
      return { text: `면이 ${b(n + 1 + '개')}인 각뿔이 있어요. 이 각뿔과 밑면의 모양이 같은 각기둥의 모서리는 몇 개일까요?`, answer100: 3 * n * 100, unit: '개' };
    },
    prismLengths() {        // 옆면 넓이의 합 / 모든 모서리 길이의 합
      const n = between(3, 8), a = between(2, 9), h = between(3, 12), nm = `${NUMKO[n]}각기둥`;
      const base = `밑면이 한 변의 길이가 ${b(a + ' cm')}인 정${NUMKO[n]}각형이고, 높이가 ${b(h + ' cm')}인 ${nm}이 있어요.`;
      if (Math.random() < 0.5) return { text: `${base} 이 ${nm}의 옆면의 넓이를 모두 더하면 몇 cm²일까요?`, answer100: n * a * h * 100, unit: 'cm²' };
      return { text: `${base} 이 ${nm}의 모든 모서리의 길이를 더하면 몇 cm일까요?`, answer100: (2 * n * a + n * h) * 100, unit: 'cm' };
    },
  },

  // ---------- 1학기 3단원: 소수의 나눗셈 (소수 ÷ 자연수) ----------
  g6s1u3: {
    unknownTwoStep() {      // □ × m = X → □ ÷ k
      const q = between(11, 399), m = between(2, 9), k = between(2, 6), X = q * k * m;
      if (q % 100 === 0 || X % 100 === 0) return null;
      return { text: `어떤 수에 ${b(m)}${K.J(m, '을를')} 곱했더니 ${b(dec(X, 2))}${K.J(dec(X, 2), '이가')} 되었어요. 어떤 수를 ${b(k)}${K.RO(k)} 나눈 몫을 구하세요.`, answer100: q };
    },
    rectPerimeter() {       // 넓이 ÷ 가로 = 세로 → 둘레
      const m = between(2, 9), h = between(11, 999);
      if (h % 100 === 0 || (m * h) % 100 === 0) return null;
      return { text: `넓이가 ${b(dec(m * h, 2) + ' cm²')}인 직사각형의 가로가 ${b(m + ' cm')}예요. 이 직사각형의 둘레는 몇 cm일까요?`, answer100: 2 * (m * 100 + h), unit: 'cm' };
    },
    average() {             // 소수 여러 개의 평균
      const cnt = pick([3, 4]), vals = Array.from({ length: cnt }, () => between(12, 98) * 10);    // 1.2 ~ 9.8 (1/100 단위)
      const S = vals.reduce((a, c) => a + c, 0);
      if (S % cnt !== 0 || (S / cnt) % 100 === 0) return null;
      const [thing, u, what] = pick([['상자', 'kg', '무게'], ['수박', 'kg', '무게'], ['물통', 'L', '들이']]);
      return { text: `${thing} ${cnt}개의 ${what}${K.J(what, '을를')} 재었어요 → ${vals.map(v => b(dec(v, 2) + ' ' + u)).join(', ')}<br>${thing} 한 개의 ${what}${K.J(what, '은는')} 평균 몇 ${u}일까요?`, answer100: S / cnt, unit: u };
    },
  },

  // ---------- 1학기 4단원: 비와 비율 ----------
  g6s1u4: {
    salePrice() {           // 할인율로 판매 가격 / 판매 가격으로 정가
      const X = between(5, 50) * 1000, r = pick([10, 15, 20, 25, 30, 35, 40]), Y = X * (100 - r) / 100;
      if (!Number.isInteger(Y)) return null;
      if (Math.random() < 0.5) return { text: `정가가 ${b(X + '원')}인 물건을 ${b(r + '%')} 할인하여 판다고 해요. 이 물건을 사려면 얼마를 내야 할까요?`, answer100: Y * 100, unit: '원' };
      return { text: `어떤 물건을 정가에서 ${b(r + '%')} 할인하여 ${b(Y + '원')}에 샀어요. 이 물건의 정가는 얼마일까요?`, answer100: X * 100, unit: '원' };
    },
    saltWater() {           // 소금 + 물 → 진하기 / 물을 더 넣은 진하기
      if (Math.random() < 0.5) {
        const T = pick([100, 200, 250, 300, 400, 500]), r = between(4, 25), s = T * r / 100;
        if (!Number.isInteger(s)) return null;
        return { text: `소금 ${b(s + ' g')}을 물 ${b(T - s + ' g')}에 모두 녹여 소금물을 만들었어요. 소금물 양에 대한 소금 양의 비율은 몇 %일까요?`, answer100: r * 100, unit: '%' };
      }
      const T = pick([100, 200, 300, 400]), r1 = pick([10, 12, 15, 20, 25, 30]), s = T * r1 / 100, T2 = pick([150, 200, 250, 300, 400, 500, 600, 800]);
      if (!Number.isInteger(s) || T2 <= T || (s * 100) % T2) return null;
      return { text: `소금 양의 비율이 ${b(r1 + '%')}인 소금물 ${b(T + ' g')}에 물 ${b(T2 - T + ' g')}을 더 넣었어요. 새로 만든 소금물 양에 대한 소금 양의 비율은 몇 %일까요?`, answer100: s * 100 / T2 * 100, unit: '%' };
    },
    rateCompare() {         // 두 반 비율(%)의 차
      const n1 = pick([20, 25, 50]), n2 = pick([20, 25, 50]), k1 = between(1, n1 - 1), k2 = between(1, n2 - 1);
      const p1 = k1 * 100 / n1, p2 = k2 * 100 / n2;
      if (!Number.isInteger(p1) || !Number.isInteger(p2) || p1 === p2) return null;
      return { text: `가 반은 ${b(n1 + '명')} 중 ${b(k1 + '명')}, 나 반은 ${b(n2 + '명')} 중 ${b(k2 + '명')}이 줄넘기 인증을 받았어요. 반 학생 수에 대한 인증을 받은 학생 수의 비율은 어느 반이 몇 % 더 높을까요? (몇 %인지 수만 쓰세요)`, answer100: Math.abs(p1 - p2) * 100, unit: '%' };
    },
  },

  // ---------- 1학기 5단원: 여러 가지 그래프 ----------
  g6s1u5: {
    missingPctCount() {     // 빠진 백분율 → 학생 수
      const names = shuffle(['축구', '야구', '농구', '수영', '배구', '탁구']).slice(0, 4), ps = percents(4, 10), k = between(0, 3), N = pick([20, 40, 60, 80, 100, 200, 300, 400]);
      if ((N * ps[k]) % 100) return null;
      const list = names.map((nm, i) => `${nm} ${i === k ? '□' : ps[i]}%`).join(', ');
      return { text: `좋아하는 운동을 조사하여 원그래프로 나타냈어요. (${list}) 조사한 학생이 모두 ${b(N + '명')}일 때 ${b(names[k])}${K.J(names[k], '을를')} 좋아하는 학생은 몇 명일까요?`, answer100: N * ps[k], unit: '명' };
    },
    diffCount() {           // 가장 많은 항목 − 가장 적은 항목 (명)
      const names = shuffle(['사과', '포도', '딸기', '수박', '귤', '참외']).slice(0, 4), ps = percents(4, 10), N = pick([40, 60, 80, 120, 200, 300, 500]);
      const hi = Math.max(...ps), lo = Math.min(...ps);
      if (hi === lo || ps.filter(p => p === hi).length > 1 || ps.filter(p => p === lo).length > 1 || (N * (hi - lo)) % 100) return null;
      const list = names.map((nm, i) => `${nm} ${ps[i]}%`).join(', ');
      return { text: `학생 ${b(N + '명')}이 좋아하는 과일을 조사하여 띠그래프로 나타냈어요. (${list}) 가장 많은 학생이 좋아하는 과일은 가장 적은 학생이 좋아하는 과일보다 몇 명 더 많을까요?`, answer100: N * (hi - lo), unit: '명' };
    },
    bandLength() {          // 두 항목을 합한 띠의 길이
      const names = shuffle(['봄', '여름', '가을', '겨울']), ps = percents(4, 10), L = pick([10, 20, 30, 40, 50]), [i, j] = shuffle([0, 1, 2, 3]).slice(0, 2);
      const list = names.map((nm, x) => `${nm} ${ps[x]}%`).join(', ');
      return { text: `좋아하는 계절을 조사한 비율이 ${list}예요. 전체 길이가 ${b(L + ' cm')}인 띠그래프로 나타낼 때 ${b(names[i])}${K.J(names[i], '과와')} ${b(names[j])}${K.J(names[j], '이가')} 차지하는 길이를 합하면 몇 cm일까요?`, answer100: L * (ps[i] + ps[j]), unit: 'cm' };
    },
    pictoTotal() {          // 그림그래프 전체 합
      const big = pick([100, 1000]), small = big / 10, unit = big === 100 ? '명' : 'kg', place = big === 100 ? '마을' : '농장';
      const rows = ['가', '나', '다', '라'].map(x => ({ name: `${x} ${place}`, B: between(1, 5), S: between(0, 9) }));
      const total = rows.reduce((a, r) => a + r.B * big + r.S * small, 0);
      const list = rows.map(r => `${r.name}: 큰 그림 ${r.B}개, 작은 그림 ${r.S}개`).join(' / ');
      return { text: `그림그래프에서 큰 그림은 ${b(big + unit)}, 작은 그림은 ${b(small + unit)}을 나타내요.<br>${list}<br>네 ${place}의 ${unit === '명' ? '학생 수' : '감자 생산량'}를 모두 더하면 몇 ${unit}일까요?`, answer100: total * 100, unit };
    },
  },

  // ---------- 1학기 6단원: 직육면체의 부피와 겉넓이 ----------
  g6s1u6: {
    cubeSurfaceToVolume() {
      const a = between(2, 10);
      return { text: `겉넓이가 ${b(6 * a * a + ' cm²')}인 정육면체가 있어요. 이 정육면체의 부피는 몇 cm³일까요?`, answer100: a * a * a * 100, unit: 'cm³' };
    },
    volumeToSurface() {
      const a = between(2, 10), bb = between(2, 8), c = between(2, 10);
      return { text: `부피가 ${b(a * bb * c + ' cm³')}인 직육면체의 가로가 ${b(a + ' cm')}, 세로가 ${b(bb + ' cm')}예요. 이 직육면체의 겉넓이는 몇 cm²일까요?`, answer100: 2 * (a * bb + bb * c + c * a) * 100, unit: 'cm²' };
    },
    mixedUnits() {          // m와 cm가 섞인 직육면체 → m³
      const a = between(1, 4), bb = between(3, 30) * 10, c = between(3, 30) * 10;
      if (bb % 100 === 0 && c % 100 === 0) return null;
      return { text: `가로가 ${b(a + ' m')}, 세로가 ${b(bb + ' cm')}, 높이가 ${b(c + ' cm')}인 직육면체의 부피는 몇 m³일까요?`, answer100: a * bb * c / 100, unit: 'm³' };
    },
    joinedCubes() {         // 정육면체 k개를 한 줄로 붙인 직육면체의 겉넓이
      const a = between(2, 9), k = between(2, 4);
      return { text: `한 모서리의 길이가 ${b(a + ' cm')}인 정육면체 ${b(k + '개')}를 한 줄로 빈틈없이 이어 붙여 직육면체를 만들었어요. 만든 직육면체의 겉넓이는 몇 cm²일까요?`, answer100: (4 * k + 2) * a * a * 100, unit: 'cm²' };
    },
  },

  // ---------- 2학기 1단원: 분수의 나눗셈 (분수 ÷ 분수) ----------
  g6s2u1: {
    unknownMul() {          // □ × c/d = a/b → □ ÷ e/f
      const [a, bb] = properFrac(2, 9), [c, d] = properFrac(2, 9), [e, f] = properFrac(2, 7);
      const N = a * d * f, D = bb * c * e, g = gcd(N, D);
      if (N / g > 150 || D / g > 150) return null;
      return { text: `어떤 수에 ${b(fr(c, d))}${K.J(c, '을를')} 곱했더니 ${b(fr(a, bb))}${K.J(a, '이가')} 되었어요. 어떤 수를 ${b(fr(e, f))}${K.RO(e)} 나눈 몫을 기약분수로 나타내세요.`, frac: { n: N, d: D } };
    },
    paintRate() {           // 단위량 구하기 → 필요한 양
      const [a, bb] = properFrac(2, 9), [c, d] = properFrac(2, 9), W = between(2, 6);
      if (bb === d) return null;
      const N = W * d * a, D = c * bb, g = gcd(N, D);
      if (N / g > 150 || D / g > 150) return null;
      return { text: `페인트 ${b(fr(a, bb) + ' L')}로 벽 ${b(fr(c, d) + ' m²')}를 칠할 수 있어요. 같은 빠르기로 벽 ${b(W + ' m²')}를 칠하려면 페인트는 몇 L 필요할까요? (기약분수로 나타내세요)`, frac: { n: N, d: D }, unit: 'L' };
    },
    mixedChain() {          // 대분수 ÷ 분수 ÷ 분수
      const w = between(1, 3), [n1, d1] = properFrac(2, 6), [n2, d2] = properFrac(2, 6), [n3, d3] = properFrac(2, 5);
      const A = w * d1 + n1, N = A * d2 * d3, D = d1 * n2 * n3, g = gcd(N, D);
      if (N / g > 200 || D / g > 60) return null;
      return { text: `${b(mixed(w, n1, d1) + ' ÷ ' + fr(n2, d2) + ' ÷ ' + fr(n3, d3))}의 몫을 기약분수로 나타내세요.`, frac: { n: N, d: D } };
    },
  },

  // ---------- 2학기 2단원: 소수의 나눗셈 (소수 ÷ 소수) ----------
  g6s2u2: {
    wrongCalc() {           // 나누어야 할 것을 곱함 → 바르게 계산
      const v = pick([2, 4, 5, 6, 8, 12, 15, 16, 24, 25]), k = between(2, 30), V = dec(v, 1), X = k * v * v;   // X: 1/100 단위
      if (X > 99999) return null;
      return { text: `어떤 수를 ${b(V)}${K.RO(V)} 나누어야 할 것을 잘못하여 ${b(V)}${K.J(V, '을를')} 곱했더니 ${b(dec(X, 2))}${K.J(dec(X, 2), '이가')} 되었어요. 바르게 계산한 값을 구하세요.`, answer100: k * 100 };
    },
    fuel() {                // 연비 구하기 → 필요한 양
      const r = between(8, 16), v = between(12, 49), w = between(12, 99);
      if (v % 10 === 0 || w % 10 === 0 || v === w) return null;
      const D = r * v, E = r * w;           // 1/10 단위
      return { text: `휘발유 ${b(dec(v, 1) + ' L')}로 ${b(dec(D, 1) + ' km')}를 가는 자동차가 있어요. 이 자동차가 같은 빠르기로 휘발유를 써서 ${b(dec(E, 1) + ' km')}를 가려면 휘발유는 몇 L 필요할까요?`, answer100: w * 10, unit: 'L' };
    },
    rectSide() {            // 넓이 ÷ 가로 = 세로 → 둘레
      const v = between(12, 49), k = between(12, 99);
      if (v % 10 === 0 || k % 10 === 0) return null;
      return { text: `넓이가 ${b(dec(v * k, 2) + ' m²')}인 직사각형의 가로가 ${b(dec(v, 1) + ' m')}예요. 이 직사각형의 둘레는 몇 m일까요?`, answer100: 2 * (v + k) * 10, unit: 'm' };
    },
  },

  // ---------- 2학기 3단원: 공간과 입체 (쌓기나무) ----------
  g6s2u3: {
    paintFaces() {          // 겉면을 칠한 정육면체 쌓기나무
      const n = between(3, 5), ask = pick(['3', '2', '1', '0']);
      const ans = { 3: 8, 2: 12 * (n - 2), 1: 6 * (n - 2) * (n - 2), 0: (n - 2) ** 3 }[ask];
      const what = { 3: '세 면이 색칠된', 2: '두 면만 색칠된', 1: '한 면만 색칠된', 0: '어느 면도 색칠되지 않은' }[ask];
      return { text: `쌓기나무 ${b(n ** 3 + '개')}로 한 모서리에 ${b(n + '개')}씩 놓이는 정육면체 모양을 만들고, 바닥을 포함한 겉면 전체에 물감을 칠했어요. ${b(what)} 쌓기나무는 몇 개일까요?`, answer100: ans * 100, unit: '개' };
    },
    pyramidStack() {        // 1×1, 2×2, … n×n 층 쌓기
      const n = between(3, 6);
      let total = 0; for (let k = 1; k <= n; k++) total += k * k;
      return { text: `쌓기나무를 맨 위층에 ${b('1개')}, 그 아래층에 ${b('2×2개')}, 그 아래층에 ${b('3×3개')}, …와 같이 규칙적으로 쌓았더니 모두 ${b(n + '층')}이 되었어요. 사용한 쌓기나무는 모두 몇 개일까요?`, answer100: total * 100, unit: '개' };
    },
    cubeComplete() {        // 직육면체 → 가장 작은 정육면체
      const dims = [between(1, 5), between(1, 5), between(1, 5)], M = Math.max(...dims);
      if (M < 3 || new Set(dims).size === 1) return null;
      const [a, bb, c] = dims;
      return { text: `쌓기나무로 가로 ${b(a + '개')}, 세로 ${b(bb + '개')}, 높이 ${b(c + '개')}인 직육면체 모양을 만들었어요. 이 모양에 쌓기나무를 더 쌓아서 가장 작은 정육면체 모양을 만들려면 쌓기나무는 몇 개 더 필요할까요?`, answer100: (M ** 3 - a * bb * c) * 100, unit: '개' };
    },
    stairs() {              // 계단 모양 여러 줄
      const n = between(3, 7), m = between(2, 4), total = m * n * (n + 1) / 2;
      return { text: `쌓기나무로 1층에 ${b(n + '개')}, 2층에 ${b(n - 1 + '개')}, … 위로 갈수록 1개씩 줄어들어 맨 위층에 1개가 놓이는 계단 모양을 만들었어요. 똑같은 계단 모양을 ${b(m + '줄')} 나란히 붙였다면 쌓기나무는 모두 몇 개일까요?`, answer100: total * 100, unit: '개' };
    },
  },

  // ---------- 2학기 4단원: 비례식과 비례배분 ----------
  g6s2u4: {
    reverseDistribute() {   // 차이를 알 때 전체 구하기
      const p = between(2, 9), q = between(1, p - 1), t = between(2, 12);
      if (gcd(p, q) !== 1 || p + q > 13) return null;
      const [x, y, thing, u] = pick([['형', '동생', '구슬', '개'], ['언니', '동생', '색종이', '장'], ['가 모둠', '나 모둠', '사탕', '개']]);
      return { text: `${K.Jw(x, '과와')} ${K.Jw(y, '이가')} ${thing}${K.J(thing, '을를')} ${b(p + ' : ' + q)}${K.RO(q)} 나누어 가졌더니 ${K.Jw(x, '이가')} ${y}보다 ${b((p - q) * t + u)} 더 많이 가졌어요. ${K.Jw(thing, '은는')} 모두 몇 ${u}일까요?`, answer100: (p + q) * t * 100, unit: u };
    },
    gears() {               // 맞물린 톱니바퀴
      const A = between(3, 12) * 4, B = between(3, 12) * 4, X = between(2, 15);
      if (A === B || (A * X) % B) return null;
      return { text: `톱니 수가 ${b(A + '개')}인 톱니바퀴 ㉮와 톱니 수가 ${b(B + '개')}인 톱니바퀴 ㉯가 서로 맞물려 돌아가고 있어요. ㉮가 ${b(X + '바퀴')} 도는 동안 ㉯는 몇 바퀴 돌까요?`, answer100: A * X / B * 100, unit: '바퀴' };
    },
    mapScale() {            // 축척
      const S = pick([10000, 20000, 25000, 50000, 100000]), x = between(2, 12);
      const label = String(S).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return { text: `실제 거리를 ${b('1 : ' + label)}의 비로 줄여서 그린 지도가 있어요. 이 지도에서 ${b(x + ' cm')}인 거리는 실제로 몇 km일까요?`, answer100: x * S / 1000, unit: 'km' };
    },
    threeShare() {          // 세 사람 비례배분
      const p = between(1, 5), q = between(1, 5), r = between(1, 5), t = between(2, 10) * pick([1, 1, 100]);
      if (new Set([p, q, r]).size < 2 || gcd(gcd(p, q), r) !== 1) return null;
      const u = t >= 100 ? '원' : '개', thing = u === '원' ? '용돈' : '구슬', who = between(0, 2), names = ['가은', '나래', '다솜'], share = [p, q, r][who] * t;
      return { text: `${thing} ${b((p + q + r) * t + u)}${K.J(u, '을를')} ${names[0]}, ${names[1]}, ${K.Jw(names[2], '이가')} ${b(p + ' : ' + q + ' : ' + r)}${K.RO(r)} 나누어 가지려고 해요. ${K.Jw(names[who], '은는')} 몇 ${u}${K.J(u, '을를')} 가질까요?`, answer100: share * 100, unit: u };
    },
  },

  // ---------- 2학기 5단원: 원의 넓이 (원주율 3.1 또는 3만) ----------
  //  종류를 더하거나 빼면 아래 KIND_LESSONS에도 꼭 적어 주세요 (몇 차시에 나올지)
  g6s2u5: {
    // ----- 1차시: 원주와 지름의 관계 (문제 글에 '원주율'이라는 말을 쓰지 않아요) -----
    piMeasure() {           // 반지름 → 지름 → (원주) ÷ (지름)
      const [r, q] = pick(MEASURE_CASES), item = pick(MEASURE_ITEMS);
      return { text: `둥근 ${item}의 반지름과 원주를 재었더니 반지름이 ${b(r + ' cm')}, 원주가 ${b(h2s(2 * r * q) + ' cm')}였어요.<br>지름을 먼저 구한 다음, (원주) ÷ (지름)을 계산하여 소수로 나타내세요.`, answer100: q };
    },
    // ----- 2~3차시: 원주, 지름 -----
    semiPerimeter() {       // 반원의 둘레 = 곡선 + 지름
      const P = pick(PI_LIST), d = between(2, 10) * 2;
      return { text: `지름이 ${b(d + ' cm')}인 반원이 있어요. 이 반원의 둘레(곡선 부분과 지름을 합한 길이)는 몇 cm일까요? ${piNote(P)}`, figs: [{ svg: semiFig(d), cap: '곡선 부분 = 원주의 반' }], answer100: d * P / 2 + d * 100, unit: 'cm' };
    },
    trackPerimeter() {      // 직사각형 + 양쪽 반원 (운동장 모양)의 둘레
      const P = pick(PI_LIST), a = between(2, 8) * 5, d = between(2, 10) * 2;
      return { text: `가로가 ${b(a + ' cm')}, 세로가 ${b(d + ' cm')}인 직사각형의 양쪽 끝에 세로를 지름으로 하는 반원을 붙여 운동장 모양을 만들었어요. 이 도형의 둘레는 몇 cm일까요? ${piNote(P)}`,
        figs: [{ svg: trackFig(a, d), cap: '직사각형 양쪽에 반원 2개' }], answer100: 2 * a * 100 + d * P, unit: 'cm' };
    },
    // ----- 4차시: 원의 넓이 어림하기 (원의 넓이 공식을 쓰지 않아요) -----
    estimateGap() {         // 원 밖·원 안 정사각형 넓이의 차 / 합 / 평균
      const d = between(2, 10) * 2, out = d * d * 100, inn = out / 2;
      const [what, ans] = pick([['차는', out - inn], ['합은', out + inn], ['평균은', (out + inn) / 2]]);
      return { text: `지름이 ${b(d + ' cm')}인 원의 밖과 안에 정사각형을 꼭 맞게 그렸어요. 원 밖의 정사각형은 한 변의 길이가 원의 지름과 같고, 원 안의 정사각형은 두 대각선의 길이가 원의 지름과 같아요. 두 정사각형의 넓이의 ${b(what)} 몇 cm²일까요?`,
        figs: [{ svg: inOutSquareFig(d), cap: '원 밖의 정사각형과 원 안의 정사각형' }], answer100: ans, unit: 'cm²' };
    },
    // ----- 5차시: 원의 넓이 구하는 방법 (잘게 잘라 붙인 직사각형) -----
    methodRect() {          // 직사각형의 가로 또는 둘레 → 넓이 (가로 = 원주의 반, 세로 = 반지름)
      const P = pick(PI_LIST), r = between(2, 10);
      if (Math.random() < 0.5) return { text: `원을 한없이 잘게 잘라 이어 붙여 직사각형을 만들었더니 가로가 ${b(h2s(r * P) + ' cm')}가 되었어요. 이 직사각형의 넓이는 몇 cm²일까요? ${piNote(P)}`, answer100: r * r * P, unit: 'cm²' };
      return { text: `반지름이 ${b(r + ' cm')}인 원을 한없이 잘게 잘라 이어 붙여 직사각형을 만들었더니 둘레가 ${b(h2s(2 * r * P + 2 * r * 100) + ' cm')}가 되었어요. 이 직사각형의 넓이는 몇 cm²일까요? ${piNote(P)}`, answer100: r * r * P, unit: 'cm²' };
    },
    // ----- 6차시: 원의 넓이 구하기 (원 한 개의 넓이만, 복합 도형은 7차시) -----
    circumToArea() {        // 원주 → 반지름 → 넓이
      const P = pick(PI_LIST), r = between(2, 12);
      return { text: `원주가 ${b(h2s(2 * r * P) + ' cm')}인 원의 넓이는 몇 cm²일까요? ${piNote(P)}`, answer100: r * r * P, unit: 'cm²' };
    },
    areaToCircum() {        // 넓이 → 반지름 → 원주
      const P = pick(PI_LIST), r = between(2, 10);
      return { text: `넓이가 ${b(h2s(r * r * P) + ' cm²')}인 원의 원주는 몇 cm일까요? ${piNote(P)}`, answer100: 2 * r * P, unit: 'cm' };
    },
    wireCircleArea() {      // 철사 길이 → 원 한 개의 원주 → 반지름 → 넓이
      const P = pick(PI_LIST), r = between(2, 8), k = between(2, 3), wire = pick(['철사', '끈']);
      return { text: `길이가 ${b(h2s(k * 2 * r * P) + ' cm')}인 ${K.Jw(wire, '을를')} 겹치지 않게 남김없이 모두 사용하여 크기가 같은 원 ${b(k + '개')}를 만들었어요. 원 한 개의 넓이는 몇 cm²일까요? ${piNote(P)}`, answer100: r * r * P, unit: 'cm²' };
    },
    radiusChangeArea() {    // 반지름을 늘린 새 원의 넓이
      const P = pick(PI_LIST);
      if (Math.random() < 0.5) {
        const r1 = between(2, 8), add = between(1, 4), r = r1 + add;
        return { text: `지름이 ${b(2 * r1 + ' cm')}인 원이 있어요. 이 원의 반지름을 ${b(add + ' cm')} 더 길게 늘려 새로운 원을 만들었어요. 새로 만든 원의 넓이는 몇 cm²일까요? ${piNote(P)}`, answer100: r * r * P, unit: 'cm²' };
      }
      const r = between(2, 6);
      return { text: `넓이가 ${b(h2s(r * r * P) + ' cm²')}인 원이 있어요. 이 원의 반지름을 ${b('2배')}로 늘려 새로운 원을 만들었어요. 새로 만든 원의 넓이는 몇 cm²일까요? ${piNote(P)}`, answer100: 4 * r * r * P, unit: 'cm²' };
    },
    // ----- 7차시: 여러 가지 원의 넓이 (복합 도형 · 색칠한 부분) -----
    trackArea() {           // 직사각형 + 양쪽 반원 (운동장 모양)의 넓이
      const P = pick(PI_LIST), a = between(2, 8) * 5, d = between(2, 10) * 2, r = d / 2;
      return { text: `가로가 ${b(a + ' cm')}, 세로가 ${b(d + ' cm')}인 직사각형의 양쪽 끝에 세로를 지름으로 하는 반원을 붙여 운동장 모양을 만들었어요. 이 도형의 넓이는 몇 cm²일까요? ${piNote(P)}`,
        figs: [{ svg: trackFig(a, d), cap: '직사각형 양쪽에 반원 2개' }], answer100: a * d * 100 + r * r * P, unit: 'cm²' };
    },
    leaf() {                // 정사각형 안 두 개의 원의 1/4 → 나뭇잎 모양
      const P = pick(PI_LIST), a = between(2, 10) * 2;
      return { text: `한 변이 ${b(a + ' cm')}인 정사각형 안에, 정사각형의 마주 보는 두 꼭짓점을 각각 중심으로 하고 반지름이 ${b(a + ' cm')}인 원의 일부(원의 1/4)를 2개 그렸어요. 두 곡선으로 둘러싸인 색칠한 부분의 넓이는 몇 cm²일까요? ${piNote(P)}`,
        figs: [{ svg: leafFig(a), cap: '(원의 1/4 넓이) × 2 − (정사각형 넓이)' }], answer100: a * a * P / 2 - a * a * 100, unit: 'cm²' };
    },
    rectMinusCircles() {    // 직사각형 − 꼭 맞는 원 2개
      const P = pick(PI_LIST), r = between(2, 10);
      return { text: `가로가 ${b(4 * r + ' cm')}, 세로가 ${b(2 * r + ' cm')}인 직사각형 안에 지름이 ${b(2 * r + ' cm')}인 크기가 같은 원 ${b('2개')}가 꼭 맞게 들어 있어요. 색칠한 부분(직사각형에서 원 2개를 뺀 부분)의 넓이는 몇 cm²일까요? ${piNote(P)}`,
        figs: [{ svg: rectCirclesFig(r), cap: '(직사각형 넓이) − (원의 넓이) × 2' }], answer100: r * r * (800 - 2 * P), unit: 'cm²' };
    },
  },

  // ---------- 2학기 6단원: 원기둥, 원뿔, 구 (원주율 3.1 또는 3만) ----------
  g6s2u6: {
    netPerimeter() {        // 원기둥 전개도 옆면의 둘레
      const P = pick(PI_LIST), r = between(2, 10), h = between(3, 15);
      return { text: `밑면의 반지름이 ${b(r + ' cm')}, 높이가 ${b(h + ' cm')}인 원기둥의 전개도를 그렸어요. 전개도에서 옆면(직사각형)의 둘레는 몇 cm일까요? ${piNote(P)}`, answer100: 2 * (2 * r * P + h * 100), unit: 'cm' };
    },
    rotateRectSide() {      // 직사각형을 돌려 만든 원기둥의 옆면 넓이
      const P = pick(PI_LIST), a = between(2, 8), h = between(3, 12);
      return { text: `가로가 ${b(a + ' cm')}, 세로가 ${b(h + ' cm')}인 직사각형을 세로를 기준으로 한 바퀴 돌려 원기둥을 만들었어요. 이 원기둥의 전개도에서 옆면의 넓이는 몇 cm²일까요? ${piNote(P)}`, answer100: 2 * a * P * h, unit: 'cm²' };
    },
    sphereSection() {       // 구를 중심을 지나게 자른 면의 넓이
      const P = pick(PI_LIST), d = between(2, 10) * 2;
      return { text: `지름이 ${b(d + ' cm')}인 구를 구의 중심을 지나는 평면으로 잘랐어요. 잘린 면(원)의 넓이는 몇 cm²일까요? ${piNote(P)}`, answer100: (d / 2) * (d / 2) * P, unit: 'cm²' };
    },
    coneFront() {           // 원뿔: 앞에서 본 모양의 둘레 / 밑면의 둘레
      const [r, h, l] = pick([[3, 4, 5], [6, 8, 10], [5, 12, 13], [9, 12, 15], [8, 15, 17], [4, 3, 5], [8, 6, 10], [12, 9, 15]]);
      if (Math.random() < 0.5) return { text: `밑변이 ${b(r + ' cm')}, 높이가 ${b(h + ' cm')}, 빗변이 ${b(l + ' cm')}인 직각삼각형을 높이를 기준으로 한 바퀴 돌려 원뿔을 만들었어요. 이 원뿔을 앞에서 본 모양(이등변삼각형)의 둘레는 몇 cm일까요?`, answer100: (2 * l + 2 * r) * 100, unit: 'cm' };
      const P = pick(PI_LIST);
      return { text: `밑변이 ${b(r + ' cm')}, 높이가 ${b(h + ' cm')}, 빗변이 ${b(l + ' cm')}인 직각삼각형을 높이를 기준으로 한 바퀴 돌려 원뿔을 만들었어요. 이 원뿔의 밑면의 둘레는 몇 cm일까요? ${piNote(P)}`, answer100: 2 * r * P, unit: 'cm' };
    },
  },
};

// 각 단원의 보너스 종류 목록
const BONUS_KINDS = Object.freeze(Object.fromEntries(Object.entries(GEN).map(([u, g]) => [u, Object.freeze(Object.keys(g))])));

// 단원 ID 목록 정리 ('g6s1u1:natDiv'처럼 차시 ID를 넣어도 단원으로 바꿈), 비어 있으면 전 단원
function validBonusUnits(unitIds) {
  const set = new Set((Array.isArray(unitIds) ? unitIds : []).map(x => String(x).split(':')[0]));
  const out = ALL_UNITS.filter(u => set.has(u) && GEN[u]);
  return out.length ? out : ALL_UNITS.slice();
}

// 보너스 종류 → 나와도 되는 차시 (아직 안 배운 차시 문제가 나오지 않게)
//  · 여기에 없는 단원은 차시를 가리지 않고 그 단원의 모든 종류가 나와요
const KIND_LESSONS = Object.freeze({
  g6s2u5: Object.freeze({
    piMeasure: ['pi'],
    semiPerimeter: ['circum', 'diameter'], trackPerimeter: ['circum', 'diameter'],
    estimateGap: ['estimate'],
    methodRect: ['method'],
    circumToArea: ['area'], areaToCircum: ['area'], wireCircleArea: ['area'], radiusChangeArea: ['area'],
    trackArea: ['shapes'], leaf: ['shapes'], rectMinusCircles: ['shapes'],
  }),
});

// 차시 ID(또는 단원 ID) 목록 → { 단원 ID: 나올 수 있는 보너스 종류 목록 }
//  · 차시 ID로 고른 단원은 그 차시의 종류만, 단원 ID만 있거나 모르는 차시면 그 단원 전체
function allowedKindsByUnit(lessonOrUnitIds) {
  const ids = (Array.isArray(lessonOrUnitIds) ? lessonOrUnitIds : []).map(String);
  const out = {};
  for (const u of validBonusUnits(ids)) {
    const map = KIND_LESSONS[u];
    const types = new Set(ids.map(s => Lessons.LESSON_BY_ID[s]).filter(L => L && L.unitId === u).map(L => L.type));
    const kinds = map && types.size ? BONUS_KINDS[u].filter(k => (map[k] || []).some(t => types.has(t))) : [];
    out[u] = kinds.length ? kinds : BONUS_KINDS[u].slice();
  }
  return out;
}

// 단원·종류를 정해서 보너스 문제 1개 (정답 포함 — 서버에만 보관)
function makeBonusOf(unitId, kind) {
  const g = GEN[unitId] && GEN[unitId][kind];
  if (!g) throw new Error('알 수 없는 보너스 문제예요: ' + unitId + '/' + kind);
  const L0 = Lessons.UNIT_LESSONS[unitId][0];
  for (let t = 0; t < 300; t++) {
    const raw = g();
    if (!raw) continue;
    const p = {
      id: Lessons.newId('hb'), isBonus: true,
      lessonId: null, unitId, type: `bonus:${kind}`, kind, no: 0,
      label: `보너스 심화 · ${L0.chapter}`, chapter: L0.chapter,
      text: raw.text, figs: raw.figs || [], unit: raw.unit || '',
      options: null, choices: null, inputType: 'number',
    };
    return Lessons.attachAnswer(p, raw.frac ? { frac: raw.frac } : { answer100: raw.answer100 });
  }
  throw new Error('보너스 문제를 만들지 못했어요: ' + unitId + '/' + kind);
}

// 선택한 차시(단원) 중에서 보너스 문제 1개 (모둠마다 셔플 주머니로 단원·종류가 골고루, 모둠끼리 다른 문제)
//  · lessonOrUnitIds: 차시 ID('g6s2u5:area') 또는 단원 ID('g6s2u5') 목록
//  · teamState: 모둠마다 하나씩 두는 객체 (bonusBag, bonusBagKey를 기억)
//  · opts.avoidTexts: 다른 모둠이 이번에 받은 문제 글 → 같은 문제 피함
function makeBonusProblem(lessonOrUnitIds, teamState, opts = {}) {
  const allowed = allowedKindsByUnit(lessonOrUnitIds), units = Object.keys(allowed);
  const st = teamState && typeof teamState === 'object' ? teamState : {};
  const key = units.map(u => `${u}:${allowed[u].join('+')}`).join(',');   // 차시 선택이 바뀌면 주머니를 새로 만들어요
  if (st.bonusBagKey !== key || !Array.isArray(st.bonusBag) || !st.bonusBag.length) {
    st.bonusBagKey = key;
    // 단원을 먼저 골고루 섞고, 단원마다 종류를 하나씩 → 한 단원만 반복되지 않게
    const perUnit = units.map(u => shuffle(allowed[u].slice()).map(k => [u, k]));
    const bag = [];
    for (let i = 0; perUnit.some(a => a.length); i++) for (const a of shuffle(perUnit.slice())) if (a.length) bag.push(a.shift());
    st.bonusBag = bag.reverse();                  // pop()으로 앞에서부터 꺼내지게
  }
  const [unitId, kind] = st.bonusBag.pop();
  const avoid = new Set(Array.isArray(opts.avoidTexts) ? opts.avoidTexts : opts.avoidTexts instanceof Set ? [...opts.avoidTexts] : []);
  let p = makeBonusOf(unitId, kind);
  for (let t = 0; t < 8 && avoid.has(p.text); t++) p = makeBonusOf(unitId, kind);
  return p;
}

// 학생에게 보낼 보너스 문제 (정답 제거, isBonus: true)
function publicBonusProblem(p) {
  const v = Lessons.publicProblem(p);
  if (v) v.isBonus = true;
  return v;
}
// 채점·정답 표시는 차시 문제와 똑같은 규칙
const checkBonusAnswer = (p, value) => Lessons.checkAnswer(p, value);
const formatBonusAnswer = p => Lessons.formatAnswer(p);
const formatBonusAnswerHtml = p => Lessons.formatAnswerHtml(p);

module.exports = {
  BONUS_KINDS, KIND_LESSONS, validBonusUnits, allowedKindsByUnit, makeBonusOf, makeBonusProblem,
  publicBonusProblem, checkBonusAnswer, formatBonusAnswer, formatBonusAnswerHtml,
};
