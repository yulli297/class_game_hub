// =============================================================
//  릴레이 그림 그리기 — 결과 발표 전체 화면 로직 (/draw-relay/present)
//  · 메타데이터만 먼저 받고, 선택한 체인 1개의 그림만 온디맨드 요청
//  · 금지된 주제는 서버에서 자동 제외
// =============================================================
(function () {
  const socket = io('/draw-relay', { reconnection: true, reconnectionDelay: 1000 });
  const $ = id => document.getElementById(id);

  const SESSION_KEY = 'draw_relay_teacher_session';

  let meta = null;
  let selectedGid = '';
  let selectedCid = '';
  let currentDetail = null;
  let detailSig = '';    // 불러온 그림이 최신인지 비교 (게임·체인·제출 수)
  let viewMode = 'step'; // 'step' | 'all'
  let stepIndex = 0;     // 0 = 첫 주제 카드, 1..N = 각 라운드 그림
  let topicVisible = true;
  let toastTimer = null;
  let idleDisconnected = false;

  function showToast(msg) {
    const el = $('toast');
    if (!el || !msg) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  // 활동 신호 (15분 무입력 종료 방지)
  let lastPing = 0;
  function pingActivity() {
    if (idleDisconnected || !socket.connected) return;
    const now = Date.now();
    if (now - lastPing < 45000) return;
    lastPing = now;
    socket.emit('activity');
  }
  document.addEventListener('pointerdown', pingActivity, { passive: true });
  document.addEventListener('keydown', pingActivity, { passive: true });

  function connectPresent() {
    const sess = loadSession();
    if (!sess || !sess.name || !sess.token) {
      $('present-auth-msg').textContent = '교사 화면에서 먼저 로그인한 뒤 「결과 발표 화면 열기」 버튼으로 열어 주세요.';
      $('present-auth-notice').classList.remove('hidden');
      $('present-main').classList.add('hidden');
      return;
    }
    socket.emit('presentJoin', { name: sess.name, token: sess.token }, (res) => {
      if (!res || !res.ok) {
        $('present-auth-msg').textContent = (res && res.msg) || '발표 화면에 연결할 수 없어요.';
        $('present-auth-notice').classList.remove('hidden');
        $('present-main').classList.add('hidden');
        return;
      }
      $('present-auth-notice').classList.add('hidden');
      $('present-main').classList.remove('hidden');
      applyMeta(res.meta);
    });
  }

  function applyMeta(newMeta) {
    meta = newMeta;
    if (!meta) return;
    $('p-class-name').textContent = meta.className || '';
    renderGroupTabs();

    if (!meta.groups || !meta.groups.length) {
      selectedGid = '';
      selectedCid = '';
      currentDetail = null;
      renderChainTabs();
      renderStage();
      return;
    }

    if (!meta.groups.some(g => g.gid === selectedGid)) {
      selectedGid = meta.groups[0].gid;
    }
    renderChainTabs();

    const gr = meta.groups.find(g => g.gid === selectedGid);
    if (gr && gr.chains.length) {
      const cur = gr.chains.find(c => c.cid === selectedCid);
      if (!cur) {
        selectChain(gr.gid, gr.chains[0].cid);
      } else if (sigOf(cur) !== detailSig) {
        // 새 게임이 시작됐거나 그림이 더 들어오면 다시 불러옴 (같은 게임이면 보던 장면 유지)
        const sameGame = detailSig.startsWith(meta.gameId + '|');
        if (!sameGame) { currentDetail = null; renderStage(); }
        selectChain(gr.gid, cur.cid, sameGame);
      }
    } else {
      selectedCid = '';
      currentDetail = null;
      renderStage();
    }
  }

  function sigOf(ch) {
    return [meta.gameId, ch.cid, ch.stepCount, ch.drawnCount, ch.topic].join('|');
  }

  function renderGroupTabs() {
    const box = $('p-group-tabs');
    if (!box) return;
    box.innerHTML = '';
    for (const gr of (meta && meta.groups) || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'p-tab' + (gr.gid === selectedGid ? ' active' : '');
      btn.dataset.gid = gr.gid;
      btn.textContent = `${gr.name} (${gr.chains.length})`;
      btn.addEventListener('click', () => {
        selectedGid = gr.gid;
        renderGroupTabs();
        renderChainTabs();
        if (gr.chains.length) selectChain(gr.gid, gr.chains[0].cid);
        else { selectedCid = ''; currentDetail = null; renderStage(); }
      });
      box.appendChild(btn);
    }
  }

  function renderChainTabs() {
    const box = $('p-chain-tabs');
    if (!box) return;
    box.innerHTML = '';
    const gr = meta && meta.groups ? meta.groups.find(g => g.gid === selectedGid) : null;
    if (!gr || !gr.chains.length) {
      const span = document.createElement('span');
      span.className = 'empty-text';
      span.textContent = '표시할 주제가 없어요.';
      box.appendChild(span);
      return;
    }
    gr.chains.forEach((ch, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'p-chain-btn' + (ch.cid === selectedCid ? ' active' : '');
      btn.dataset.gid = gr.gid;
      btn.dataset.cid = ch.cid;
      btn.textContent = `${idx + 1}번 · ${ch.authorName}`;
      btn.addEventListener('click', () => selectChain(gr.gid, ch.cid));
      box.appendChild(btn);
    });
  }

  function selectChain(gid, cid, keepStep) {
    const gr = meta && meta.groups ? meta.groups.find(g => g.gid === gid) : null;
    const ch = gr && gr.chains.find(c => c.cid === cid);
    selectedGid = gid;
    selectedCid = cid;
    detailSig = ch ? sigOf(ch) : '';
    renderChainTabs();
    socket.emit('getChainDetail', { gid, cid }, (res) => {
      if (cid !== selectedCid) return; // 그사이 다른 주제를 골랐으면 무시
      if (!res || !res.ok) {
        currentDetail = null;
        showToast((res && res.msg) || '그림을 불러올 수 없어요.');
        renderStage();
        return;
      }
      currentDetail = res.detail;
      if (!keepStep) stepIndex = 0;
      renderStage();
    });
  }

  function renderStage() {
    const hasDetail = !!currentDetail;
    $('p-empty-state').classList.toggle('hidden', hasDetail);
    $('p-chain-header').classList.toggle('hidden', !hasDetail);
    $('p-step-view').classList.toggle('hidden', !hasDetail || viewMode !== 'step');
    $('p-all-view').classList.toggle('hidden', !hasDetail || viewMode !== 'all');

    $('btn-mode-step').classList.toggle('active', viewMode === 'step');
    $('btn-mode-all').classList.toggle('active', viewMode === 'all');

    if (!hasDetail) return;

    $('p-chain-group').textContent = currentDetail.groupName;
    $('p-chain-author').textContent = `출제: ${currentDetail.authorName}`;
    $('p-chain-topic').textContent = topicVisible ? currentDetail.topic : '??? (눌러서 주제 공개)';
    $('btn-toggle-topic').textContent = topicVisible ? '주제 가리기' : '주제 공개';

    if (viewMode === 'step') renderStepView();
    else renderAllView();
  }

  function renderStepView() {
    const steps = currentDetail.steps || [];
    const totalSlides = steps.length + 1; // 0: 시작 주제, 1..steps.length: 라운드 그림
    if (stepIndex < 0) stepIndex = 0;
    if (stepIndex >= totalSlides) stepIndex = totalSlides - 1;

    $('btn-prev-step').disabled = stepIndex === 0;
    $('btn-next-step').disabled = stepIndex >= totalSlides - 1;

    const img = $('p-step-img');
    const skipBox = $('p-step-skipped');
    const topicSlide = $('p-step-topic-card');

    if (stepIndex === 0) {
      $('p-step-progress').textContent = `시작 주제 (0 / ${steps.length})`;
      $('p-step-drawer').textContent = `${currentDetail.authorName}의 첫 주제`;
      img.classList.add('hidden');
      img.src = '';
      skipBox.classList.add('hidden');
      topicSlide.classList.remove('hidden');
      $('p-step-topic-big').textContent = topicVisible ? currentDetail.topic : '???';
      return;
    }

    topicSlide.classList.add('hidden');
    const st = steps[stepIndex - 1];
    $('p-step-progress').textContent = `${st.round}라운드 (${stepIndex} / ${steps.length})`;
    $('p-step-drawer').textContent = `그린 친구: ${st.drawerName}`;

    if (st.imageData) {
      img.src = st.imageData;
      img.classList.remove('hidden');
      skipBox.classList.add('hidden');
    } else {
      img.src = '';
      img.classList.add('hidden');
      skipBox.classList.remove('hidden');
    }
  }

  function renderAllView() {
    const grid = $('p-all-grid');
    if (!grid) return;
    grid.innerHTML = '';

    // 첫 주제 카드
    const topicCard = document.createElement('div');
    topicCard.className = 'p-gallery-card p-gallery-topic';
    const badge = document.createElement('div');
    badge.className = 'p-gallery-badge';
    badge.textContent = `처음 주제 · ${currentDetail.authorName}`;
    const word = document.createElement('div');
    word.className = 'p-gallery-word';
    word.textContent = topicVisible ? currentDetail.topic : '???';
    topicCard.appendChild(badge);
    topicCard.appendChild(word);
    grid.appendChild(topicCard);

    for (const st of currentDetail.steps || []) {
      const card = document.createElement('div');
      card.className = 'p-gallery-card';
      const head = document.createElement('div');
      head.className = 'p-gallery-badge';
      head.textContent = `${st.round}라운드 · ${st.drawerName}`;
      card.appendChild(head);

      if (st.imageData) {
        const img = document.createElement('img');
        img.src = st.imageData;
        img.alt = `${st.round}라운드 ${st.drawerName} 그림`;
        card.appendChild(img);
      } else {
        const empty = document.createElement('div');
        empty.className = 'p-gallery-empty';
        empty.textContent = '그림 미제출';
        card.appendChild(empty);
      }
      grid.appendChild(card);
    }
  }

  // ===== 소켓 이벤트 =====
  socket.on('connect', () => {
    if (!idleDisconnected) connectPresent();
  });

  socket.on('presentMeta', (newMeta) => {
    applyMeta(newMeta);
  });

  socket.on('classClosed', (msg) => {
    $('present-auth-msg').textContent = msg || '반이 닫혔어요.';
    $('present-auth-notice').classList.remove('hidden');
    $('present-main').classList.add('hidden');
  });

  socket.on('idleOff', () => {
    idleDisconnected = true;
    $('idle-msg').textContent = '15분 동안 움직임이 없어 연결을 잠시 끊었어요.';
    $('idle-overlay').classList.remove('hidden');
  });

  // ===== DOM · 키보드 이벤트 =====
  $('btn-mode-step')?.addEventListener('click', () => { viewMode = 'step'; renderStage(); });
  $('btn-mode-all')?.addEventListener('click', () => { viewMode = 'all'; renderStage(); });

  $('btn-toggle-topic')?.addEventListener('click', () => {
    topicVisible = !topicVisible;
    renderStage();
  });

  $('btn-prev-step')?.addEventListener('click', () => {
    if (!currentDetail || stepIndex <= 0) return;
    stepIndex--;
    renderStepView();
  });

  $('btn-next-step')?.addEventListener('click', () => {
    if (!currentDetail) return;
    const max = (currentDetail.steps || []).length;
    if (stepIndex < max) {
      stepIndex++;
      renderStepView();
    }
  });

  $('btn-fullscreen')?.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  $('btn-refresh-meta')?.addEventListener('click', () => {
    socket.emit('getPresentMeta', (res) => {
      if (res && res.ok) {
        applyMeta(res.meta);
        showToast('최신 결과를 불러왔어요.');
      }
    });
  });

  $('btn-present-retry')?.addEventListener('click', connectPresent);
  $('btn-reconnect')?.addEventListener('click', () => location.reload());

  document.addEventListener('keydown', (e) => {
    if (!currentDetail || viewMode !== 'step') return;
    if (e.key === 'ArrowRight' || e.key === ' ') {
      e.preventDefault();
      $('btn-next-step')?.click();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      $('btn-prev-step')?.click();
    }
  });
})();
