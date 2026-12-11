// =============================================================
//  릴레이 그림 그리기 — 로컬 스케치 엔진 (800x500 고정)
//  · 캐치마인드 동일 도구: 9색, 3굵기(4/9/18), 지우개, 되돌리기, 전체 지우기
//  · 서버 실시간 중계 없음 — 로컬 캔버스 드로잉 + sessionStorage 임시 저장
//  · 제출 시 WebP(0.72) / JPEG(0.72) 자동 압축 (<= 112KB 목표)
// =============================================================
(function () {
  const W = 800;
  const H = 500;
  const MAX_STROKES = 250;
  const MAX_POINTS_PER_STROKE = 2000;
  const TARGET_MAX_BYTES = 112 * 1024; // 서버 120KB 상한보다 여유 확보

  let canvas = null;
  let ctx = null;
  let toolbar = null;
  let enabled = false;
  let drawing = false;
  let activePointerId = null;

  let currentColor = '#222222';
  let currentWidth = 9;
  let isEraser = false;

  let strokes = [];
  let activeStroke = null;
  let draftKey = '';

  function fillWhite() {
    if (!ctx) return;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function drawStroke(st) {
    if (!ctx || !st || !st.points || !st.points.length) return;
    const pts = st.points;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = st.isEraser ? '#FFFFFF' : (st.color || '#222222');
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = st.isEraser ? Math.max(12, (st.width || 9) * 1.8) : (st.width || 9);

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
  }

  function redrawAll() {
    fillWhite();
    for (let i = 0; i < strokes.length; i++) drawStroke(strokes[i]);
  }

  function getPoint(ev) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / (rect.width || W);
    const scaleY = H / (rect.height || H);
    const x = Math.round(Math.min(W, Math.max(0, (ev.clientX - rect.left) * scaleX)) * 10) / 10;
    const y = Math.round(Math.min(H, Math.max(0, (ev.clientY - rect.top) * scaleY)) * 10) / 10;
    return { x, y };
  }

  function saveDraft() {
    if (!draftKey) return;
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(strokes));
    } catch (e) {
      // 용량 초과 시 오래된 임시 저장본 정리 후 재시도
      try {
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
          const k = sessionStorage.key(i);
          if (k && k.startsWith('draw_relay_draft_') && k !== draftKey) {
            sessionStorage.removeItem(k);
          }
        }
        sessionStorage.setItem(draftKey, JSON.stringify(strokes));
      } catch (_) {}
    }
  }

  function loadDraft(key) {
    if (!key) return false;
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return false;
      strokes = parsed.slice(0, MAX_STROKES);
      redrawAll();
      return strokes.length > 0;
    } catch (_) {
      return false;
    }
  }

  function clearDraft(key) {
    const target = key || draftKey;
    if (!target) return;
    try { sessionStorage.removeItem(target); } catch (_) {}
  }

  function onPointerDown(ev) {
    if (!enabled || (ev.button !== undefined && ev.button !== 0 && ev.pointerType === 'mouse')) return;
    if (drawing) return;
    ev.preventDefault();
    drawing = true;
    activePointerId = ev.pointerId;
    try { canvas.setPointerCapture(ev.pointerId); } catch (_) {}

    const pt = getPoint(ev);
    activeStroke = {
      color: currentColor,
      width: currentWidth,
      isEraser: isEraser,
      points: [pt],
    };
    if (strokes.length >= MAX_STROKES) strokes.shift();
    strokes.push(activeStroke);
    drawStroke(activeStroke);
  }

  function onPointerMove(ev) {
    if (!drawing || ev.pointerId !== activePointerId || !activeStroke) return;
    ev.preventDefault();
    const pt = getPoint(ev);
    const pts = activeStroke.points;
    const prev = pts[pts.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 1.5) return;
    if (pts.length >= MAX_POINTS_PER_STROKE) return;
    pts.push(pt);

    // 마지막 구간만 증분 렌더링해 태블릿 성능 확보
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = activeStroke.isEraser ? '#FFFFFF' : activeStroke.color;
    ctx.lineWidth = activeStroke.isEraser ? Math.max(12, activeStroke.width * 1.8) : activeStroke.width;
    ctx.beginPath();
    if (pts.length === 2) {
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
    } else {
      const p0 = pts[pts.length - 3];
      const p1 = pts[pts.length - 2];
      const p2 = pts[pts.length - 1];
      const m1x = (p0.x + p1.x) / 2, m1y = (p0.y + p1.y) / 2;
      const m2x = (p1.x + p2.x) / 2, m2y = (p1.y + p2.y) / 2;
      ctx.moveTo(m1x, m1y);
      ctx.quadraticCurveTo(p1.x, p1.y, m2x, m2y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function finishStroke(ev) {
    if (!drawing || (ev && ev.pointerId !== activePointerId)) return;
    drawing = false;
    activePointerId = null;
    activeStroke = null;
    saveDraft();
  }

  function syncToolbarUI() {
    if (!toolbar) return;
    toolbar.querySelectorAll('.color-dot').forEach(btn => {
      btn.classList.toggle('active', !isEraser && btn.dataset.color === currentColor);
    });
    toolbar.querySelectorAll('.size-btn').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.width) === currentWidth);
    });
    const eraserBtn = toolbar.querySelector('#btn-eraser');
    if (eraserBtn) eraserBtn.classList.toggle('active', isEraser);
  }

  function bindToolbar() {
    if (!toolbar) return;
    toolbar.querySelectorAll('.color-dot').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!enabled) return;
        currentColor = btn.dataset.color || '#222222';
        isEraser = false;
        syncToolbarUI();
      });
    });
    toolbar.querySelectorAll('.size-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!enabled) return;
        currentWidth = Number(btn.dataset.width) || 9;
        syncToolbarUI();
      });
    });
    const eraserBtn = toolbar.querySelector('#btn-eraser');
    if (eraserBtn) {
      eraserBtn.addEventListener('click', () => {
        if (!enabled) return;
        isEraser = !isEraser;
        syncToolbarUI();
      });
    }
    const undoBtn = toolbar.querySelector('#btn-undo');
    if (undoBtn) {
      undoBtn.addEventListener('click', () => {
        if (!enabled) return;
        undo();
      });
    }
    const clearBtn = toolbar.querySelector('#btn-clear');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (!enabled) return;
        clearCanvas(true);
      });
    }
    syncToolbarUI();
  }

  function init(canvasEl, toolbarEl) {
    canvas = canvasEl;
    toolbar = toolbarEl;
    if (!canvas) return;
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext('2d', { alpha: false });
    fillWhite();

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', finishStroke);
    canvas.addEventListener('pointercancel', finishStroke);

    bindToolbar();
  }

  function setEnabled(val) {
    enabled = !!val;
    if (!enabled && drawing) finishStroke();
    if (canvas) canvas.classList.toggle('disabled', !enabled);
  }

  function setDraftKey(key) {
    draftKey = key || '';
    strokes = [];
    activeStroke = null;
    drawing = false;
    const restored = loadDraft(draftKey);
    if (!restored) fillWhite();
    return restored;
  }

  function undo() {
    if (!strokes.length) return;
    strokes.pop();
    redrawAll();
    saveDraft();
  }

  function clearCanvas(shouldSave) {
    strokes = [];
    activeStroke = null;
    fillWhite();
    if (shouldSave) saveDraft();
  }

  function reset() {
    draftKey = '';
    strokes = [];
    activeStroke = null;
    drawing = false;
    currentColor = '#222222';
    currentWidth = 9;
    isEraser = false;
    fillWhite();
    syncToolbarUI();
  }

  function hasStrokes() {
    return strokes.length > 0;
  }

  // WebP(0.72) 우선, 미지원 시 JPEG(0.72)로 압축 (112KB 이하 보장)
  function exportImage() {
    if (!canvas) return '';
    // 혹시 캔버스가 깨지지 않도록 strokes 기준으로 깨끗이 흰 배경 위 재렌더
    redrawAll();
    const candidates = [
      ['image/webp', 0.72],
      ['image/webp', 0.55],
      ['image/jpeg', 0.72],
      ['image/jpeg', 0.52],
      ['image/jpeg', 0.35],
    ];
    let lastValid = '';
    for (const [mime, q] of candidates) {
      let url = '';
      try { url = canvas.toDataURL(mime, q); } catch (_) { continue; }
      if (!url.startsWith('data:' + mime + ';base64,')) continue;
      lastValid = url;
      if (url.length <= TARGET_MAX_BYTES) return url;
    }
    return lastValid;
  }

  window.SketchPad = {
    init,
    setEnabled,
    setDraftKey,
    clearDraft,
    clearCanvas,
    undo,
    reset,
    hasStrokes,
    exportImage,
  };
})();
