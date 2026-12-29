// =============================================================
//  텔레스트레이션 — TV 결과 발표 화면 로직 (/telestrations/present)
//  · 모둠 탭 → 스케치북(작성자) 탭 (금지 체인 서버 자동 제외)
//  · 온디맨드 로딩: 선택한 체인 1개의 상세만 getChainDetail로 요청
//  · 0단계~마지막 단계는 화면 한가운데에 크게 1단계씩 공개
//  · 마지막 단계 다음 클릭 시 전체 단계를 한 화면 등분 그리드(기본 6등분)로 표시
// =============================================================
(function () {
  const socket = io('/telestrations', { reconnection: true, reconnectionDelay: 1000 });
  const $ = id => document.getElementById(id);

  const SESSION_KEY = 'telestrations_teacher_session';

  let meta = null;
  let selectedGid = '';
  let selectedCid = '';
  let currentDetail = null;
  let detailSig = '';
  let stepIndex = 0; // 0..steps.length = 개별 단계 크게 보기, steps.length + 1 = 전체 한눈에 보기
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

  function sigOf(ch) {
    return [meta.gameId, ch.cid, ch.stepCount, ch.drawnCount, ch.guessCount, ch.topic].join('|');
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
      detailSig = '';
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
        selectChain(gr.gid, gr.chains[0].cid, false);
      } else if (sigOf(cur) !== detailSig) {
        const sameGame = detailSig.startsWith(meta.gameId + '|');
        if (!sameGame) { currentDetail = null; renderStage(); }
        selectChain(gr.gid, cur.cid, sameGame);
      }
    } else {
      selectedCid = '';
      currentDetail = null;
      detailSig = '';
      renderStage();
    }
  }

  function renderGroupTabs() {
    const box = $('p-group-tabs');
    if (!box) return;
    box.innerHTML = '';
    for (const gr of (meta && meta.groups) || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'group-tab-btn' + (gr.gid === selectedGid ? ' active' : '');
      btn.dataset.gid = gr.gid;
      btn.textContent = `${gr.name} (${gr.chains.length})`;
      btn.addEventListener('click', () => {
        selectedGid = gr.gid;
        renderGroupTabs();
        renderChainTabs();
        if (gr.chains.length) selectChain(gr.gid, gr.chains[0].cid, false);
        else { selectedCid = ''; currentDetail = null; detailSig = ''; renderStage(); }
      });
      box.appendChild(btn);
    }
  }

  function renderChainTabs() {
    const nav = $('p-chain-tabs');
    if (!nav) return;
    nav.innerHTML = '';
    const gr = (meta && meta.groups || []).find(g => g.gid === selectedGid);
    if (!gr || !gr.chains.length) {
      const span = document.createElement('span');
      span.className = 'empty-text';
      span.textContent = '표시할 스케치북이 없어요.';
      nav.appendChild(span);
      return;
    }
    for (const ch of gr.chains) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chain-tab-btn' + (ch.cid === selectedCid ? ' active' : '');
      btn.dataset.cid = ch.cid;
      btn.textContent = `${ch.authorName}의 스케치북`;
      btn.addEventListener('click', () => selectChain(gr.gid, ch.cid, false));
      nav.appendChild(btn);
    }
  }

  function selectChain(gid, cid, keepStep) {
    selectedGid = gid;
    selectedCid = cid;
    renderChainTabs();
    socket.emit('getChainDetail', { gid, cid }, (res) => {
      if (!res || !res.ok || !res.detail) {
        showToast((res && res.msg) || '스케치북을 불러올 수 없어요.');
        return;
      }
      currentDetail = res.detail;
      const gr = (meta && meta.groups || []).find(g => g.gid === gid);
      const ch = gr && gr.chains.find(c => c.cid === cid);
      detailSig = ch ? sigOf(ch) : '';

      const summaryIdx = currentDetail.steps.length + 1;
      if (keepStep) stepIndex = Math.min(stepIndex, summaryIdx);
      else stepIndex = 0; // 항상 0단계(처음 주제)부터 1단계씩 공개
      renderStage();
    });
  }

  function badgeLabelOf(item) {
    if (item.kind === 'topic') return '0단계 · 첫 주제';
    if (item.kind === 'draw') return `${item.round}라운드 · 그림`;
    return `${item.round}라운드 · 맞히기`;
  }

  function emptyMessageOf(item) {
    if (item.kind === 'topic') return '주제가 입력되지 않았어요.';
    if (item.kind === 'draw') return '그림이 제출되지 않았어요.';
    return '정답이 입력되지 않았어요.';
  }

  function buildSummaryCard(item) {
    const card = document.createElement('article');
    card.className = `summary-card kind-${item.kind}` + (item.skipped ? ' is-skipped' : '');

    const head = document.createElement('div');
    head.className = 'summary-card-head';

    const badge = document.createElement('span');
    badge.className = `reveal-badge badge-${item.kind}`;
    badge.textContent = badgeLabelOf(item);

    const actor = document.createElement('span');
    actor.className = 'summary-actor';
    actor.textContent = item.actorName;

    head.appendChild(badge);
    head.appendChild(actor);
    card.appendChild(head);

    const body = document.createElement('div');
    body.className = 'summary-card-body';

    if (item.kind === 'draw') {
      if (item.imageData && !item.skipped) {
        const img = document.createElement('img');
        img.className = 'summary-img';
        img.src = item.imageData;
        img.alt = `${item.round}라운드 ${item.actorName}의 그림`;
        body.appendChild(img);
      } else {
        const empty = document.createElement('div');
        empty.className = 'summary-empty';
        empty.textContent = emptyMessageOf(item);
        body.appendChild(empty);
      }
    } else {
      if (item.text && !item.skipped) {
        const txt = document.createElement('p');
        txt.className = 'summary-text';
        txt.textContent = item.text;
        body.appendChild(txt);
      } else {
        const empty = document.createElement('div');
        empty.className = 'summary-empty';
        empty.textContent = emptyMessageOf(item);
        body.appendChild(empty);
      }
    }

    card.appendChild(body);
    return card;
  }

  function renderStage() {
    const empty = $('p-empty-state');
    const head = $('p-chain-header');
    const sec = $('p-reveal-section');
    const singleView = $('p-single-view');
    const summaryView = $('p-summary-view');
    const summaryGrid = $('p-summary-grid');

    if (!currentDetail) {
      empty.classList.remove('hidden');
      head.classList.add('hidden');
      sec.classList.add('hidden');
      summaryGrid.innerHTML = '';
      return;
    }

    empty.classList.add('hidden');
    head.classList.remove('hidden');
    sec.classList.remove('hidden');

    const allItems = [
      {
        round: 0,
        kind: 'topic',
        actorName: currentDetail.authorName,
        text: currentDetail.topic,
        imageData: null,
        skipped: !!currentDetail.topicSkipped || !currentDetail.topic,
      },
      ...currentDetail.steps,
    ];

    const lastSingleIdx = allItems.length - 1;
    const summaryIdx = allItems.length; // 전체 한눈에 보기 인덱스
    if (stepIndex > summaryIdx) stepIndex = summaryIdx;
    if (stepIndex < 0) stepIndex = 0;

    $('p-chain-group').textContent = currentDetail.groupName;
    $('p-chain-author').textContent = `${currentDetail.authorName}의 스케치북`;

    const isSummary = stepIndex === summaryIdx;
    if (isSummary) {
      $('p-step-progress').textContent = `전체 한눈에 보기 (총 ${allItems.length}단계)`;
      singleView.classList.add('hidden');
      summaryView.classList.remove('hidden');

      const layout = allItems.length <= 2 ? 'grid-2'
        : (allItems.length <= 4 ? 'grid-4'
        : (allItems.length <= 6 ? 'grid-6'
        : (allItems.length <= 8 ? 'grid-8' : 'grid-many')));
      summaryGrid.className = `present-summary-grid ${layout}`;
      summaryGrid.innerHTML = '';
      for (const item of allItems) {
        summaryGrid.appendChild(buildSummaryCard(item));
      }
    } else {
      const item = allItems[stepIndex];
      $('p-step-progress').textContent = `${stepIndex + 1} / ${allItems.length} 단계`;
      summaryView.classList.add('hidden');
      singleView.classList.remove('hidden');

      const card = $('p-single-card');
      card.className = `present-single-card kind-${item.kind}` + (item.skipped ? ' is-skipped' : '');

      const badge = $('p-single-badge');
      badge.className = `reveal-badge badge-${item.kind}`;
      badge.textContent = badgeLabelOf(item);
      $('p-single-actor').textContent = item.actorName;

      const textEl = $('p-single-text');
      const imgEl = $('p-single-img');
      const emptyEl = $('p-single-empty');

      textEl.classList.add('hidden');
      imgEl.classList.add('hidden');
      emptyEl.classList.add('hidden');

      if (item.kind === 'draw') {
        if (item.imageData && !item.skipped) {
          imgEl.src = item.imageData;
          imgEl.alt = `${item.round}라운드 ${item.actorName}의 그림`;
          imgEl.classList.remove('hidden');
        } else {
          imgEl.src = '';
          emptyEl.textContent = emptyMessageOf(item);
          emptyEl.classList.remove('hidden');
        }
      } else {
        imgEl.src = '';
        if (item.text && !item.skipped) {
          textEl.textContent = item.text;
          textEl.classList.remove('hidden');
        } else {
          emptyEl.textContent = emptyMessageOf(item);
          emptyEl.classList.remove('hidden');
        }
      }
    }

    $('btn-prev-step').disabled = stepIndex <= 0;
    const nextBtn = $('btn-next-step');
    if (isSummary) {
      nextBtn.disabled = true;
      nextBtn.textContent = '전체 공개 완료';
    } else if (stepIndex === lastSingleIdx) {
      nextBtn.disabled = false;
      nextBtn.textContent = '전체 한눈에 보기 ▶';
    } else {
      nextBtn.disabled = false;
      nextBtn.textContent = '다음 단계 공개 ▶';
    }
  }

  function stepNext() {
    if (!currentDetail) return;
    const summaryIdx = currentDetail.steps.length + 1;
    if (stepIndex < summaryIdx) {
      stepIndex++;
      renderStage();
    }
  }

  function stepPrev() {
    if (!currentDetail) return;
    if (stepIndex > 0) {
      stepIndex--;
      renderStage();
    }
  }

  // ===== 소켓 이벤트 =====
  socket.on('connect', () => {
    if (!idleDisconnected) connectPresent();
  });

  socket.on('presentMeta', (newMeta) => applyMeta(newMeta));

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
  $('btn-present-retry')?.addEventListener('click', connectPresent);
  $('btn-prev-step')?.addEventListener('click', stepPrev);
  $('btn-next-step')?.addEventListener('click', stepNext);

  $('btn-refresh-meta')?.addEventListener('click', () => {
    socket.emit('getPresentMeta', (res) => {
      if (res && res.ok && res.meta) {
        applyMeta(res.meta);
        showToast('최신 결과를 불러왔어요.');
      }
    });
  });

  $('btn-fullscreen')?.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  document.addEventListener('keydown', (e) => {
    if (!currentDetail) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.key === 'ArrowRight' || e.key === ' ') {
      e.preventDefault();
      stepNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepPrev();
    }
  });

  $('btn-reconnect')?.addEventListener('click', () => location.reload());
})();
