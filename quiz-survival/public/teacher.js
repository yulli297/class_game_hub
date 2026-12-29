// =============================================================
//  살아남아라 상식퀴즈! — 교사 클라이언트 (teacher.js)
//  · 큰 TV/전자칠판 3D 항공뷰 + 반 개설/QR + 설정/문제 관리 + 시상식
// =============================================================
(function () {
  const socket = io('/quiz-survival', { autoConnect: true });

  const TILE_LABELS = { red: '빨강', yellow: '노랑', green: '초록', blue: '파랑' };
  const TILE_ORDER = ['red', 'yellow', 'green', 'blue'];

  let teacherToken = sessionStorage.getItem('qs_teacher_token') || '';
  let myClassName = sessionStorage.getItem('qs_teacher_class') || '';
  let currentState = null;
  let customQuestions = [];
  let defaultCount = 60;
  let arena = null;
  let clockOffsetMs = 0;
  let lastTickSec = -1;

  const $ = (id) => document.getElementById(id);

  function showView(id) {
    document.querySelectorAll('.view').forEach(el => el.classList.remove('active'));
    const el = $(id);
    if (el) el.classList.add('active');
    if (id === 'view-stage' && arena) {
      setTimeout(() => arena.resize(), 40);
    }
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('t-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
  }

  function escHtml(s) {
    return String(s || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  // ===== 교사 로그인 / 반 열기 =====
  function openClass(useTokenOnly) {
    window.QuizSound.unlock();
    const className = ($('t-input-class').value || myClassName || '').trim();
    const pw = ($('t-input-pw').value || '').trim();
    const errEl = $('t-login-error');
    errEl.textContent = '';

    if (!className) { errEl.textContent = '반 이름을 입력해 주세요.'; return; }
    if (!useTokenOnly && !pw && !teacherToken) { errEl.textContent = '교사 비밀번호를 입력해 주세요.'; return; }

    $('t-btn-open').disabled = true;
    socket.emit('teacher:open', {
      className,
      pw,
      token: teacherToken,
    }, (res) => {
      $('t-btn-open').disabled = false;
      if (!res || !res.ok) {
        if (useTokenOnly) {
          teacherToken = '';
          sessionStorage.removeItem('qs_teacher_token');
          return;
        }
        errEl.textContent = (res && res.msg) || '반을 열지 못했어요.';
        return;
      }

      teacherToken = res.token;
      myClassName = res.className;
      sessionStorage.setItem('qs_teacher_token', teacherToken);
      sessionStorage.setItem('qs_teacher_class', myClassName);
      customQuestions = res.customQuestions || [];
      defaultCount = res.defaultCount || 60;

      if (!arena) {
        arena = new window.QuizArena3D($('t-arena-container'), { mode: 'teacher' });
      }
      setupQr(myClassName);
      renderCustomQuestions();
      showView('view-stage');
      applyState(res.state);
      window.QuizSound.startBgm('/quiz-survival/audio/bgm.mp3', 0.22);
    });
  }

  function setupQr(className) {
    const joinUrl = `${location.origin}/quiz-survival/?c=${encodeURIComponent(className)}`;
    $('t-qr-img').src = `/quiz-survival/qr?c=${encodeURIComponent(className)}`;
    $('t-join-url').textContent = joinUrl;
    $('t-btn-copy').onclick = () => {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(joinUrl).then(() => toast('학생 입장 주소를 복사했어요!')).catch(() => toast(joinUrl));
      } else {
        toast(joinUrl);
      }
    };
  }

  $('t-btn-open').addEventListener('click', () => openClass(false));
  $('t-input-class').addEventListener('keydown', (e) => { if (e.key === 'Enter') openClass(false); });
  $('t-input-pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('t-input-class').focus(); });

  // ===== 설정 변경 =====
  function sendSettings() {
    socket.emit('teacher:settings', {
      mode: $('t-opt-mode').value,
      questionFilter: $('t-opt-filter').value,
      totalRounds: parseInt($('t-opt-rounds').value, 10),
      timeLimitSec: parseInt($('t-opt-time').value, 10),
      pushEnabled: $('t-opt-push').checked,
    }, (res) => {
      if (res && !res.ok && res.msg) toast(res.msg);
    });
  }

  ['t-opt-mode', 't-opt-filter', 't-opt-rounds', 't-opt-time', 't-opt-push'].forEach(id => {
    $(id).addEventListener('change', sendSettings);
  });

  // ===== 게임 제어 버튼 =====
  $('t-btn-start').addEventListener('click', () => {
    window.QuizSound.unlock();
    socket.emit('teacher:start', {}, (res) => {
      if (res && !res.ok && res.msg) toast(res.msg);
    });
  });

  $('t-btn-pause').addEventListener('click', () => {
    socket.emit('teacher:togglePause', {}, (res) => {
      if (res && !res.ok && res.msg) toast(res.msg);
    });
  });

  $('t-btn-skip').addEventListener('click', () => {
    socket.emit('teacher:skipReveal', {}, (res) => {
      if (res && !res.ok && res.msg) toast(res.msg);
    });
  });

  $('t-btn-reset').addEventListener('click', () => {
    socket.emit('teacher:reset', {}, () => toast('대기실로 돌아왔어요.'));
  });

  $('t-btn-again').addEventListener('click', () => {
    window.QuizSound.unlock();
    socket.emit('teacher:start', {}, (res) => {
      if (res && !res.ok && res.msg) toast(res.msg);
    });
  });

  $('t-btn-to-lobby').addEventListener('click', () => {
    socket.emit('teacher:reset', {}, () => toast('대기실로 돌아왔어요.'));
  });

  $('t-btn-close').addEventListener('click', () => {
    if (!confirm('정말 이 반을 닫을까요? 접속한 학생들도 모두 나가게 돼요.')) return;
    socket.emit('teacher:closeClass', {}, () => {
      window.QuizSound.stopBgm();
      teacherToken = '';
      sessionStorage.removeItem('qs_teacher_token');
      showView('view-login');
      toast('반을 닫았어요.');
    });
  });

  $('t-btn-mute').addEventListener('click', () => {
    const m = window.QuizSound.toggleMute();
    $('t-btn-mute').textContent = m ? '소리 꺼짐' : '소리 켜짐';
  });

  // ===== 문제 관리 모달 =====
  function openQModal() {
    renderCustomQuestions();
    $('q-modal').classList.remove('hidden');
  }
  function closeQModal() {
    $('q-modal').classList.add('hidden');
  }
  $('t-btn-qmodal').addEventListener('click', openQModal);
  $('t-btn-open-qmodal').addEventListener('click', openQModal);
  $('q-btn-close').addEventListener('click', closeQModal);

  $('q-type').addEventListener('change', () => {
    const isOx = $('q-type').value === 'ox';
    $('q-ox-wrap').classList.toggle('hidden', !isOx);
    $('q-mc-wrap').classList.toggle('hidden', isOx);
  });

  $('q-btn-add').addEventListener('click', () => {
    const type = $('q-type').value;
    const payload = {
      type,
      category: $('q-cat').value.trim() || '직접 추가',
      text: $('q-text').value.trim(),
      explain: $('q-explain').value.trim(),
    };
    if (type === 'ox') {
      payload.answer = parseInt($('q-ox-ans').value, 10);
    } else {
      payload.choices = [
        $('q-c0').value.trim(),
        $('q-c1').value.trim(),
        $('q-c2').value.trim(),
        $('q-c3').value.trim(),
      ];
      payload.answer = parseInt($('q-mc-ans').value, 10);
    }
    socket.emit('teacher:addQuestion', payload, (res) => {
      if (!res || !res.ok) {
        toast((res && res.msg) || '문제를 추가하지 못했어요.');
        return;
      }
      customQuestions = res.customQuestions || [];
      $('q-text').value = '';
      $('q-explain').value = '';
      $('q-c0').value = '';
      $('q-c1').value = '';
      $('q-c2').value = '';
      $('q-c3').value = '';
      renderCustomQuestions();
      toast('새 문제를 추가했어요!');
    });
  });

  function renderCustomQuestions() {
    $('q-default-count').textContent = `기본 상식 퀴즈 ${defaultCount}문항 + 직접 추가 ${customQuestions.length}문항`;
    const listEl = $('q-custom-list');
    listEl.innerHTML = '';
    if (!customQuestions.length) {
      listEl.innerHTML = '<li class="q-empty">아직 직접 추가한 문제가 없어요. 위에서 수업 문제를 자유롭게 넣어 보세요!</li>';
      return;
    }
    customQuestions.forEach((q, idx) => {
      const li = document.createElement('li');
      li.className = 'q-item';
      const ansTxt = q.type === 'ox'
        ? (q.answer === 0 ? 'O(파랑)' : 'X(빨강)')
        : `${TILE_LABELS[TILE_ORDER[q.answer]]}: ${q.choices[q.answer]}`;
      li.innerHTML = `<div class="q-item-body"><strong>${idx + 1}. [${q.type === 'ox' ? 'OX' : '4지선다'}] ${escHtml(q.text)}</strong><span class="q-item-ans">정답: ${escHtml(ansTxt)}</span></div>`;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-danger btn-xs';
      del.textContent = '삭제';
      del.addEventListener('click', () => {
        socket.emit('teacher:removeQuestion', { id: q.id }, (res) => {
          if (res && res.ok) {
            customQuestions = res.customQuestions || [];
            renderCustomQuestions();
          }
        });
      });
      li.appendChild(del);
      listEl.appendChild(li);
    });
  }

  // ===== 상태 렌더링 =====
  function applyState(state) {
    currentState = state;
    if (!state) return;
    if (state.serverNow) clockOffsetMs = state.serverNow - Date.now();
    if (arena) arena.syncState(state);

    $('t-class-badge').textContent = `반: ${state.className}`;
    $('t-status-badge').textContent = state.status === 'lobby'
      ? `대기 중 · 입장 ${state.totalPlayers}명`
      : `${state.round}/${state.totalRounds}R · 생존 ${state.aliveCount}/${state.totalPlayers}명`;

    // 설정 UI 동기화
    $('t-opt-mode').value = state.settings.mode;
    $('t-opt-filter').value = state.settings.questionFilter;
    $('t-opt-rounds').value = String(state.settings.totalRounds);
    $('t-opt-time').value = String(state.settings.timeLimitSec);
    $('t-opt-push').checked = !!state.settings.pushEnabled;

    // 로비 패널 / 퀴즈 배너 / 시상식 전환
    const isLobby = state.status === 'lobby';
    const isPlaying = ['running', 'lock', 'reveal'].includes(state.status);
    const isFinished = state.status === 'finished';

    $('t-lobby-panel').classList.toggle('hidden', !isLobby);
    $('t-quiz-banner').classList.toggle('hidden', !isPlaying);
    $('t-result-overlay').classList.toggle('hidden', !isFinished);

    $('t-btn-pause').classList.toggle('hidden', state.status !== 'running');
    $('t-btn-pause').textContent = state.paused ? '계속하기' : '일시정지';
    $('t-btn-skip').classList.toggle('hidden', !(state.status === 'running' || state.status === 'reveal'));
    $('t-btn-skip').textContent = state.status === 'reveal' ? '다음 문제' : '바로 정답';
    $('t-btn-reset').classList.toggle('hidden', isLobby);

    // 로비 학생 목록
    renderStudentList(state.players || []);

    // 상단 퀴즈 배너
    if (isPlaying && state.question) {
      renderTeacherBanner(state);
    }

    // 최종 시상식
    if (isFinished) {
      renderTeacherResult(state);
      window.QuizSound.win();
    }

    if (arena) setTimeout(() => arena.resize(), 30);
  }

  function renderStudentList(players) {
    $('t-student-count').textContent = `${players.length}명 입장`;
    const ul = $('t-student-list');
    ul.innerHTML = '';
    if (!players.length) {
      ul.innerHTML = '<li class="student-empty">QR코드나 반 이름으로 학생들이 들어오면 여기에 보여요.</li>';
      return;
    }
    players.forEach(p => {
      const li = document.createElement('li');
      li.className = 'student-chip' + (p.online ? '' : ' offline');
      li.innerHTML = `<span>${escHtml(p.name)}</span>`;
      const kick = document.createElement('button');
      kick.type = 'button';
      kick.className = 'chip-kick';
      kick.title = '내보내기';
      kick.textContent = '×';
      kick.addEventListener('click', () => {
        socket.emit('teacher:kick', { playerId: p.id });
      });
      li.appendChild(kick);
      ul.appendChild(li);
    });
  }

  function renderTeacherBanner(state) {
    const q = state.question;
    $('t-q-cat').textContent = `Q${state.round} · ${q.category}`;
    $('t-q-slots').textContent = `정답 발판 ${state.correctTileCount}칸 · 1칸 1명`;
    $('t-q-text').textContent = q.text;

    const wrap = $('t-q-choices');
    wrap.innerHTML = '';
    if (q.type === 'ox') {
      [
        { color: 'blue', label: 'O (파랑)', idx: 0 },
        { color: 'red', label: 'X (빨강)', idx: 1 },
      ].forEach(it => {
        const sp = document.createElement('span');
        sp.className = `choice-pill tile-${it.color}` + (state.status === 'reveal' && q.answer === it.idx ? ' is-answer' : '');
        sp.textContent = it.label;
        wrap.appendChild(sp);
      });
    } else if (q.choices) {
      q.choices.forEach((ch, idx) => {
        const col = TILE_ORDER[idx];
        const sp = document.createElement('span');
        sp.className = `choice-pill tile-${col}` + (state.status === 'reveal' && q.answer === idx ? ' is-answer' : '');
        sp.textContent = `${TILE_LABELS[col]} · ${ch}`;
        wrap.appendChild(sp);
      });
    }

    const expEl = $('t-q-explain');
    if (state.status === 'reveal') {
      const ansText = q.type === 'ox'
        ? (q.answer === 0 ? 'O (파랑)' : 'X (빨강)')
        : `${TILE_LABELS[state.correctColor]} — ${q.choices[q.answer]}`;
      expEl.textContent = `정답: ${ansText}` + (q.explain ? ` · ${q.explain}` : '');
      expEl.classList.remove('hidden');
    } else {
      expEl.textContent = '';
      expEl.classList.add('hidden');
    }
  }

  function renderTeacherResult(state) {
    const wWrap = $('t-winners');
    wWrap.innerHTML = '';
    (state.winners || []).forEach(w => {
      const card = document.createElement('div');
      card.className = 'winner-card';
      card.innerHTML = `<div class="winner-badge">우승</div><div class="winner-name">${escHtml(w.name)}</div><div class="winner-stat">${w.survivedRounds}R 생존 · ${w.score}점</div>`;
      wWrap.appendChild(card);
    });
    if (!(state.winners || []).length) {
      wWrap.innerHTML = '<div class="winner-card"><div class="winner-name">모두 수고했어요!</div></div>';
    }

    const rList = $('t-rankings');
    rList.innerHTML = '';
    (state.rankings || []).forEach(r => {
      const li = document.createElement('li');
      li.className = 'rank-row';
      li.innerHTML = `<span class="rank-num">${r.rank}위</span><span class="rank-name">${escHtml(r.name)}</span><span class="rank-meta">${r.survivedRounds}R · ${r.score}점${r.alive ? ' · 생존' : ''}</span>`;
      rList.appendChild(li);
    });
  }

  // ===== 타이머 갱신 =====
  setInterval(() => {
    const timerEl = $('t-timer');
    if (!currentState) { timerEl.textContent = '대기'; return; }
    if (currentState.status === 'running') {
      const remMs = currentState.paused
        ? currentState.pauseRemainMs
        : Math.max(0, currentState.phaseEndsAt - (Date.now() + clockOffsetMs));
      const sec = Math.ceil(remMs / 1000);
      timerEl.textContent = currentState.paused ? `일시정지 ${sec}초` : `${sec}초`;
      timerEl.classList.toggle('urgent', !currentState.paused && sec <= 3 && sec > 0);
      if (!currentState.paused && sec !== lastTickSec && sec > 0 && sec <= 5) {
        lastTickSec = sec;
        window.QuizSound.tick(sec <= 3);
      }
    } else if (currentState.status === 'lock') {
      timerEl.textContent = '잠금!';
      timerEl.classList.add('urgent');
    } else if (currentState.status === 'reveal') {
      timerEl.textContent = '정답 공개!';
      timerEl.classList.remove('urgent');
    } else {
      timerEl.textContent = currentState.status === 'finished' ? '종료' : '대기';
      timerEl.classList.remove('urgent');
      lastTickSec = -1;
    }
  }, 100);

  // ===== 소켓 이벤트 =====
  socket.on('game:state', (state) => applyState(state));
  socket.on('game:pos', (list) => { if (arena) arena.syncPositions(list); });
  socket.on('game:push', (ev) => {
    if (arena && ev) arena.triggerPushEffect(ev.x, ev.z, !!ev.target);
    if (ev && ev.target) window.QuizSound.push(true);
  });
  socket.on('game:reveal', (ev) => {
    if (!ev) return;
    if (ev.droppedIds && ev.droppedIds.length) window.QuizSound.drop();
    else window.QuizSound.correct();
  });
  socket.on('class:closed', (d) => {
    window.QuizSound.stopBgm();
    toast((d && d.msg) || '반이 닫혔어요.');
    teacherToken = '';
    sessionStorage.removeItem('qs_teacher_token');
    showView('view-login');
  });
  socket.on('idle:sleep', (d) => {
    $('t-idle-msg').textContent = (d && d.msg) || '15분 동안 조작이 없어 연결을 쉬고 있어요.';
    $('t-idle-overlay').classList.remove('hidden');
  });

  $('t-btn-reconnect').addEventListener('click', () => {
    $('t-idle-overlay').classList.add('hidden');
    if (!socket.connected) socket.connect();
    else if (myClassName && teacherToken) openClass(true);
  });

  // 브라우저 자동재생 제한 대비: 교사 화면 첫 클릭 시 배경음 자연스럽게 시작
  document.addEventListener('pointerdown', () => window.QuizSound.unlock(), { passive: true });

  // 첫 로그인 화면 배경으로 3D 하늘 경기장 정면 뷰 즉시 표시
  arena = new window.QuizArena3D($('t-arena-container'), { mode: 'teacher' });

  // 처음 열 때·자동 재연결 때 모두 토큰으로 반에 다시 들어감 (재연결된 새 연결은 방에 안 들어가 있음)
  if (myClassName) $('t-input-class').value = myClassName;
  socket.on('connect', () => {
    if (myClassName && teacherToken) openClass(true);
  });
})();
