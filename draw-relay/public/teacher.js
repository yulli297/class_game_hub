// =============================================================
//  릴레이 그림 그리기 — 교사 화면 로직
// =============================================================
(function () {
  const socket = io('/draw-relay', { reconnection: true, reconnectionDelay: 1000 });
  const $ = id => document.getElementById(id);

  const GATE_KEY = 'draw_relay_teacher_gate';
  const SESSION_KEY = 'draw_relay_teacher_session'; // present.html과 토큰 공유

  const VIEWS = ['view-gate', 'view-auth', 'view-dashboard'];

  let gatePw = '';
  let currentClass = '';
  let currentToken = '';
  let lastState = null;
  let lastInfo = null;
  let clockOffset = 0;
  let toastTimer = null;
  let idleDisconnected = false;
  let adminPwCache = '';

  function showView(id) {
    for (const v of VIEWS) {
      const el = $(v);
      if (el) el.classList.toggle('active', v === id);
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

  function saveTeacherSession(name, token) {
    currentClass = name;
    currentToken = token;
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({ name, token }));
    } catch (_) {}
  }

  function loadTeacherSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  function clearTeacherSession() {
    currentClass = '';
    currentToken = '';
    try { localStorage.removeItem(SESSION_KEY); } catch (_) {}
  }

  function saveGate(pw) {
    gatePw = pw;
    try { sessionStorage.setItem(GATE_KEY, pw); } catch (_) {}
  }

  function loadGate() {
    try { return sessionStorage.getItem(GATE_KEY) || ''; } catch (_) { return ''; }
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

  // ===== 교사 반 접속 =====
  function joinTeacherClass(name, token) {
    socket.emit('teacherJoin', { name, token }, (res) => {
      if (!res || !res.ok) {
        clearTeacherSession();
        showToast((res && res.msg) || '다시 로그인해 주세요.');
        if (gatePw) showView('view-auth');
        else showView('view-gate');
        return;
      }
      saveTeacherSession(res.name, token);
      $('t-class-name').textContent = res.name;
      showView('view-dashboard');
    });
  }

  // ===== 교사 정보(설정·금칙어·학급 비번) 반영 =====
  function renderTeacherInfo(info) {
    lastInfo = info;
    if (!info) return;
    $('t-class-name').textContent = info.name;
    $('t-spw-display').textContent = info.spw;

    const st = info.settings || {};
    if ($('set-group-count')) $('set-group-count').value = st.groupCount ?? 4;
    if ($('set-group-size')) $('set-group-size').value = st.groupSize ?? 6;
    if ($('set-topic-sec')) $('set-topic-sec').value = st.topicSec ?? 30;
    if ($('set-peek-sec')) $('set-peek-sec').value = st.peekSec ?? 20;
    if ($('set-draw-sec')) $('set-draw-sec').value = st.drawSec ?? 90;

    renderBannedList(st.customBanned || []);
  }

  function renderBannedList(words) {
    const box = $('banned-list');
    if (!box) return;
    box.innerHTML = '';
    if (!words.length) {
      const p = document.createElement('span');
      p.className = 'empty-text';
      p.textContent = '등록된 추가 금칙어가 없어요.';
      box.appendChild(p);
      return;
    }
    for (const w of words) {
      const tag = document.createElement('span');
      tag.className = 'banned-tag';
      const txt = document.createElement('span');
      txt.textContent = w;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-remove-banned';
      btn.dataset.word = w;
      btn.textContent = '×';
      btn.title = '삭제';
      btn.addEventListener('click', () => {
        socket.emit('removeBannedWord', w, (res) => {
          if (res && res.ok) showToast(`"${w}" 금칙어를 삭제했어요.`);
        });
      });
      tag.appendChild(txt);
      tag.appendChild(btn);
      box.appendChild(tag);
    }
  }

  // ===== 게임 상태 렌더링 =====
  const STATUS_LABEL = {
    lobby: '대기실',
    topic: '주제 쓰기',
    peek: '앞 그림 보기',
    draw: '그림 그리기',
    finished: '게임 종료',
  };

  function renderState(st) {
    lastState = st;
    if (st.serverNow) clockOffset = st.serverNow - Date.now();

    const active = st.status === 'topic' || st.status === 'peek' || st.status === 'draw';
    $('t-status-badge').textContent = STATUS_LABEL[st.status] || st.status;
    $('t-round-badge').textContent = st.totalRounds
      ? `${st.round} / ${st.totalRounds} 라운드`
      : '준비 중';

    // 버튼 활성/비활성
    $('btn-start-game').classList.toggle('hidden', active);
    $('btn-next-phase').classList.toggle('hidden', !active);
    $('btn-end-game').classList.toggle('hidden', !active);
    $('btn-to-lobby').classList.toggle('hidden', st.status === 'lobby');
    $('btn-open-present').disabled = !(st.groups && st.groups.length > 0);

    // 설정 입력창은 게임 중에만 잠금
    const formSettings = $('form-settings');
    if (formSettings) {
      formSettings.querySelectorAll('input, button').forEach(el => { el.disabled = active; });
    }

    renderStudents(st.students || []);
    renderGroupsBoard(st.groups || [], st.status);
    updateTimer();
  }

  function renderStudents(list) {
    const online = list.filter(s => s.connected).length;
    $('t-student-count').textContent = `${online}명 접속 / 전체 ${list.length}명`;
    const box = $('t-student-list');
    if (!box) return;
    box.innerHTML = '';
    if (!list.length) {
      const p = document.createElement('p');
      p.className = 'empty-text';
      p.textContent = '아직 입장한 학생이 없어요. QR 코드나 반 이름으로 학생을 초대해 주세요.';
      box.appendChild(p);
      return;
    }
    for (const s of list) {
      const row = document.createElement('div');
      row.className = 'student-row' + (s.connected ? '' : ' offline');
      const nameSpan = document.createElement('span');
      nameSpan.textContent = s.name + (s.connected ? '' : ' (끊김)');
      const kickBtn = document.createElement('button');
      kickBtn.type = 'button';
      kickBtn.className = 'btn btn-ghost btn-xs btn-kick';
      kickBtn.dataset.sid = s.sid;
      kickBtn.textContent = '내보내기';
      kickBtn.addEventListener('click', () => {
        if (confirm(`${s.name} 학생을 반에서 내보낼까요?`)) {
          socket.emit('kick', s.sid);
        }
      });
      row.appendChild(nameSpan);
      row.appendChild(kickBtn);
      box.appendChild(row);
    }
  }

  function renderGroupsBoard(groups, status) {
    const board = $('t-groups-board');
    if (!board) return;
    board.innerHTML = '';
    if (!groups.length) {
      const p = document.createElement('p');
      p.className = 'empty-text';
      p.textContent = '게임을 시작하면 랜덤 배정된 모둠과 실시간 주제가 여기에 표시돼요.';
      board.appendChild(p);
      return;
    }

    for (const gr of groups) {
      const card = document.createElement('div');
      card.className = 'group-card' + (gr.paused ? ' is-paused' : '');

      const head = document.createElement('div');
      head.className = 'group-head';
      const title = document.createElement('strong');
      title.textContent = `${gr.name} (${gr.members.length}명)` + (gr.paused ? ' · 정지됨' : '');

      const pauseBtn = document.createElement('button');
      pauseBtn.type = 'button';
      pauseBtn.className = 'btn btn-sm btn-toggle-pause ' + (gr.paused ? 'btn-primary' : 'btn-warn');
      pauseBtn.dataset.gid = gr.gid;
      pauseBtn.textContent = gr.paused ? '모둠 재개' : '모둠 정지';
      pauseBtn.addEventListener('click', () => {
        socket.emit('toggleGroupPause', { gid: gr.gid }, (res) => {
          if (res && res.ok) showToast(`${gr.name}을(를) ${res.paused ? '정지' : '재개'}했어요.`);
        });
      });

      head.appendChild(title);
      head.appendChild(pauseBtn);
      card.appendChild(head);

      const membersRow = document.createElement('div');
      membersRow.className = 'group-members';
      for (const m of gr.members) {
        const pill = document.createElement('span');
        pill.className = 'member-chip' + (m.connected ? '' : ' offline');
        pill.textContent = m.name;
        membersRow.appendChild(pill);
      }
      card.appendChild(membersRow);

      const list = document.createElement('div');
      list.className = 'chain-list';
      for (const ch of gr.chains) {
        const row = document.createElement('div');
        row.className = 'chain-row' + (ch.banned ? ' is-banned' : '');

        const info = document.createElement('div');
        info.className = 'chain-info';

        const topicLine = document.createElement('div');
        topicLine.className = 'chain-topic';
        const topicText = ch.topic
          ? (ch.autoAssigned ? `${ch.topic} (자동)` : ch.topic)
          : '(주제 입력 중...)';
        topicLine.textContent = `${ch.authorName}: ${topicText}`;

        const metaLine = document.createElement('div');
        metaLine.className = 'chain-meta';
        if (status === 'topic') {
          metaLine.textContent = ch.topicSubmitted ? '주제 제출 완료' : '입력 중';
        } else if (status === 'peek' || status === 'draw') {
          metaLine.textContent = `현재 담당: ${ch.currentDrawerName} · ${ch.currentSubmitted ? '제출 완료' : '진행 중'} (누적 ${ch.stepsCount}장)`;
        } else {
          metaLine.textContent = `완성 그림 ${ch.stepsCount}장` + (ch.banned ? ' · 발표 제외됨' : '');
        }

        info.appendChild(topicLine);
        info.appendChild(metaLine);

        const banBtn = document.createElement('button');
        banBtn.type = 'button';
        banBtn.className = 'btn btn-xs btn-ban-chain ' + (ch.banned ? 'btn-soft' : 'btn-danger');
        banBtn.dataset.gid = gr.gid;
        banBtn.dataset.cid = ch.cid;
        banBtn.dataset.banned = ch.banned ? '1' : '0';
        banBtn.textContent = ch.banned ? '금지 해제' : '주제 금지';
        banBtn.addEventListener('click', () => {
          socket.emit('banChain', { gid: gr.gid, cid: ch.cid, banned: !ch.banned }, (res) => {
            if (res && res.ok) {
              showToast(res.banned ? '주제를 즉시 숨기고 발표에서 제외했어요.' : '주제 금지를 해제했어요.');
            }
          });
        });

        row.appendChild(info);
        row.appendChild(banBtn);
        list.appendChild(row);
      }
      card.appendChild(list);
      board.appendChild(card);
    }
  }

  function updateTimer() {
    const el = $('t-timer-badge');
    if (!el) return;
    if (!lastState || !lastState.phaseEndTime) {
      el.textContent = '-';
      el.classList.remove('urgent');
      return;
    }
    const sec = Math.max(0, Math.ceil((lastState.phaseEndTime - (Date.now() + clockOffset)) / 1000));
    el.textContent = lastState.collecting ? '수집 중...' : `${sec}초`;
    el.classList.toggle('urgent', sec <= 10);
  }
  setInterval(updateTimer, 250);

  // ===== 소켓 이벤트 =====
  socket.on('connect', () => {
    if (idleDisconnected) return;
    const saved = loadTeacherSession();
    const savedGate = loadGate();
    if (savedGate) gatePw = savedGate;
    if (saved && saved.name && saved.token) {
      joinTeacherClass(saved.name, saved.token);
    } else if (savedGate) {
      socket.emit('teacherGate', { gate: savedGate }, (res) => {
        if (res && res.ok) showView('view-auth');
        else showView('view-gate');
      });
    } else {
      showView('view-gate');
    }
  });

  socket.on('serverInfo', (info) => {
    if (!info) return;
    if (!info.gateReady && $('gate-msg')) {
      $('gate-msg').textContent = '서버에 TEACHER_PASSWORD 환경변수가 설정되지 않았어요.';
    }
    if ($('btn-open-admin')) {
      $('btn-open-admin').classList.toggle('hidden', !info.adminEnabled);
    }
  });

  socket.on('teacherInfo', (info) => renderTeacherInfo(info));
  socket.on('state', (st) => renderState(st));
  socket.on('toast', (msg) => showToast(msg));

  socket.on('classClosed', (msg) => {
    clearTeacherSession();
    showToast(msg || '반이 닫혔어요.');
    showView(gatePw ? 'view-auth' : 'view-gate');
  });

  socket.on('idleOff', () => {
    idleDisconnected = true;
    $('idle-msg').textContent = '15분 동안 움직임이 없어 연결을 잠시 끊었어요.';
    $('idle-overlay').classList.remove('hidden');
  });

  // ===== DOM 이벤트 =====
  $('form-gate')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const pw = ($('gate-input').value || '').trim();
    $('gate-msg').textContent = '';
    socket.emit('teacherGate', { gate: pw }, (res) => {
      if (!res || !res.ok) {
        $('gate-msg').textContent = (res && res.msg) || '접속 비밀번호가 맞지 않아요.';
        return;
      }
      saveGate(pw);
      showView('view-auth');
    });
  });

  $('tab-create')?.addEventListener('click', () => {
    $('tab-create').classList.add('active');
    $('tab-login').classList.remove('active');
    $('form-create').classList.remove('hidden');
    $('form-login').classList.add('hidden');
  });

  $('tab-login')?.addEventListener('click', () => {
    $('tab-login').classList.add('active');
    $('tab-create').classList.remove('active');
    $('form-login').classList.remove('hidden');
    $('form-create').classList.add('hidden');
  });

  $('form-create')?.addEventListener('submit', (e) => {
    e.preventDefault();
    $('create-msg').textContent = '';
    socket.emit('createClass', {
      gate: gatePw,
      name: $('create-name').value,
      spw: $('create-spw').value,
      pw: $('create-pw').value,
    }, (res) => {
      if (!res || !res.ok) {
        $('create-msg').textContent = (res && res.msg) || '반을 만들 수 없어요.';
        if (res && res.gate) showView('view-gate');
        return;
      }
      joinTeacherClass(res.name, res.token);
    });
  });

  $('form-login')?.addEventListener('submit', (e) => {
    e.preventDefault();
    $('login-msg').textContent = '';
    socket.emit('teacherLogin', {
      gate: gatePw,
      name: $('login-name').value,
      pw: $('login-pw').value,
    }, (res) => {
      if (!res || !res.ok) {
        $('login-msg').textContent = (res && res.msg) || '들어갈 수 없어요.';
        if (res && res.gate) showView('view-gate');
        return;
      }
      joinTeacherClass(res.name, res.token);
    });
  });

  $('btn-gate-reset')?.addEventListener('click', () => {
    saveGate('');
    $('gate-input').value = '';
    showView('view-gate');
  });

  $('form-settings')?.addEventListener('submit', (e) => {
    e.preventDefault();
    $('settings-msg').textContent = '';
    socket.emit('saveSettings', {
      groupCount: $('set-group-count').value,
      groupSize: $('set-group-size').value,
      topicSec: $('set-topic-sec').value,
      peekSec: $('set-peek-sec').value,
      drawSec: $('set-draw-sec').value,
    }, (res) => {
      if (!res || !res.ok) {
        $('settings-msg').textContent = (res && res.msg) || '설정을 저장할 수 없어요.';
        return;
      }
      showToast('게임 설정을 저장했어요.');
    });
  });

  $('form-spw')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const spw = ($('new-spw-input').value || '').trim();
    socket.emit('setStudentPw', spw, (res) => {
      if (!res || !res.ok) { showToast((res && res.msg) || '바꿀 수 없어요.'); return; }
      $('new-spw-input').value = '';
      showToast('학급 비밀번호를 바꿨어요.');
    });
  });

  $('form-banned')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const w = ($('banned-input').value || '').trim();
    if (!w) return;
    socket.emit('addBannedWord', w, (res) => {
      if (!res || !res.ok) { showToast((res && res.msg) || '등록할 수 없어요.'); return; }
      $('banned-input').value = '';
      showToast(`"${w}" 금칙어를 추가했어요.`);
    });
  });

  $('btn-start-game')?.addEventListener('click', () => {
    socket.emit('startGame', (res) => {
      if (!res || !res.ok) showToast((res && res.msg) || '게임을 시작할 수 없어요.');
    });
  });

  $('btn-next-phase')?.addEventListener('click', () => {
    const btn = $('btn-next-phase');
    if (btn.disabled || !lastState) return;
    btn.disabled = true; // 연속 클릭으로 두 단계가 넘어가는 것 방지
    setTimeout(() => { btn.disabled = false; }, 1000);
    socket.emit('nextPhase', { roundSeq: lastState.roundSeq }, () => {});
  });

  $('btn-end-game')?.addEventListener('click', () => {
    if (confirm('진행 중인 게임을 지금 끝낼까요? 지금까지 그린 그림은 발표 화면에서 볼 수 있어요.')) {
      socket.emit('endGame', () => {});
    }
  });

  $('btn-to-lobby')?.addEventListener('click', () => {
    if (confirm('대기실로 돌아가면 이번 게임의 그림이 모두 지워져요. 새 게임을 준비할까요?')) {
      socket.emit('toLobby', () => {});
    }
  });

  $('btn-open-present')?.addEventListener('click', () => {
    window.open('/draw-relay/present', 'draw_relay_present');
  });

  $('btn-open-qr')?.addEventListener('click', () => {
    if (!currentClass) return;
    const base = `${location.origin}/draw-relay/?c=${encodeURIComponent(currentClass)}`;
    $('qr-img').src = `/draw-relay/qr?c=${encodeURIComponent(currentClass)}`;
    $('qr-url').textContent = base;
    $('qr-spw').textContent = lastInfo ? lastInfo.spw : '';
    $('modal-qr').classList.remove('hidden');
  });

  $('btn-close-qr')?.addEventListener('click', () => {
    $('modal-qr').classList.add('hidden');
  });

  $('btn-logout')?.addEventListener('click', () => {
    socket.emit('teacherLogout', { token: currentToken });
    clearTeacherSession();
    showView(gatePw ? 'view-auth' : 'view-gate');
  });

  $('btn-close-class')?.addEventListener('click', () => {
    if (confirm('반을 닫으면 모든 학생 연결과 그림이 사라져요. 정말 닫을까요?')) {
      socket.emit('closeClass', () => {});
    }
  });

  // 관리자 모달
  function loadAdminList() {
    socket.emit('adminList', { pw: adminPwCache }, (res) => {
      if (!res || !res.ok) {
        $('admin-msg').textContent = (res && res.msg) || '목록을 불러올 수 없어요.';
        return;
      }
      $('admin-msg').textContent = `열린 반 ${res.list.length} / 최대 ${res.max}개`;
      const box = $('admin-list');
      box.innerHTML = '';
      for (const c of res.list) {
        const row = document.createElement('div');
        row.className = 'admin-row';
        const txt = document.createElement('span');
        txt.textContent = `${c.name} (${c.status}) · 학생 ${c.students}명 · 미사용 ${c.idleMin}분`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-danger btn-xs';
        btn.textContent = '닫기';
        btn.addEventListener('click', () => {
          if (confirm(`${c.name} 반을 닫을까요?`)) {
            socket.emit('adminClose', { pw: adminPwCache, name: c.name }, () => loadAdminList());
          }
        });
        row.appendChild(txt);
        row.appendChild(btn);
        box.appendChild(row);
      }
    });
  }

  $('btn-open-admin')?.addEventListener('click', () => {
    $('admin-msg').textContent = '';
    $('admin-list').innerHTML = '';
    $('modal-admin').classList.remove('hidden');
  });

  $('btn-close-admin')?.addEventListener('click', () => {
    $('modal-admin').classList.add('hidden');
  });

  $('form-admin')?.addEventListener('submit', (e) => {
    e.preventDefault();
    adminPwCache = $('admin-pw').value || '';
    loadAdminList();
  });

  $('btn-reconnect')?.addEventListener('click', () => location.reload());
})();
