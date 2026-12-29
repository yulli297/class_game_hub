// =============================================================
//  텔레스트레이션 — 학생 화면 로직 (/telestrations/)
//  · topic(0R) → draw(홀수 R) ↔ guess(짝수 R) → finished
//  · 마감 전 수정·재제출 허용, 조기 넘어가기 없음, 시간 초과 자동 수집
// =============================================================
(function () {
  const socket = io('/telestrations', { reconnection: true, reconnectionDelay: 1000 });
  const $ = id => document.getElementById(id);

  const SESSION_KEY = 'telestrations_student_session';
  const TOKEN_KEY = 'telestrations_student_token';

  const VIEWS = [
    'view-class', 'view-classpw', 'view-name', 'view-lobby',
    'view-topic', 'view-draw', 'view-guess', 'view-finished', 'view-spectator',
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
  let lastGuessSeq = -1;
  let lastTopicSeq = -1;
  let editingSeq = -1;      // 현재 라운드에서 "다시 수정하기" 모드인지 추적
  let submittingSeq = -1;
  let autoSentSeq = -1;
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
    const prevSeq = lastState ? lastState.roundSeq : -1;
    lastState = st;
    if (st.serverNow) clockOffset = st.serverNow - Date.now();
    if (!st.me) return;

    if (prevSeq !== st.roundSeq) {
      editingSeq = -1;
      submittingSeq = -1;
      autoSentSeq = -1;
    }

    myName = st.me.name;
    const status = st.status;

    if (status === 'lobby') {
      if (currentDrawKey && window.SketchPad) window.SketchPad.clearDraft(currentDrawKey);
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
    const isEditing = editingSeq === st.roundSeq && !st.collecting;

    if (status === 'topic') {
      if (window.SketchPad) window.SketchPad.setEnabled(false);
      $('topic-group').textContent = st.myGroup.name;
      renderMembersPills($('topic-members'), st.myGroup.members, st.me.sid);
      $('topic-paused-overlay').classList.toggle('hidden', !paused);
      $('topic-banned-overlay').classList.toggle('hidden', !banned || paused);

      if (lastTopicSeq !== st.roundSeq) {
        lastTopicSeq = st.roundSeq;
        $('topic-input').value = (st.myTask && st.myTask.topic) ? st.myTask.topic : '';
        $('topic-count').textContent = `${$('topic-input').value.length} / 30`;
        $('topic-msg').textContent = '';
      }

      const showDone = !!st.submitted && !isEditing;
      $('form-topic').classList.toggle('hidden', showDone);
      $('topic-done-box').classList.toggle('hidden', !showDone);
      if (showDone && st.myTask) {
        $('topic-submitted-text').textContent = st.myTask.topic || '';
      }
      const editBtn = $('btn-topic-edit');
      if (editBtn) editBtn.disabled = paused || banned || !!st.collecting;
      const submitBtn = $('btn-topic-submit');
      if (submitBtn) {
        submitBtn.disabled = paused || banned || !!st.collecting;
        submitBtn.textContent = st.collecting ? '마감 중...' : (st.submitted ? '수정한 주제 제출하기' : '주제 제출하기');
      }

      showView('view-topic');
      updateTimers();
      if (st.collecting) doAutoSubmitIfNeeded();
      return;
    }

    if (status === 'draw') {
      $('draw-group').textContent = st.myGroup.name;
      $('draw-round').textContent = `${st.round} / ${st.totalRounds} 라운드`;

      const draftKey = `telestrations_draft_${st.name}_${myName}_${st.gameId}_${st.round}`;
      if (currentDrawKey !== draftKey) {
        if (currentDrawKey && window.SketchPad) window.SketchPad.clearDraft(currentDrawKey);
        currentDrawKey = draftKey;
        if (window.SketchPad) {
          const restored = window.SketchPad.setDraftKey(draftKey);
          if (restored) showToast('이전에 그리던 그림을 불러왔어요!');
        }
      }

      const promptBar = $('draw-prompt-bar');
      const promptLabel = $('draw-prompt-label');
      const promptText = $('draw-prompt-text');
      if (banned) {
        promptBar.classList.add('is-missing');
        promptLabel.textContent = '안내';
        promptText.textContent = '선생님이 이 스케치북을 숨겼어요.';
      } else if (st.myTask && st.myTask.promptMissing) {
        promptBar.classList.add('is-missing');
        promptLabel.textContent = '자유 그리기';
        promptText.textContent = st.myTask.promptSource === 'topic'
          ? '앞 친구가 주제를 적지 못했어요. 자유롭게 그림을 그려 보세요!'
          : '앞 친구가 정답을 적지 못했어요. 자유롭게 그림을 그려 보세요!';
      } else {
        promptBar.classList.remove('is-missing');
        promptLabel.textContent = (st.myTask && st.myTask.promptSource === 'topic') ? '그릴 주제' : '앞 친구가 맞힌 글자';
        promptText.textContent = (st.myTask && st.myTask.promptText) || '';
      }

      const showDone = !!st.submitted && !isEditing;
      $('draw-paused-overlay').classList.toggle('hidden', !paused);
      $('draw-banned-overlay').classList.toggle('hidden', !banned || paused);
      $('draw-done-overlay').classList.toggle('hidden', !showDone || paused || banned);

      const editBtn = $('btn-draw-edit');
      if (editBtn) editBtn.disabled = paused || banned || !!st.collecting;

      const canDraw = !paused && !banned && !showDone && !st.collecting;
      if (window.SketchPad) window.SketchPad.setEnabled(canDraw);

      const submitBtn = $('btn-draw-submit');
      if (submitBtn) {
        submitBtn.disabled = !canDraw;
        submitBtn.textContent = st.collecting
          ? '마감 중...'
          : (showDone ? '제출 완료' : (st.submitted ? '수정한 그림 제출' : '그림 제출'));
      }

      showView('view-draw');
      updateTimers();
      if (st.collecting) doAutoSubmitIfNeeded();
      return;
    }

    if (status === 'guess') {
      if (window.SketchPad) window.SketchPad.setEnabled(false);
      $('guess-group').textContent = st.myGroup.name;
      $('guess-round').textContent = `${st.round} / ${st.totalRounds} 라운드`;
      $('guess-paused-overlay').classList.toggle('hidden', !paused);
      $('guess-banned-msg').classList.toggle('hidden', !banned);

      if (lastGuessSeq !== st.roundSeq) {
        lastGuessSeq = st.roundSeq;
        $('guess-img').src = '';
        $('guess-img').classList.add('hidden');
        $('guess-empty-msg').classList.add('hidden');
        $('guess-input').value = (st.myTask && st.myTask.myGuess) ? st.myTask.myGuess : '';
        $('guess-count').textContent = `${$('guess-input').value.length} / 30`;
        $('guess-msg').textContent = '';
      }

      if (banned || paused) {
        $('guess-img').classList.add('hidden');
        $('guess-empty-msg').classList.add('hidden');
      } else if (st.myTask && !st.myTask.hasPrevImage) {
        $('guess-img').src = '';
        $('guess-img').classList.add('hidden');
        $('guess-empty-msg').classList.remove('hidden');
      }

      const showDone = !!st.submitted && !isEditing;
      $('form-guess').classList.toggle('hidden', showDone || banned || paused);
      $('guess-done-box').classList.toggle('hidden', !showDone || banned || paused);
      if (showDone && st.myTask) {
        $('guess-submitted-text').textContent = st.myTask.myGuess || '';
      }
      const editBtn = $('btn-guess-edit');
      if (editBtn) editBtn.disabled = paused || banned || !!st.collecting;
      const submitBtn = $('btn-guess-submit');
      if (submitBtn) {
        submitBtn.disabled = paused || banned || !!st.collecting;
        submitBtn.textContent = st.collecting ? '마감 중...' : (st.submitted ? '수정한 정답 제출' : '정답 제출');
      }

      showView('view-guess');
      updateTimers();
      if (st.collecting) doAutoSubmitIfNeeded();
      return;
    }

    if (status === 'finished') {
      if (currentDrawKey && window.SketchPad) window.SketchPad.clearDraft(currentDrawKey);
      currentDrawKey = '';
      if (window.SketchPad) window.SketchPad.setEnabled(false);
      $('finish-group').textContent = st.myGroup.name;
      $('finish-reason').textContent = st.endReason || '모든 릴레이 라운드가 끝났어요!';
      showView('view-finished');
    }
  }

  // ===== 제출 처리 =====
  function doSubmitTopic(isAuto) {
    if (!lastState || lastState.status !== 'topic') return;
    if (lastState.myGroup && lastState.myGroup.paused) return;
    if (lastState.myTask && lastState.myTask.banned) return;
    const seq = lastState.roundSeq;
    const text = ($('topic-input').value || '').trim();
    if (!isAuto) $('topic-msg').textContent = '';

    socket.emit('submitTopic', { text, roundSeq: seq, auto: !!isAuto }, (res) => {
      if (res && res.ok) {
        editingSeq = -1;
        if (!isAuto) showToast('주제를 제출했어요! 시간이 끝날 때까지 수정할 수 있어요.');
      } else if (!isAuto) {
        $('topic-msg').textContent = (res && res.msg) || '주제를 다시 확인해 주세요.';
        shakeEl($('topic-input'));
      }
    });
  }

  function doSubmitDrawing(isAuto) {
    if (!lastState || lastState.status !== 'draw') return;
    if (lastState.myGroup && lastState.myGroup.paused) return;
    if (lastState.myTask && lastState.myTask.banned) return;
    if (!isAuto && submittingSeq === lastState.roundSeq) return;

    const seq = lastState.roundSeq;
    let imageData = '';
    if (window.SketchPad && window.SketchPad.hasStrokes()) {
      imageData = window.SketchPad.exportImage();
    }
    if (!isAuto && !imageData) {
      showToast('그림을 먼저 그린 뒤 제출해 주세요.');
      return;
    }

    submittingSeq = seq;
    if (window.SketchPad) window.SketchPad.setEnabled(false);
    const submitBtn = $('btn-draw-submit');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = isAuto ? '자동 제출 중...' : '제출 중...';
    }

    socket.emit('submitDrawing', { roundSeq: seq, imageData, auto: !!isAuto }, (res) => {
      submittingSeq = -1;
      if (res && res.ok) {
        editingSeq = -1;
        if (!isAuto) showToast('그림을 제출했어요! 시간이 끝날 때까지 수정할 수 있어요.');
      } else if (!isAuto) {
        if (res && !res.stale) {
          showToast((res && res.msg) || '제출에 실패했어요. 다시 눌러 주세요.');
          if (lastState && lastState.status === 'draw') {
            if (window.SketchPad) window.SketchPad.setEnabled(true);
            if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '그림 제출'; }
          }
        }
      }
    });
  }

  function doSubmitGuess(isAuto) {
    if (!lastState || lastState.status !== 'guess') return;
    if (lastState.myGroup && lastState.myGroup.paused) return;
    if (lastState.myTask && lastState.myTask.banned) return;
    const seq = lastState.roundSeq;
    const text = ($('guess-input').value || '').trim();
    if (!isAuto) $('guess-msg').textContent = '';

    socket.emit('submitGuess', { text, roundSeq: seq, auto: !!isAuto }, (res) => {
      if (res && res.ok) {
        editingSeq = -1;
        if (!isAuto) showToast('정답을 제출했어요! 시간이 끝날 때까지 수정할 수 있어요.');
      } else if (!isAuto) {
        $('guess-msg').textContent = (res && res.msg) || '정답을 다시 확인해 주세요.';
        shakeEl($('guess-input'));
      }
    });
  }

  // 시간 종료 시 미제출자 또는 수정 중인 학생의 현재 상태를 자동 제출
  function doAutoSubmitIfNeeded() {
    if (!lastState) return;
    const seq = lastState.roundSeq;
    if (autoSentSeq === seq) return;
    if (lastState.myGroup && lastState.myGroup.paused) return;
    if (lastState.myTask && lastState.myTask.banned) return;

    const needsSend = !lastState.submitted || editingSeq === seq;
    if (!needsSend) return;
    autoSentSeq = seq;

    if (lastState.status === 'topic') doSubmitTopic(true);
    else if (lastState.status === 'draw') doSubmitDrawing(true);
    else if (lastState.status === 'guess') doSubmitGuess(true);
  }

  // ===== 타이머 표시 =====
  function updateTimers() {
    if (!lastState || !lastState.phaseEndTime) return;
    const remainSec = Math.max(0, Math.ceil((lastState.phaseEndTime - (Date.now() + clockOffset)) / 1000));
    const urgent = remainSec <= 10;
    const pairs = [
      ['topic', $('topic-timer')],
      ['draw', $('draw-timer')],
      ['guess', $('guess-timer')],
    ];
    for (const [phase, el] of pairs) {
      if (!el || lastState.status !== phase) continue;
      el.textContent = lastState.collecting ? '마감!' : `${remainSec}초`;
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

  socket.on('disconnect', () => { submittingSeq = -1; });

  socket.on('classList', (list) => {
    allClasses = list || [];
    renderClassList();
  });

  socket.on('state', (st) => renderState(st));

  socket.on('guessImage', (data) => {
    if (!data) return;
    if (lastState && data.roundSeq != null && data.roundSeq !== lastState.roundSeq) return;
    const img = $('guess-img');
    const emptyMsg = $('guess-empty-msg');
    const bannedMsg = $('guess-banned-msg');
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
    if (!lastState) return;
    if (data && data.roundSeq !== lastState.roundSeq) return;
    doAutoSubmitIfNeeded();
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
    doSubmitTopic(false);
  });

  $('btn-topic-edit')?.addEventListener('click', () => {
    if (!lastState || lastState.status !== 'topic' || lastState.collecting) return;
    editingSeq = lastState.roundSeq;
    $('topic-input').value = (lastState.myTask && lastState.myTask.topic) || '';
    $('topic-count').textContent = `${$('topic-input').value.length} / 30`;
    $('topic-msg').textContent = '';
    renderState(lastState);
    setTimeout(() => $('topic-input')?.focus(), 30);
  });

  $('btn-draw-submit')?.addEventListener('click', () => {
    doSubmitDrawing(false);
  });

  $('btn-draw-edit')?.addEventListener('click', () => {
    if (!lastState || lastState.status !== 'draw' || lastState.collecting) return;
    editingSeq = lastState.roundSeq;
    renderState(lastState);
  });

  $('guess-input')?.addEventListener('input', () => {
    const len = ($('guess-input').value || '').length;
    if ($('guess-count')) $('guess-count').textContent = `${len} / 30`;
  });

  $('form-guess')?.addEventListener('submit', (e) => {
    e.preventDefault();
    doSubmitGuess(false);
  });

  $('btn-guess-edit')?.addEventListener('click', () => {
    if (!lastState || lastState.status !== 'guess' || lastState.collecting) return;
    editingSeq = lastState.roundSeq;
    $('guess-input').value = (lastState.myTask && lastState.myTask.myGuess) || '';
    $('guess-count').textContent = `${$('guess-input').value.length} / 30`;
    $('guess-msg').textContent = '';
    renderState(lastState);
    setTimeout(() => $('guess-input')?.focus(), 30);
  });

  $('btn-reconnect')?.addEventListener('click', () => location.reload());

  if (window.SketchPad) {
    window.SketchPad.init($('draw-canvas'), $('draw-toolbar'));
  }
})();
