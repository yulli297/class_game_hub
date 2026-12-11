// =============================================================
//  릴레이 그림 그리기 — 학생 화면 로직
// =============================================================
(function () {
  const socket = io('/draw-relay', { reconnection: true, reconnectionDelay: 1000 });
  const $ = id => document.getElementById(id);

  const SESSION_KEY = 'draw_relay_student_session';
  const TOKEN_KEY = 'draw_relay_student_token';

  const VIEWS = [
    'view-class', 'view-classpw', 'view-name', 'view-lobby',
    'view-topic', 'view-peek', 'view-draw', 'view-finished', 'view-spectator',
  ];

  let allClasses = [];
  let selectedClass = '';
  let joinedClass = '';
  let savedSpw = '';
  let myName = '';
  let myToken = getOrCreateToken();
  let lastState = null;
  let clockOffset = 0;
  let currentDrawKey = '';
  let submittingSeq = -1;
  let toastTimer = null;
  let idleDisconnected = false;

  function getOrCreateToken() {
    try {
      let t = sessionStorage.getItem(TOKEN_KEY);
      if (!t) {
        t = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
        sessionStorage.setItem(TOKEN_KEY, t);
      }
      return t;
    } catch (_) {
      return 't' + Math.random().toString(36).slice(2);
    }
  }

  function saveSession() {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        className: joinedClass,
        spw: savedSpw,
        name: myName,
      }));
    } catch (_) {}
  }

  function loadSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  function clearSession(keepClass) {
    try {
      if (keepClass && joinedClass) {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({
          className: joinedClass,
          spw: savedSpw,
          name: '',
        }));
      } else {
        sessionStorage.removeItem(SESSION_KEY);
      }
    } catch (_) {}
  }

  function showView(viewId) {
    for (const id of VIEWS) {
      const el = $(id);
      if (el) el.classList.toggle('active', id === viewId);
    }
  }

  function showToast(msg) {
    const el = $('toast');
    if (!el || !msg) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function shakeEl(el) {
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  // ===== 15분 무입력 방지용 활동 신호 =====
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

  // ===== 반 목록 렌더링 =====
  function renderClassList() {
    const box = $('class-list');
    if (!box) return;
    const q = ($('class-search')?.value || '').trim().toLowerCase();
    const list = q ? allClasses.filter(c => c.toLowerCase().includes(q)) : allClasses;
    box.innerHTML = '';
    if (!list.length) {
      const empty = document.createElement('p');
      empty.className = 'empty-text';
      empty.textContent = allClasses.length ? '검색 결과가 없어요.' : '아직 열린 반이 없어요. 선생님이 반을 열면 여기에 나타나요.';
      box.appendChild(empty);
      return;
    }
    for (const cname of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'class-item';
      btn.textContent = cname;
      btn.addEventListener('click', () => selectClass(cname));
      box.appendChild(btn);
    }
  }

  function selectClass(cname) {
    selectedClass = cname;
    $('pw-class').textContent = cname;
    $('classpw-input').value = '';
    $('classpw-msg').textContent = '';
    showView('view-classpw');
    setTimeout(() => $('classpw-input')?.focus(), 50);
  }

  function enterClass(cname, spw, autoName) {
    socket.emit('joinClass', { name: cname, pw: spw }, (res) => {
      if (!res || !res.ok) {
        if (res && res.noClass) {
          clearSession(false);
          $('class-msg').textContent = res.msg;
          showView('view-class');
          socket.emit('browse', list => { allClasses = list || []; renderClassList(); });
        } else {
          $('classpw-msg').textContent = (res && res.msg) || '입장할 수 없어요.';
          shakeEl($('classpw-input'));
          showView('view-classpw');
        }
        return;
      }
      joinedClass = res.name;
      savedSpw = spw;
      $('name-class').textContent = joinedClass;
      $('lobby-class').textContent = joinedClass;
      saveSession();
      if (autoName) {
        loginStudent(autoName);
      } else {
        $('name-input').value = '';
        $('name-msg').textContent = '';
        showView('view-name');
        setTimeout(() => $('name-input')?.focus(), 50);
      }
    });
  }

  function loginStudent(name) {
    socket.emit('studentLogin', { name, token: myToken }, (res) => {
      if (!res || !res.ok) {
        if (res && res.needClass) {
          showView('view-class');
        } else {
          $('name-msg').textContent = (res && res.msg) || '입장할 수 없어요.';
          shakeEl($('name-input'));
          showView('view-name');
        }
        return;
      }
      myName = res.name;
      saveSession();
      if (res.resumed) showToast('원래 자리로 이어서 들어왔어요!');
    });
  }

  // ===== 상태 렌더링 =====
  function renderMembersPills(container, members, mySid) {
    if (!container) return;
    container.innerHTML = '';
    for (const m of members || []) {
      const span = document.createElement('span');
      span.className = 'member-chip' + (m.sid === mySid ? ' is-me' : '') + (m.connected ? '' : ' offline');
      span.textContent = m.name + (m.connected ? '' : ' (끊김)');
      container.appendChild(span);
    }
  }

  function renderState(st) {
    lastState = st;
    if (st.serverNow) clockOffset = st.serverNow - Date.now();
    if (!st.me) return;

    myName = st.me.name;
    const status = st.status;

    if (status === 'lobby') {
      currentDrawKey = '';
      if (window.SketchPad) { window.SketchPad.setEnabled(false); window.SketchPad.reset(); }
      $('lobby-class').textContent = st.name;
      $('lobby-me').textContent = myName;
      const list = st.students || [];
      $('lobby-count').textContent = String(list.filter(x => x.connected).length);
      const grid = $('lobby-grid');
      grid.innerHTML = '';
      for (const s of list) {
        const chip = document.createElement('span');
        chip.className = 'student-chip' + (s.sid === st.me.sid ? ' is-me' : '') + (s.connected ? '' : ' offline');
        chip.textContent = s.name;
        grid.appendChild(chip);
      }
      showView('view-lobby');
      return;
    }

    // 게임 진행 중 뒤늦게 입장한 학생
    if (!st.inGame || !st.myGroup) {
      $('spec-class').textContent = st.name;
      $('spec-me').textContent = myName;
      $('spec-status').textContent = status === 'finished'
        ? '게임이 끝났어요. 곧 다음 게임이 열려요!'
        : `지금 ${st.round || 1}라운드가 진행 중이에요. 다음 게임부터 함께할 수 있어요!`;
      showView('view-spectator');
      return;
    }

    const paused = !!st.myGroup.paused;
    const banned = !!(st.myTask && st.myTask.banned);

    if (status === 'topic') {
      if (window.SketchPad) window.SketchPad.setEnabled(false);
      $('topic-group').textContent = st.myGroup.name;
      renderMembersPills($('topic-members'), st.myGroup.members, st.me.sid);
      $('topic-paused-overlay').classList.toggle('hidden', !paused);

      const submitted = !!st.submitted;
      $('form-topic').classList.toggle('hidden', submitted);
      $('topic-done-box').classList.toggle('hidden', !submitted);
      if (submitted && st.myTask) {
        $('topic-submitted-text').textContent = banned
          ? '선생님이 이 주제를 숨겼어요.'
          : (st.myTask.topic || '');
      }
      showView('view-topic');
      updateTimers();
      return;
    }

    if (status === 'peek') {
      if (window.SketchPad) window.SketchPad.setEnabled(false);
      $('peek-group').textContent = st.myGroup.name;
      $('peek-round').textContent = `${st.round} / ${st.totalRounds} 라운드`;
      $('peek-paused-overlay').classList.toggle('hidden', !paused);
      $('peek-banned-msg').classList.toggle('hidden', !banned);
      if (banned || paused) {
        $('peek-img').src = '';
        $('peek-img').classList.add('hidden');
        $('peek-empty-msg').classList.add('hidden');
      } else if (st.myTask && !st.myTask.hasPrev) {
        $('peek-img').src = '';
        $('peek-img').classList.add('hidden');
        $('peek-empty-msg').classList.remove('hidden');
      }
      showView('view-peek');
      updateTimers();
      return;
    }

    if (status === 'draw') {
      $('draw-group').textContent = st.myGroup.name;
      $('draw-round').textContent = `${st.round} / ${st.totalRounds} 라운드`;

      const draftKey = `draw_relay_draft_${st.name}_${myName}_${st.gameId}_${st.round}`;
      if (currentDrawKey !== draftKey) {
        currentDrawKey = draftKey;
        submittingSeq = -1;
        if (window.SketchPad) {
          const restored = window.SketchPad.setDraftKey(draftKey);
          if (restored) showToast('이전에 그리던 그림을 불러왔어요!');
        }
      }

      const showTopic = !!(st.myTask && st.myTask.showTopic && st.myTask.topic && !banned);
      $('draw-topic-bar').classList.toggle('hidden', !showTopic);
      if (showTopic) $('draw-topic-text').textContent = st.myTask.topic;

      $('draw-paused-overlay').classList.toggle('hidden', !paused);
      $('draw-banned-overlay').classList.toggle('hidden', !banned || paused);
      $('draw-done-overlay').classList.toggle('hidden', !st.submitted || paused || banned);

      const canDraw = !paused && !banned && !st.submitted && !st.collecting;
      if (window.SketchPad) window.SketchPad.setEnabled(canDraw);

      const submitBtn = $('btn-draw-submit');
      if (submitBtn) {
        submitBtn.disabled = !canDraw;
        submitBtn.textContent = st.collecting ? '자동 제출 중...' : (st.submitted ? '제출 완료' : '그림 제출');
      }

      showView('view-draw');
      updateTimers();
      // 수집 중에 다시 접속해 autoSubmit 신호를 놓친 경우에도 그리던 그림 제출
      if (st.collecting && !st.submitted) doSubmitDrawing(true);
      return;
    }

    if (status === 'finished') {
      if (window.SketchPad) window.SketchPad.setEnabled(false);
      $('finish-group').textContent = st.myGroup.name;
      $('finish-reason').textContent = st.endReason || '모든 릴레이 라운드가 끝났어요!';
      showView('view-finished');
    }
  }

  // ===== 그림 제출 =====
  function doSubmitDrawing(isAuto) {
    if (!lastState || lastState.status !== 'draw') return;
    if (lastState.submitted) return;
    if (lastState.myGroup && lastState.myGroup.paused) return;
    if (lastState.myTask && lastState.myTask.banned) return;
    if (submittingSeq === lastState.roundSeq) return;

    submittingSeq = lastState.roundSeq;
    const seq = lastState.roundSeq;
    const draftToClear = currentDrawKey;

    if (window.SketchPad) window.SketchPad.setEnabled(false);
    const submitBtn = $('btn-draw-submit');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = isAuto ? '자동 제출 중...' : '제출 중...';
    }

    let imageData = '';
    // 아무것도 안 그렸으면 빈 값 → 서버가 '미제출'로 처리해 다음 친구는 그 전 그림을 이어받음
    if (window.SketchPad && window.SketchPad.hasStrokes()) {
      imageData = window.SketchPad.exportImage();
    }

    socket.emit('submitDrawing', { roundSeq: seq, imageData }, (res) => {
      if (res && res.ok) {
        if (window.SketchPad) window.SketchPad.clearDraft(draftToClear);
        if (!isAuto) showToast('그림을 제출했어요! 친구들을 기다려요.');
      } else {
        submittingSeq = -1;
        if (res && !res.stale) {
          showToast((res && res.msg) || '제출에 실패했어요. 다시 눌러 주세요.');
          if (lastState && lastState.status === 'draw' && !lastState.submitted) {
            if (window.SketchPad) window.SketchPad.setEnabled(true);
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '그림 제출'; }
          }
        }
      }
    });
  }

  // ===== 타이머 표시 =====
  function updateTimers() {
    if (!lastState || !lastState.phaseEndTime) return;
    const remainSec = Math.max(0, Math.ceil((lastState.phaseEndTime - (Date.now() + clockOffset)) / 1000));
    const urgent = remainSec <= 10;
    const pairs = [
      ['topic', $('topic-timer')],
      ['peek', $('peek-timer')],
      ['draw', $('draw-timer')],
    ];
    for (const [phase, el] of pairs) {
      if (!el || lastState.status !== phase) continue;
      el.textContent = (phase === 'draw' && lastState.collecting) ? '제출!' : `${remainSec}초`;
      el.classList.toggle('urgent', urgent);
    }
  }
  setInterval(updateTimers, 250);

  // ===== 소켓 이벤트 수신 =====
  socket.on('connect', () => {
    if (idleDisconnected) return;
    const saved = loadSession();
    const urlClass = new URLSearchParams(location.search).get('c');

    if (saved && saved.className && saved.spw) {
      enterClass(saved.className, saved.spw, saved.name || '');
    } else if (urlClass) {
      selectClass(urlClass);
    } else {
      socket.emit('browse', (list) => {
        allClasses = list || [];
        renderClassList();
      });
    }
  });

  // 제출 응답을 못 받고 끊기면 다시 제출할 수 있게 잠금 해제
  socket.on('disconnect', () => { submittingSeq = -1; });

  socket.on('classList', (list) => {
    allClasses = list || [];
    renderClassList();
  });

  socket.on('state', (st) => {
    renderState(st);
  });

  socket.on('peekImage', (data) => {
    if (!data) return;
    const img = $('peek-img');
    const emptyMsg = $('peek-empty-msg');
    const bannedMsg = $('peek-banned-msg');
    if (data.banned) {
      img.src = '';
      img.classList.add('hidden');
      emptyMsg.classList.add('hidden');
      bannedMsg.classList.remove('hidden');
      return;
    }
    if (data.paused) {
      img.src = '';
      img.classList.add('hidden');
      return;
    }
    bannedMsg.classList.add('hidden');
    if (data.imageData) {
      img.src = data.imageData;
      img.classList.remove('hidden');
      emptyMsg.classList.add('hidden');
    } else {
      img.src = '';
      img.classList.add('hidden');
      emptyMsg.classList.remove('hidden');
    }
  });

  socket.on('autoSubmit', (data) => {
    if (!lastState || lastState.status !== 'draw') return;
    if (data && data.roundSeq !== lastState.roundSeq) return;
    doSubmitDrawing(true);
  });

  socket.on('toast', (msg) => showToast(msg));

  socket.on('kicked', (msg) => {
    clearSession(true);
    myName = '';
    showToast(msg || '반에서 나왔어요.');
    showView('view-name');
  });

  socket.on('replaced', (msg) => {
    idleDisconnected = true;
    $('idle-msg').textContent = msg || '다른 기기에서 같은 이름으로 접속해 연결이 끊겼어요.';
    $('idle-overlay').classList.remove('hidden');
  });

  socket.on('classClosed', (msg) => {
    clearSession(false);
    joinedClass = ''; myName = '';
    showToast(msg || '반이 닫혔어요.');
    showView('view-class');
    socket.emit('browse', list => { allClasses = list || []; renderClassList(); });
  });

  socket.on('idleOff', () => {
    idleDisconnected = true;
    $('idle-msg').textContent = '15분 동안 움직임이 없어 연결을 잠시 끊었어요.';
    $('idle-overlay').classList.remove('hidden');
  });

  // ===== DOM 이벤트 연결 =====
  $('class-search')?.addEventListener('input', renderClassList);

  $('form-classpw')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const spw = ($('classpw-input').value || '').trim();
    if (!spw) { $('classpw-msg').textContent = '학급 비밀번호를 입력해 주세요.'; return; }
    $('classpw-msg').textContent = '';
    enterClass(selectedClass, spw, '');
  });

  $('btn-back-list')?.addEventListener('click', () => {
    showView('view-class');
    socket.emit('browse', list => { allClasses = list || []; renderClassList(); });
  });

  $('form-name')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = ($('name-input').value || '').trim();
    if (!name) { $('name-msg').textContent = '이름을 입력해 주세요.'; return; }
    $('name-msg').textContent = '';
    loginStudent(name);
  });

  $('btn-change-class')?.addEventListener('click', () => {
    socket.emit('leaveClass');
    clearSession(false);
    joinedClass = ''; myName = '';
    showView('view-class');
    socket.emit('browse', list => { allClasses = list || []; renderClassList(); });
  });

  $('btn-change-name')?.addEventListener('click', () => {
    socket.emit('studentLogout');
    clearSession(true);
    myName = '';
    $('name-input').value = '';
    $('name-msg').textContent = '';
    showView('view-name');
  });

  $('topic-input')?.addEventListener('input', () => {
    const len = ($('topic-input').value || '').length;
    if ($('topic-count')) $('topic-count').textContent = `${len} / 30`;
  });

  $('form-topic')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!lastState || lastState.status !== 'topic') return;
    const text = ($('topic-input').value || '').trim();
    $('topic-msg').textContent = '';
    socket.emit('submitTopic', { text, roundSeq: lastState.roundSeq }, (res) => {
      if (!res || !res.ok) {
        $('topic-msg').textContent = (res && res.msg) || '주제를 다시 확인해 주세요.';
        shakeEl($('topic-input'));
        return;
      }
      $('topic-input').value = '';
      if ($('topic-count')) $('topic-count').textContent = '0 / 30';
      showToast('주제를 제출했어요!');
    });
  });

  $('btn-draw-submit')?.addEventListener('click', () => {
    doSubmitDrawing(false);
  });

  $('btn-reconnect')?.addEventListener('click', () => {
    location.reload();
  });

  // 스케치 엔진 초기화
  if (window.SketchPad) {
    window.SketchPad.init($('draw-canvas'), $('draw-toolbar'));
  }
})();
