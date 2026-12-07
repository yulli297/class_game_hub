/* =============================================================
   수학 땅 따먹기 — 교사·학생 화면 공용 모듈 (window.HexCommon)
   · 모둠 색상 · 특수 효과 아이콘 · 육각 좌표 계산 · SVG 육각 보드 그리기
   · 문제 그리기(분수·그림·가나다라 참조 카드) · 효과음 · 시간 표시
   · 서버(hexGrid.js)와 같은 규칙으로 '고를 수 있는 칸'을 계산해요
   ============================================================= */
(function () {
  'use strict';

  /* ---------- 글자 안전하게 (사용자 입력은 꼭 이걸로) ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------- 모둠 색상 (1~6모둠) ---------- */
  const TEAMS = [
    null,
    { id: 1, color: '코랄 레드',     main: '#E05A47', light: '#FCE7E3', dark: '#B23A2A' },
    { id: 2, color: '코발트 블루',   main: '#2E7CF6', light: '#E3EEFE', dark: '#1B57B8' },
    { id: 3, color: '에메랄드 그린', main: '#1F9D6A', light: '#DDF3EA', dark: '#137350' },
    { id: 4, color: '앰버 골드',     main: '#D98A1C', light: '#FBEEDB', dark: '#A3650F' },
    { id: 5, color: '로열 바이올렛', main: '#7C52D9', light: '#ECE5FB', dark: '#5634A8' },
    { id: 6, color: '틸 시안',       main: '#0E9AA7', light: '#DBF3F5', dark: '#08707A' },
  ];
  const NO_TEAM = { id: 0, color: '', main: '#94A3B8', light: '#F1F5F9', dark: '#64748B' };
  const team = id => TEAMS[Number(id)] || NO_TEAM;
  // style="--tc:…;--tl:…;--td:…" 로 쓰는 CSS 변수 묶음
  const teamVars = id => { const t = team(id); return `--tc:${t.main};--tl:${t.light};--td:${t.dark}`; };
  const teamNum = (id, cls = '') => `<span class="team-num ${cls}" style="${teamVars(id)}">${Number(id) || '?'}</span>`;

  /* ---------- 특수 효과 (보너스 라운드) ---------- */
  const ICON_SVG = {
    // 한 칸 추가 점령: 육각형 두 개 + 더하기
    extra_now: '<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="fxg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34C38F"/><stop offset="1" stop-color="#137350"/></linearGradient></defs>'
      + '<circle cx="32" cy="32" r="30" fill="#E8F8F0" stroke="#1F9D6A" stroke-width="2.5"/>'
      + '<polygon points="22,14 32,19.5 32,30.5 22,36 12,30.5 12,19.5" fill="#CBD5E1" stroke="#94A3B8" stroke-width="1.5"/>'
      + '<polygon points="40,28 50,33.5 50,44.5 40,50 30,44.5 30,33.5" fill="url(#fxg1)" stroke="#0F5F42" stroke-width="1.5"/>'
      + '<path d="M40 33v12M34 39h12" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/></svg>',
    // 원격 점프: 곡선 화살표가 먼 육각형으로
    jump5: '<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="fxg2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5B9BFF"/><stop offset="1" stop-color="#1B57B8"/></linearGradient></defs>'
      + '<circle cx="32" cy="32" r="30" fill="#E8F0FE" stroke="#2E7CF6" stroke-width="2.5"/>'
      + '<polygon points="16,36 23,40 23,48 16,52 9,48 9,40" fill="#CBD5E1" stroke="#94A3B8" stroke-width="1.5"/>'
      + '<polygon points="47,16 55,20.5 55,29.5 47,34 39,29.5 39,20.5" fill="url(#fxg2)" stroke="#123F87" stroke-width="1.5"/>'
      + '<path d="M17 35 C 18 18, 30 12, 38 19" fill="none" stroke="#1E293B" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 5.5"/>'
      + '<path d="M33 15.5 L39 19.5 L33.5 23.5" fill="none" stroke="#1E293B" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<text x="47" y="28.5" font-size="10" font-weight="900" fill="#fff" text-anchor="middle" font-family="sans-serif">5</text></svg>',
    // 다음 턴 2칸: 겹친 육각형 + ×2
    double_next: '<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="fxg3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A07BFF"/><stop offset="1" stop-color="#5634A8"/></linearGradient></defs>'
      + '<circle cx="32" cy="32" r="30" fill="#F1EBFF" stroke="#7C52D9" stroke-width="2.5"/>'
      + '<polygon points="27,12 39,19 39,33 27,40 15,33 15,19" fill="#D9CCF7" stroke="#7C52D9" stroke-width="1.5"/>'
      + '<polygon points="35,22 47,29 47,43 35,50 23,43 23,29" fill="url(#fxg3)" stroke="#3E2385" stroke-width="1.5"/>'
      + '<text x="35" y="41" font-size="13" font-weight="900" fill="#fff" text-anchor="middle" font-family="sans-serif">×2</text>'
      + '<path d="M50 12 a6 6 0 1 1 -5 -3" fill="none" stroke="#5634A8" stroke-width="2.4" stroke-linecap="round"/><path d="M43 6.5 L45.5 9.5 L42 11" fill="none" stroke="#5634A8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  };
  const EFFECT_META = {
    extra_now: { id: 'extra_now', name: '한 칸 추가 점령', short: '이번 라운드 2칸 점령!', desc: '이번 라운드에 2칸을 점령해요. 고른 칸에 이어서 넓힐 수도 있어요.', color: '#1F9D6A', img: '', svg: ICON_SVG.extra_now },
    jump5: { id: 'jump5', name: '원격 점프', short: '5칸 이내 아무 빈 칸!', desc: '내 땅에서 5칸 이내라면 떨어진 빈 칸도 1칸 점령할 수 있어요.', color: '#2E7CF6', img: '', svg: ICON_SVG.jump5 },
    double_next: { id: 'double_next', name: '다음 턴 2칸 점령', short: '다음 라운드 2칸!', desc: '다음 라운드에 문제를 맞히면 2칸을 점령해요. (틀리면 사라져요)', color: '#7C52D9', img: '', svg: ICON_SVG.double_next },
  };
  const effectMeta = e => EFFECT_META[e && (e.id || e)] || null;

  /* ---------- 선택 이미지 (Stage 4) — 파일이 있을 때만 바꿔 끼워요. 없으면 SVG 그대로 ---------- */
  const imgCache = {};
  function tryImage(url) {
    if (!imgCache[url]) {
      imgCache[url] = new Promise(res => {
        const im = new Image();
        im.onload = () => res(im.naturalWidth > 0);
        im.onerror = () => res(false);
        im.src = url;
      });
    }
    return imgCache[url];
  }
  // [data-img] 가 붙은 요소 중 그림 파일이 실제로 있는 것만 <img>로 바꿔요
  function upgradeImages(root) {
    (root || document).querySelectorAll('[data-img]:not([data-img-done])').forEach(el => {
      el.setAttribute('data-img-done', '1');
      const url = el.getAttribute('data-img');
      tryImage(url).then(ok => {
        if (!ok || !el.isConnected) return;
        if (el.classList.contains('banner')) { el.style.backgroundImage = `url("${url}")`; el.classList.add('has-img'); return; }
        const im = document.createElement('img');
        im.src = url; im.alt = '';
        el.textContent = '';
        el.appendChild(im);
      });
    });
  }
  let ICON_SEQ = 0;
  function effectIcon(e, cls = '') {
    const m = effectMeta(e);
    if (!m) return '';
    // 그라데이션 id가 화면에 여러 번 겹치지 않게 아이콘마다 새 id
    const svg = m.svg.replace(/fxg(\d)/g, `fxg$1_${++ICON_SEQ}`);
    const dataImg = m.img ? ` data-img="${m.img}"` : '';
    return `<span class="fx-icon ${cls}"${dataImg} title="${esc(m.name)}">${svg}</span>`;
  }
  // 특수 효과 카드 (보너스 정답 때 '팡!' 공개)
  function fxCardHtml(e, { reveal = false, label = '보너스 특수 효과' } = {}) {
    const m = effectMeta(e);
    if (!m) return '';
    const desc = (e && e.desc) || m.desc;
    let burst = '';
    if (reveal) {
      const cols = ['#C89B3C', '#E05A47', '#2E7CF6', '#1F9D6A', '#7C52D9', '#FDE078'];
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2, d = 70 + (i % 3) * 30;
        burst += `<i style="--dx:${Math.round(Math.cos(a) * d)}px;--dy:${Math.round(Math.sin(a) * d)}px;background:${cols[i % cols.length]};animation-delay:${0.35 + (i % 4) * 0.04}s"></i>`;
      }
      burst = `<span class="burst">${burst}</span>`;
    }
    return `<div class="fx-card ${reveal ? 'reveal' : ''}" style="--fc:${m.color}">${burst}${effectIcon(m.id)}<div><div class="fx-k">★ ${esc(label)}</div><h4>${esc(m.name)}</h4><p>${esc(desc)}</p></div></div>`;
  }
  function effectBadge(e) {
    const m = effectMeta(e);
    return m ? `<span class="badge fx" style="color:${m.color}">${effectIcon(m.id, 'sm')}${esc(m.name)}</span>` : '';
  }

  /* ---------- 육각 좌표 (서버 hexGrid.js와 같은 규칙) ---------- */
  const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  const keyOf = (q, r) => `${q},${r}`;
  function parseKey(k) { const m = /^(-?\d+),(-?\d+)$/.exec(String(k)); return m ? { q: +m[1], r: +m[2] } : null; }
  const toQR = x => (typeof x === 'string' ? parseKey(x) : x);
  function hexDistance(a, b) {
    const A = toQR(a), B = toQR(b);
    if (!A || !B) return Infinity;
    const dq = A.q - B.q, dr = A.r - B.r;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  }
  function hexNeighbors(q, r) {
    if (typeof q === 'string' || (q && typeof q === 'object')) { const c = toQR(q); q = c.q; r = c.r; }
    return DIRS.map(([dq, dr]) => ({ q: q + dq, r: r + dr, key: keyOf(q + dq, r + dr) }));
  }
  // 공개 맵({tiles:[…]})을 key → tile 로 (같은 맵이면 다시 만들지 않아요)
  const idxCache = new WeakMap();
  function tileIndex(grid) {
    if (!grid || !Array.isArray(grid.tiles)) return {};
    let m = idxCache.get(grid);
    if (!m) { m = {}; for (const t of grid.tiles) m[t.key] = t; idxCache.set(grid, m); }
    return m;
  }

  /* 지금 고를 수 있는 칸 (서버 getClaimableKeys와 똑같이 계산)
     · 아무것도 안 골랐을 때: 서버가 보내 준 claimable 그대로
     · adjacent: 내 땅 + 이미 고른 칸에 붙은 빈 칸 (2칸 점령 때 연속 확장)
     · jump5   : 서버 claimable(5칸 이내)에서 이미 고른 칸만 빼기
     · 고를 칸이 하나도 없으면 맵의 모든 빈 칸 (고립 구제)
     반환: { keys: string[], isolated: boolean } */
  function computeNextClaimable(grid, teamId, mode, selectedKeys, serverBaseClaimable, jumpDist) {
    const idx = tileIndex(grid);
    const sel = new Set((selectedKeys || []).map(String));
    const empties = (grid && grid.tiles ? grid.tiles : []).filter(t => t.owner === 0 && !sel.has(t.key)).map(t => t.key);
    if (!empties.length) return { keys: [], isolated: false };
    const base = Array.isArray(serverBaseClaimable) ? serverBaseClaimable : null;
    let keys;
    if (mode === 'jump5') {
      // 서버 base(5칸 이내 빈 칸)에서 이미 고른 칸만 빼요. (base가 '고립 구제 = 모든 빈 칸'이면 5칸 조건으로 다시 걸러요)
      keys = (base || empties).filter(k => idx[k] && idx[k].owner === 0 && !sel.has(k) && withinJump(idx, k, teamId, jumpDist));
    } else {
      // 서버 base(내 땅에 붙은 빈 칸) + 이번에 먼저 고른 칸에 붙은 빈 칸 (연속 확장)
      //  → 서버 hexGrid.getClaimableKeys(alreadySelected)와 똑같은 결과
      const src = new Set();
      for (const t of grid.tiles) if (t.owner === teamId) src.add(t.key);
      for (const k of sel) if (idx[k]) src.add(k);
      keys = empties.filter(k => hexNeighbors(k).some(n => src.has(n.key)));
    }
    // 고를 칸이 하나도 없으면 고립 구제: 맵의 모든 빈 칸
    if (!keys.length) return { keys: empties, isolated: true };
    return { keys, isolated: false };
  }
  function withinJump(idx, key, teamId, jumpDist) {
    const d = Number.isFinite(Number(jumpDist)) ? Number(jumpDist) : 5;
    const t = idx[key];
    if (!t) return false;
    for (const k in idx) { const o = idx[k]; if (o.owner === teamId && hexDistance(o, t) <= d) return true; }
    return false;
  }
  // 고른 칸 목록을 처음부터 다시 확인해서, 규칙에 안 맞게 된 칸(과 그 뒤)은 빼요 (1번째 칸을 지웠을 때 등)
  function normalizeSelection(grid, teamId, mode, picks, serverBaseClaimable, jumpDist) {
    const out = [];
    for (const k of picks || []) {
      const c = computeNextClaimable(grid, teamId, mode, out, serverBaseClaimable, jumpDist);
      if (!c.keys.includes(k)) break;
      out.push(k);
    }
    return out;
  }

  /* ---------- SVG 육각 보드 ----------
     opts: {
       grid, currentRound, claimable[], selected[], conflicts[], myTeam,
       onTileClick(key), selecting(bool: 빈 칸 중 못 고르는 칸을 흐리게)
     } */
  let BOARD_SEQ = 0;
  const S = 10, W = Math.sqrt(3) * S;           // 육각형 반지름 · 가로 폭
  const f1 = n => Math.round(n * 100) / 100;
  function hexPoints(cx, cy, s) {
    let p = '';
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 180 * (60 * i - 30);
      p += f1(cx + s * Math.cos(a)) + ',' + f1(cy + s * Math.sin(a)) + ' ';
    }
    return p.trim();
  }
  const CIRCLED = ['', '①', '②', '③', '④', '⑤', '⑥'];

  function renderHexBoard(container, opts = {}) {
    if (!container) return;
    const grid = opts.grid;
    if (!grid || !Array.isArray(grid.tiles) || !grid.tiles.length) {
      container.innerHTML = '<div class="board-empty">게임이 시작되면 육각 지도가 나타나요</div>';
      return;
    }
    const pid = 'hb' + (++BOARD_SEQ);
    const round = Number(opts.currentRound) || 0;
    const claimable = new Set(opts.claimable || []);
    const selected = (opts.selected || []).map(String);
    const selIdx = new Map(selected.map((k, i) => [k, i + 1]));
    const conflicts = new Set(opts.conflicts || []);
    const my = team(opts.myTeam || 0);
    const clickable = typeof opts.onTileClick === 'function';

    // 이미 '팡' 애니메이션을 보여 준 칸은 다시 튀지 않게 (화면이 다시 그려져도)
    if (!container._hexAnim || container._hexAnimRound !== round) { container._hexAnim = new Set(); container._hexAnimRound = round; }
    const firstPaint = !container._hexPainted;
    container._hexPainted = true;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const pos = grid.tiles.map(t => {
      const x = W * (t.q + t.r / 2), y = 1.5 * S * t.r;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      return { t, x, y };
    });
    const pad = S * 0.55;
    const vx = minX - W / 2 - pad, vy = minY - S - pad;
    const vw = maxX - minX + W + pad * 2, vh = maxY - minY + 2 * S + pad * 2;

    const defs = `<defs>
      <linearGradient id="${pid}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF3C4"/><stop offset="1" stop-color="#FDE078"/></linearGradient>
      <linearGradient id="${pid}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#EFE8D8"/><stop offset="1" stop-color="#D8CFBC"/></linearGradient>
      <linearGradient id="${pid}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset=".55" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#000" stop-opacity=".12"/></linearGradient>
      <filter id="${pid}d" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy=".7" stdDeviation=".6" flood-color="#1E293B" flood-opacity=".22"/></filter>
    </defs>`;

    let base = '', over = '', flipped = 0, goldFlipped = 0;
    // 뒤집힌 칸(카드 뒷면) 그리기 — 1점인지 2점인지 아무도 몰라요
    // 칸 두께(아래쪽 그림자 면) — 보드게임 말처럼 보이게
    const edge = (x, y, color) => `<polygon points="${hexPoints(x, y + S * 0.16, S * 0.96)}" fill="${color}" pointer-events="none"/>`;
    const backFace = (x, y) =>
      edge(x, y, '#B9A47A')
      + `<polygon class="hx-base" points="${hexPoints(x, y, S * 0.96)}" fill="#F3E8D0"/>`
      + `<polygon points="${hexPoints(x, y, S * 0.6)}" fill="none" stroke="#D2BE93" stroke-width=".7" pointer-events="none"/>`
      + `<polygon points="${hexPoints(x, y, S * 0.27)}" fill="#DCCBA4" pointer-events="none"/>`;
    for (const { t, x, y } of pos) {
      const owned = t.owner > 0;
      const T = team(t.owner);
      const isCl = claimable.has(t.key), sIdx = selIdx.get(t.key) || 0;
      const isNew = owned && round > 0 && t.claimedRound === round && !t.isStart;
      const animKey = t.key + ':' + t.owner;
      let pop = false;
      if (isNew && !container._hexAnim.has(animKey)) { container._hexAnim.add(animKey); pop = !firstPaint || opts.animateFirst; }
      const missedGold = !owned && t.gold;   // 게임이 끝나고 공개된, 아무도 못 찾은 황금 칸
      const cls = ['hx', owned ? 'owned' : 'empty', owned && t.gold ? 'gold' : '', missedGold ? 'missed' : '', isCl ? 'cl' : '', sIdx ? 'sel' : '',
        opts.selecting && !owned && !isCl && !sIdx ? 'dim' : '', clickable && (isCl || sIdx) ? 'click' : '', pop ? 'flip' : ''].filter(Boolean).join(' ');
      let g = `<g class="${cls}" data-key="${t.key}">`;
      if (owned) {
        let face = edge(x, y, t.gold ? '#B7821A' : T.dark)
          + `<polygon class="hx-base" points="${hexPoints(x, y, S * 0.96)}" fill="${t.gold ? '#F7C948' : T.main}"/>`;
        if (t.gold) face += `<polygon points="${hexPoints(x, y, S * 0.74)}" fill="${T.main}" stroke="${T.dark}" stroke-width=".7"/>`;
        face += `<polygon points="${hexPoints(x, y - 0.4, S * (t.gold ? 0.6 : 0.8))}" fill="url(#${pid}s)" pointer-events="none"/>`;
        face += `<text class="hx-num" x="${f1(x)}" y="${f1(y + 3.1)}" font-size="${t.gold ? 7.6 : 8.6}" text-anchor="middle" fill="#fff" stroke="${T.dark}" stroke-width=".9" paint-order="stroke">${t.owner}</text>`;
        if (t.gold) face += `<g pointer-events="none"><circle cx="${f1(x + W * 0.3)}" cy="${f1(y - S * 0.46)}" r="2.9" fill="#FDE078" stroke="#8A5A0B" stroke-width=".5"/><text x="${f1(x + W * 0.3)}" y="${f1(y - S * 0.46 + 1.5)}" font-size="4" text-anchor="middle" fill="#8A5A0B">★</text></g>`;
        if (t.isStart) face += `<g transform="translate(${f1(x - W * 0.29)},${f1(y - S * 0.52)})" pointer-events="none"><path d="M-2.2 0.4 L0 -1.8 L2.2 0.4 L2.2 2.4 L-2.2 2.4 Z" fill="#fff" stroke="${T.dark}" stroke-width=".45" stroke-linejoin="round"/><rect x="-.55" y="1" width="1.1" height="1.4" fill="${T.dark}"/></g>`;
        if (pop) {
          // 카드 뒤집기: 뒷면이 납작해지며 사라지고 → 앞면(모둠 땅)이 펼쳐져요
          g += `<g class="hx-back">${backFace(x, y)}</g><g class="hx-face">${face}</g>`;
          flipped++;
          if (t.gold) goldFlipped++;
          over += `<text class="hx-gain${t.gold ? ' g' : ''}" x="${f1(x)}" y="${f1(y - S * 0.9)}" font-size="${t.gold ? 7 : 5.4}" font-weight="900" text-anchor="middle" fill="${t.gold ? '#FDE078' : '#fff'}" stroke="${t.gold ? '#8A5A0B' : T.dark}" stroke-width="1" paint-order="stroke">${t.gold ? '★ +2' : '+1'}</text>`;
          if (t.gold) over += `<circle class="hx-burst" cx="${f1(x)}" cy="${f1(y)}" r="${f1(S * 0.9)}" fill="none" stroke="#FDE078" stroke-width="2.2"/>`;
        } else g += face;
      } else if (missedGold) {
        g += edge(x, y, '#B7821A') + `<polygon class="hx-base" points="${hexPoints(x, y, S * 0.96)}" fill="#F7C948" opacity=".75"/>`;
        g += `<text x="${f1(x)}" y="${f1(y + 2.6)}" font-size="7" text-anchor="middle" fill="#D18A0F" stroke="#fff" stroke-width=".5" paint-order="stroke" pointer-events="none">★</text>`;
      } else {
        g += backFace(x, y);
      }
      g += '</g>';
      base += g;

      // 위에 겹쳐 그리는 표시들 (이웃 칸에 가려지지 않게 따로)
      if (isNew) over += `<polygon class="hx-ov hx-new" points="${hexPoints(x, y, S * 0.8)}" fill="none" stroke="#fff" stroke-width="1.1" stroke-dasharray="2.2 1.3"/>`;
      if (conflicts.has(t.key)) over += `<polygon class="hx-ov hx-warn" points="${hexPoints(x, y, S * 0.98)}" fill="#DC2626" stroke="#DC2626" stroke-width="1.8"/>`;
      if (isCl && !sIdx) over += `<polygon class="hx-ov hx-cl" points="${hexPoints(x, y, S * 0.86)}" fill="rgba(200,155,60,.22)" stroke="#C89B3C" stroke-width="1.5"/>`;
      if (sIdx) {
        over += `<g class="hx-ov hx-sel">`
          + `<polygon points="${hexPoints(x, y, S * 0.9)}" fill="${my.main}" fill-opacity=".55" stroke="#1E293B" stroke-width="2.2"/>`
          + `<polygon points="${hexPoints(x, y, S * 0.72)}" fill="none" stroke="#fff" stroke-width="1.1"/>`
          + `<circle cx="${f1(x + W * 0.3)}" cy="${f1(y - S * 0.5)}" r="3.3" fill="#1E293B" stroke="#fff" stroke-width=".7"/>`
          + `<text x="${f1(x + W * 0.3)}" y="${f1(y - S * 0.5 + 1.45)}" font-size="4.2" font-weight="900" text-anchor="middle" fill="#fff">${sIdx}</text>`
          + `<text x="${f1(x)}" y="${f1(y + 3)}" font-size="7.5" font-weight="900" text-anchor="middle" fill="#1E293B" stroke="#fff" stroke-width=".8" paint-order="stroke">${CIRCLED[sIdx] || sIdx}</text>`
          + `</g>`;
      }
    }

    // 뒤집는 소리 (한 번 그릴 때 한 번만)
    if (flipped && !opts.silent) setTimeout(() => playBeep(goldFlipped ? 'goldFlip' : 'flip'), 300);
    container.innerHTML = `<svg class="hexboard-svg${opts.selecting ? ' selecting' : ''}" viewBox="${f1(vx)} ${f1(vy)} ${f1(vw)} ${f1(vh)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="땅 따먹기 지도">${defs}<g class="hx-tiles">${base}</g><g class="hx-over" pointer-events="none">${over}</g></svg>`;

    container._hexClick = clickable ? opts.onTileClick : null;
    if (!container._hexBound) {
      container._hexBound = true;
      container.addEventListener('click', e => {
        const g = e.target.closest && e.target.closest('[data-key]');
        if (g && typeof container._hexClick === 'function') container._hexClick(g.getAttribute('data-key'));
      });
    }
  }

  /* ---------- 문제 그리기 ----------
     problem.text / figs / choices 는 서버의 문제 생성기가 만든 HTML이라 그대로 넣어요 (이 컨테이너 안에서만) */
  function renderProblemBody(container, problem, { compact = false } = {}) {
    if (!container) return;
    if (!problem) { container.innerHTML = '<p class="muted">문제가 없어요.</p>'; return; }
    let h = `<div class="p-text">${problem.text || ''}</div>`;
    const figs = Array.isArray(problem.figs) ? problem.figs : [];
    if (figs.length) {
      h += '<div class="figs">' + figs.map(f => `<figure class="math-fig-box">${f.svg || ''}${f.cap ? `<figcaption>${f.cap}</figcaption>` : ''}</figure>`).join('') + '</div>';
    }
    const ch = Array.isArray(problem.choices) ? problem.choices : [];
    if (ch.length) {
      h += `<div class="choice-grid${compact ? ' compact' : ''}" aria-label="보기 (기호를 직접 입력하세요)">` + ch.map(c => {
        const hasSvg = /<svg[\s>]/i.test(c.html || '');
        return `<div class="choice-card"><span class="sym">${esc(c.symbol)}</span><div class="choice-body${hasSvg ? ' math-fig-box' : ''}">${c.html || ''}</div></div>`;
      }).join('') + '</div>';
    }
    container.innerHTML = h;
  }

  /* ---------- 시간 ---------- */
  function formatTime(ms) {
    const s = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  // 서버 시계와 맞추기 (state.serverNow 기준)
  const clock = {
    offset: 0,
    sync(serverNow) { if (Number(serverNow)) this.offset = Number(serverNow) - Date.now(); },
    now() { return Date.now() + this.offset; },
    left(deadline) { return deadline ? Math.max(0, Number(deadline) - this.now()) : 0; },
  };

  /* ---------- 효과음 (Web Audio, 아주 가볍게) ---------- */
  // 음소거 설정은 화면 종류마다 따로 기억해요 (교사 창 / TV 발표 창 / 학생 기기)
  let MUTE_KEY = 'hexmath.mute';
  let muted = false;
  function loadMute() { try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { muted = false; } }
  loadMute();
  function useMuteKey(k) { MUTE_KEY = 'hexmath.mute.' + String(k); loadMute(); return muted; }
  let actx = null;
  function audio() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { actx = new AC(); } catch (e) { return null; }
    }
    if (actx.state === 'suspended') actx.resume().catch(() => {});
    return actx;
  }
  // 첫 터치 때 소리 장치를 깨워 둬요 (브라우저 정책)
  const unlock = () => { audio(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  function tone(ctx, t0, freq, dur, { type = 'sine', vol = 0.13, slide = 0 } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(t0); o.stop(t0 + dur + 0.03);
  }
  const SOUNDS = {
    correct: [[0, 659, 0.12], [0.1, 880, 0.12], [0.2, 1175, 0.22]],
    wrong: [[0, 330, 0.16, { type: 'triangle' }], [0.14, 247, 0.26, { type: 'triangle' }]],
    claim: [[0, 523, 0.09, { type: 'triangle' }], [0.07, 784, 0.16, { type: 'triangle' }]],
    bonus: [[0, 784, 0.1], [0.08, 988, 0.1], [0.16, 1175, 0.1], [0.24, 1568, 0.3, { vol: 0.11 }]],
    conflict: [[0, 440, 0.12, { type: 'square', vol: 0.06 }], [0.13, 349, 0.2, { type: 'square', vol: 0.06 }]],
    start: [[0, 587, 0.1, { type: 'triangle' }], [0.1, 784, 0.18, { type: 'triangle' }]],
    tick: [[0, 1200, 0.04, { vol: 0.05 }]],
    reveal: [[0, 523, 0.1], [0.09, 659, 0.1], [0.18, 784, 0.2]],
    fanfare: [[0, 523, 0.14], [0.13, 659, 0.14], [0.26, 784, 0.14], [0.4, 1047, 0.45, { vol: 0.12 }]],
    flip: [[0, 392, 0.06, { type: 'triangle', vol: 0.07 }], [0.06, 587, 0.1, { type: 'triangle', vol: 0.07 }]],
    goldFlip: [[0, 1047, 0.08], [0.07, 1319, 0.08], [0.14, 1568, 0.08], [0.21, 2093, 0.35, { vol: 0.12 }]],
  };
  function playBeep(type) {
    if (muted) return;
    const seq = SOUNDS[type];
    const ctx = seq && audio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    try { for (const [dt, f, d, o] of seq) tone(ctx, t + dt, f, d, o || {}); } catch (e) { /* 소리가 안 나도 게임은 계속 */ }
  }
  function isMuted() { return muted; }
  function setMuted(v) { muted = !!v; try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (e) { /* 무시 */ } return muted; }
  function toggleMute() { return setMuted(!muted); }

  /* ---------- 작은 도구 ---------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  function store(key, val) {
    try {
      if (val === undefined) { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; }
      if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { /* 개인 정보 보호 모드 등 */ }
    return null;
  }
  // 토스트 알림
  function toast(stack, text, kind = '', ms = 3800) {
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.textContent = text;
    stack.appendChild(el);
    while (stack.children.length > 4) stack.removeChild(stack.firstChild);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 420); }, ms);
  }
  // 점수 정보 정리: teamId → { score, tiles, goldTiles, normalTiles, rank }
  function scoreMap(state) {
    const m = {};
    const sc = state && state.scores;
    if (sc && Array.isArray(sc.ranking)) for (const s of sc.ranking) m[s.teamId] = s;
    return m;
  }
  const PHASE_NAME = { lobby: '대기실', solve: '문제 풀이', claim: '땅 점령', repick: '충돌 재선택', reveal: '결과 공개', gameover: '최종 결과' };
  const OUTCOME = {
    correct: { text: '정답', cls: 'ok', icon: '⭕' },
    wrong: { text: '오답', cls: 'bad', icon: '❌' },
    timeout: { text: '시간 초과', cls: 'warn', icon: '⏰' },
    absent: { text: '미접속', cls: 'soft', icon: '·' },
  };
  // 로비 배너 (그림 파일이 없어도 SVG로 완성된 모양)
  function bannerSvg() {
    const cols = ['#E05A47', '#2E7CF6', '#1F9D6A', '#D98A1C', '#7C52D9', '#0E9AA7'];
    let hx = '';
    const r = 9, w = Math.sqrt(3) * r;
    let i = 0;
    for (let row = -3; row <= 3; row++) {
      for (let q = -5; q <= 5; q++) {
        const x = 118 + w * (q + row / 2), y = 52 + 1.5 * r * row;
        if (x < -10 || x > 210) continue;
        const k = (q * 7 + row * 13 + 40) % 11;
        const fill = k < 6 ? cols[(k + i) % 6] : k === 6 ? '#FDE078' : '#3B4A63';
        hx += `<polygon points="${hexPoints(x, y, r * 0.92)}" fill="${fill}" opacity="${k < 6 ? 0.92 : k === 6 ? 1 : 0.55}"/>`;
        if (k === 6) hx += `<text x="${f1(x)}" y="${f1(y + 3)}" font-size="8" text-anchor="middle" fill="#B7791F">★</text>`;
        else if (k < 6) hx += `<text x="${f1(x)}" y="${f1(y + 2.8)}" font-size="7" font-weight="900" text-anchor="middle" fill="#fff" opacity=".9">${((k + i) % 6) + 1}</text>`;
        i++;
      }
    }
    return `<svg viewBox="0 0 200 125" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="200" height="125" fill="#1E293B"/><g opacity=".95">${hx}</g><rect width="200" height="125" fill="url(#bnFade)"/><defs><linearGradient id="bnFade" x1="0" y1="0" x2="0" y2="1"><stop offset=".35" stop-color="#1E293B" stop-opacity="0"/><stop offset="1" stop-color="#1E293B" stop-opacity=".92"/></linearGradient></defs></svg>`;
  }
  const LOGO_SVG = '<svg viewBox="0 0 32 32" aria-hidden="true"><polygon points="16,2 28,9 28,23 16,30 4,23 4,9" fill="#1E293B"/><polygon points="16,7 23.5,11.3 23.5,20 16,24.4 8.5,20 8.5,11.3" fill="#C89B3C"/><text x="16" y="19.6" font-size="9" font-weight="900" text-anchor="middle" fill="#fff" font-family="sans-serif">∑</text></svg>';

  window.HexCommon = {
    TEAMS, team, teamVars, teamNum,
    EFFECT_META, effectMeta, effectIcon, effectBadge, fxCardHtml, tryImage, upgradeImages,
    keyOf, parseKey, hexDistance, hexNeighbors, computeNextClaimable, normalizeSelection,
    renderHexBoard, renderProblemBody,
    esc, formatTime, clock, playBeep, isMuted, setMuted, toggleMute, useMuteKey,
    $, store, toast, scoreMap, PHASE_NAME, OUTCOME, bannerSvg, LOGO_SVG,
  };
})();
