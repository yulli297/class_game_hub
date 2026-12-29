// =============================================================
//  살아남아라 상식퀴즈! — 학생 클라이언트 (student.js)
//  · 입장/로봇 꾸미기, 가상 조이스틱 + 키보드, 3초 밀어내기,
//    3D 추적/전체 시점 전환, 관전 응원, 15분 무입력 연결 휴식
// =============================================================
(function () {
  const socket = io('/quiz-survival', { autoConnect: true });

  const COLORS = [
    { key: 'cobalt', name: '코발트', hex: '#3366CC' },
    { key: 'mustard', name: '머스터드', hex: '#F0B429' },
    { key: 'coral', name: '코랄', hex: '#E55B4B' },
    { key: 'mint', name: '민트', hex: '#36B37E' },
    { key: 'lavender', name: '라벤더', hex: '#8465D6' },
    { key: 'orange', name: '오렌지', hex: '#F27D35' },
    { key: 'sky', name: '스카이', hex: '#3FA7D6' },
    { key: 'peach', name: '피치', hex: '#EC7D9C' },
  ];

  const HATS = [
    { key: 'antenna', label: '안테나' },
    { key: 'crown', label: '왕관' },
    { key: 'flag', label: '깃발' },
    { key: 'sprout', label: '새싹' },
    { key: 'bolt', label: '번개' },
    { key: 'star', label: '별' },
  ];

  const TILE_LABELS = { red: '빨강', yellow: '노랑', green: '초록', blue: '파랑' };
  const TILE_ORDER = ['red', 'yellow', 'green', 'blue'];

  let myId = null;
  let myToken = sessionStorage.getItem('qs_student_token') || '';
  let myClassName = '';
  let myName = '';
  let selectedColor = 'cobalt';
  let selectedHat = 'antenna';
  let currentState = null;
  let arena = null;
  let overviewMode = false;
  let pushCooldownEnd = 0;
  let pushCooldownDur = 3000;
  let lastTickSec = -1;
  let clockOffsetMs = 0;

  // 입력 상태 (조이스틱 + 키보드)
  const joyVec = { x: 0, z: 0 };
  const keys = { up: false, down: false, left: false, right: false };
  let lastSentX = 0;
  let lastSentZ = 0;
  let joyPointerId = null;

  const $ = (id) => document.getElementById(id);

  function showView(id) {
    document.querySelectorAll('.view').forEach(el => el.classList.remove('active'));
    const el = $(id);
    if (el) el.classList.add('active');
    if (id === 'view-play' && arena) {
      setTimeout(() => arena.resize(), 40);
    }
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function escHtml(s) {
    return String(s || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  // ===== 입장 화면 커스터마이징 =====
  function initCustomizer() {
    const colorWrap = $('color-picker');
    colorWrap.innerHTML = '';
    COLORS.forEach(c => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn' + (c.key === selectedColor ? ' selected' : '');
      btn.dataset.color = c.key;
      btn.title = c.name;
      btn.style.backgroundColor = c.hex;
      btn.addEventListener('click', () => {
        selectedColor = c.key;
        colorWrap.querySelectorAll('.swatch-btn').forEach(b => b.classList.toggle('selected', b.dataset.color === c.key));
        window.renderRobotPreview($('robot-preview'), selectedColor, selectedHat);
      });
      colorWrap.appendChild(btn);
    });

    const hatWrap = $('hat-picker');
    hatWrap.innerHTML = '';
    HATS.forEach(h => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hat-btn' + (h.key === selectedHat ? ' selected' : '');
      btn.dataset.hat = h.key;
      btn.textContent = h.label;
      btn.addEventListener('click', () => {
        selectedHat = h.key;
        hatWrap.querySelectorAll('.hat-btn').forEach(b => b.classList.toggle('selected', b.dataset.hat === h.key));
        window.renderRobotPreview($('robot-preview'), selectedColor, selectedHat);
      });
      hatWrap.appendChild(btn);
    });

    window.renderRobotPreview($('robot-preview'), selectedColor, selectedHat);

    // URL ?c=반이름 자동 입력
    const params = new URLSearchParams(location.search);
    const cParam = params.get('c');
    if (cParam) $('input-class').value = cParam;
  }

  // ===== 입장 =====
  function doJoin() {
    window.QuizSound.unlock();
    const className = $('input-class').value.trim();
    const name = $('input-name').value.trim();
    const errEl = $('join-error');
    errEl.textContent = '';

    if (!className) { errEl.textContent = '반 이름을 입력해 주세요.'; return; }
    if (!name) { errEl.textContent = '내 이름을 입력해 주세요.'; return; }

    $('btn-join').disabled = true;
    socket.emit('student:join', {
      className,
      name,
      color: selectedColor,
      hat: selectedHat,
      token: myToken,
    }, (res) => {
      $('btn-join').disabled = false;
      if (!res || !res.ok) {
        errEl.textContent = (res && res.msg) || '입장에 실패했어요.';
        return;
      }
      myId = res.playerId;
      myToken = res.token;
      myClassName = className;
      myName = name;
      sessionStorage.setItem('qs_student_token', myToken);

      if (!arena) {
        arena = new window.QuizArena3D($('arena-container'), { mode: 'student' });
      }
      arena.mode = 'student';
      arena.setMyId(myId);
      showView('view-play');
      applyState(res.state);
    });
  }

  $('btn-join').addEventListener('click', doJoin);
  $('input-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
  $('input-class').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('input-name').focus(); });

  // ===== 조이스틱 & 키보드 이동 =====
  function computeMoveVec() {
    let x = joyVec.x;
    let z = joyVec.z;
    if (keys.left) x -= 1;
    if (keys.right) x += 1;
    if (keys.up) z -= 1;
    if (keys.down) z += 1;
    const m = Math.hypot(x, z);
    if (m > 1) { x /= m; z /= m; }
    return { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 };
  }

  function flushMove(force) {
    if (!myId || !socket.connected) return;
    const { x, z } = computeMoveVec();
    if (force || Math.abs(x - lastSentX) > 0.04 || Math.abs(z - lastSentZ) > 0.04) {
      lastSentX = x;
      lastSentZ = z;
      socket.emit('student:move', { x, z });
    }
  }
  setInterval(() => flushMove(false), 60);

  function initJoystick() {
    const zone = $('joystick-zone');
    const knob = $('joystick-knob');
    if (!zone || !knob) return;

    const updateStick = (clientX, clientY) => {
      const rect = zone.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.36;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      joyVec.x = dx / maxR;
      joyVec.z = dy / maxR;
    };

    const resetStick = () => {
      joyPointerId = null;
      joyVec.x = 0;
      joyVec.z = 0;
      knob.style.transform = 'translate(0px, 0px)';
      flushMove(true);
    };

    zone.addEventListener('pointerdown', (e) => {
      window.QuizSound.unlock();
      if (joyPointerId !== null) return;
      joyPointerId = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      updateStick(e.clientX, e.clientY);
      flushMove(true);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyPointerId) return;
      updateStick(e.clientX, e.clientY);
    });
    zone.addEventListener('pointerup', (e) => { if (e.pointerId === joyPointerId) resetStick(); });
    zone.addEventListener('pointercancel', (e) => { if (e.pointerId === joyPointerId) resetStick(); });
  }

  window.addEventListener('keydown', (e) => {
    if (!myId || document.activeElement.tagName === 'INPUT') return;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { keys.up = true; e.preventDefault(); }
    if (e.code === 'ArrowDown' || e.code === 'KeyS') { keys.down = true; e.preventDefault(); }
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') { keys.left = true; e.preventDefault(); }
    if (e.code === 'ArrowRight' || e.code === 'KeyD') { keys.right = true; e.preventDefault(); }
    if (e.code === 'Space') { e.preventDefault(); doPush(); }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.up = false;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = false;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
  });

  // ===== 3초 밀어내기 =====
  function doPush() {
    window.QuizSound.unlock();
    if (!myId || !currentState) return;
    if (!currentState.settings.pushEnabled) { toast('선생님이 밀어내기를 꺼 두었어요.'); return; }
    if (Date.now() < pushCooldownEnd) return;

    socket.emit('student:push', {}, (res) => {
      if (!res) return;
      if (res.cooldownMs) {
        pushCooldownDur = res.cooldownMs;
        pushCooldownEnd = Date.now() + res.cooldownMs;
      }
      if (res.ok) {
        window.QuizSound.push(!!res.hit);
        if (res.hit) toast('밀어내기 성공!');
      } else if (res.msg) {
        toast(res.msg);
      }
    });
  }

  $('btn-push').addEventListener('click', doPush);

  // 시점 전환 & 음소거
  $('btn-view-toggle').addEventListener('click', () => {
    overviewMode = !overviewMode;
    if (arena) arena.setOverview(overviewMode);
    $('btn-view-toggle').textContent = overviewMode ? '내 로봇 보기' : '전체 보기';
  });

  $('btn-mute').addEventListener('click', () => {
    const m = window.QuizSound.toggleMute();
    $('btn-mute').textContent = m ? '소리 꺼짐' : '소리 켜짐';
  });

  // ===== 상태 렌더링 =====
  function applyState(state) {
    currentState = state;
    if (!state) return;
    if (state.serverNow) clockOffsetMs = state.serverNow - Date.now();
    if (arena) arena.syncState(state);

    const me = (state.players || []).find(p => p.id === myId);
    $('hud-class').textContent = state.className;
    $('hud-round').textContent = state.status === 'lobby'
      ? `대기 중 · ${state.totalPlayers}명`
      : `${state.round}/${state.totalRounds}R · 생존 ${state.aliveCount}명`;

    if (me) {
      if (state.settings.mode === 'lives') {
        const hearts = '♥'.repeat(me.lives) + '♡'.repeat(Math.max(0, 3 - me.lives));
        $('hud-me').textContent = `${me.name} · ${hearts} · ${me.score}점`;
      } else {
        $('hud-me').textContent = `${me.name} · ${me.alive ? '생존 중' : '관전 중'}`;
      }
    }

    // 결과 화면 전환 (3D 무대 시상대를 그대로 보면서 하단 결과 카드 표시!)
    if (state.status === 'finished') {
      renderResult(state, me);
      showView('view-play');
      $('controls-wrap').classList.add('hidden');
      $('spectate-bar').classList.add('hidden');
      $('view-result').classList.remove('hidden');
      window.QuizSound.win();
      return;
    }

    $('view-result').classList.add('hidden');
    showView('view-play');

    // 관전 / 조작 전환
    const isAlive = !!(me && me.alive);
    const controlsWrap = $('controls-wrap');
    const spectateBar = $('spectate-bar');
    if (isAlive) {
      controlsWrap.classList.remove('hidden');
      spectateBar.classList.add('hidden');
      if (arena) arena.setOverview(overviewMode);
    } else {
      controlsWrap.classList.add('hidden');
      spectateBar.classList.remove('hidden');
      if (arena) arena.setOverview(true);
    }

    // 밀어내기 OFF 표시
    const pushBtn = $('btn-push');
    pushBtn.classList.toggle('disabled-mode', !state.settings.pushEnabled);

    // 상단 퀴즈 카드 갱신
    renderQuizCard(state);
  }

  function renderQuizCard(state) {
    const catEl = $('quiz-cat');
    const textEl = $('quiz-text');
    const choicesEl = $('quiz-choices');
    const revealEl = $('quiz-reveal');

    if (state.status === 'lobby') {
      catEl.textContent = '연습 시간';
      textEl.textContent = '선생님이 시작할 때까지 자유롭게 뛰어다니며 연습해요!';
      choicesEl.innerHTML = '';
      revealEl.textContent = state.settings.pushEnabled ? '규칙: 1칸에 1명! 밀어내기는 3초마다!' : '규칙: 1칸에 1명! (밀어내기 꺼짐)';
      revealEl.className = 'quiz-reveal info';
      return;
    }

    const q = state.question;
    if (!q) return;
    catEl.textContent = `Q${state.round} · ${q.category}`;
    textEl.textContent = q.text;

    choicesEl.innerHTML = '';
    if (q.type === 'ox') {
      const items = [
        { color: 'blue', label: 'O (파랑)', idx: 0 },
        { color: 'red', label: 'X (빨강)', idx: 1 },
      ];
      items.forEach(it => {
        const span = document.createElement('span');
        span.className = `choice-pill tile-${it.color}` + (state.status === 'reveal' && q.answer === it.idx ? ' is-answer' : '');
        span.textContent = it.label;
        choicesEl.appendChild(span);
      });
    } else if (q.choices) {
      q.choices.forEach((ch, idx) => {
        const col = TILE_ORDER[idx];
        const span = document.createElement('span');
        span.className = `choice-pill tile-${col}` + (state.status === 'reveal' && q.answer === idx ? ' is-answer' : '');
        span.textContent = `${TILE_LABELS[col]} · ${ch}`;
        choicesEl.appendChild(span);
      });
    }

    if (state.status === 'reveal') {
      const colName = TILE_LABELS[state.correctColor] || '';
      const ansLabel = q.type === 'ox'
        ? (q.answer === 0 ? 'O (파랑)' : 'X (빨강)')
        : `${colName} — ${q.choices[q.answer]}`;
      revealEl.textContent = `정답: ${ansLabel}` + (q.explain ? ` · ${q.explain}` : '');
      revealEl.className = 'quiz-reveal answer';
    } else if (state.status === 'lock') {
      revealEl.textContent = '시간 종료! 발판이 곧 열립니다...';
      revealEl.className = 'quiz-reveal warn';
    } else {
      revealEl.textContent = state.paused
        ? '선생님이 잠시 멈추었어요.'
        : `정답 색깔 발판 ${state.correctTileCount}칸 · 1칸에 1명만!`;
      revealEl.className = 'quiz-reveal info';
    }
  }

  function renderResult(state, me) {
    const winners = state.winners || [];
    const winNames = winners.map(w => w.name).join(', ') || '모두 수고했어요!';
    $('result-title').textContent = `우승: ${winNames}`;

    const myRank = (state.rankings || []).find(r => r.id === myId);
    if (myRank) {
      $('result-my-summary').textContent = state.settings.mode === 'lives'
        ? `내 순위: ${myRank.rank}위 · ${myRank.score}점 (${myRank.survivedRounds}라운드 생존)`
        : `내 순위: ${myRank.rank}위 · ${myRank.survivedRounds}라운드 생존`;
    } else {
      $('result-my-summary').textContent = '끝까지 함께해 주셔서 고마워요!';
    }

    const listEl = $('result-rankings');
    listEl.innerHTML = '';
    (state.rankings || []).slice(0, 12).forEach(r => {
      const li = document.createElement('li');
      li.className = 'rank-row' + (r.id === myId ? ' is-me' : '');
      li.innerHTML = `<span class="rank-num">${r.rank}위</span><span class="rank-name">${escHtml(r.name)}</span><span class="rank-meta">${r.survivedRounds}R · ${r.score}점</span>`;
      listEl.appendChild(li);
    });
  }

  // ===== 타이머 & 밀어내기 쿨타임 UI 갱신 (100ms) =====
  setInterval(() => {
    const now = Date.now();
    // 1) 문제 타이머
    const timerEl = $('hud-timer');
    if (currentState && currentState.status === 'running') {
      const remMs = currentState.paused
        ? currentState.pauseRemainMs
        : Math.max(0, currentState.phaseEndsAt - (now + clockOffsetMs));
      const sec = Math.ceil(remMs / 1000);
      timerEl.textContent = currentState.paused ? `일시정지 ${sec}초` : `${sec}초`;
      timerEl.classList.toggle('urgent', !currentState.paused && sec <= 3 && sec > 0);
      if (!currentState.paused && sec !== lastTickSec && sec > 0 && sec <= 5) {
        lastTickSec = sec;
        window.QuizSound.tick(sec <= 3);
      }
    } else if (currentState && currentState.status === 'lock') {
      timerEl.textContent = '잠금!';
      timerEl.classList.add('urgent');
    } else if (currentState && currentState.status === 'reveal') {
      timerEl.textContent = '정답!';
      timerEl.classList.remove('urgent');
    } else {
      timerEl.textContent = '대기';
      timerEl.classList.remove('urgent');
      lastTickSec = -1;
    }

    // 2) 밀어내기 3초 쿨타임 게이지
    const pushBtn = $('btn-push');
    const cdText = $('push-cd-text');
    const cdRing = $('push-cd-ring');
    if (!currentState || !currentState.settings.pushEnabled) {
      cdText.textContent = '꺼짐';
      pushBtn.disabled = true;
      if (cdRing) cdRing.style.setProperty('--cd-pct', '0%');
    } else if (now < pushCooldownEnd) {
      const rem = (pushCooldownEnd - now) / 1000;
      const pct = Math.max(0, Math.min(100, ((pushCooldownDur - (pushCooldownEnd - now)) / pushCooldownDur) * 100));
      cdText.textContent = rem.toFixed(1) + '초';
      pushBtn.classList.add('cooling');
      pushBtn.disabled = true;
      if (cdRing) cdRing.style.setProperty('--cd-pct', pct + '%');
    } else {
      cdText.textContent = '준비완료!';
      pushBtn.classList.remove('cooling');
      pushBtn.disabled = false;
      if (cdRing) cdRing.style.setProperty('--cd-pct', '100%');
    }
  }, 100);

  // ===== 소켓 이벤트 =====
  socket.on('game:state', (state) => applyState(state));
  socket.on('game:pos', (list) => { if (arena) arena.syncPositions(list); });
  socket.on('game:push', (ev) => {
    if (arena && ev) arena.triggerPushEffect(ev.x, ev.z, !!ev.target);
    if (ev && ev.target === myId) {
      window.QuizSound.push(true);
      toast(`${ev.byName} 친구에게 밀렸어요!`);
    }
  });
  socket.on('game:reveal', (ev) => {
    if (!ev) return;
    if (ev.droppedIds && ev.droppedIds.includes(myId)) {
      window.QuizSound.drop();
      toast('앗! 오답 발판에서 떨어졌어요!');
    } else if (ev.survivedIds && ev.survivedIds.includes(myId)) {
      window.QuizSound.correct();
      toast('정답 발판 생존 성공!');
    }
  });
  socket.on('student:kicked', (d) => {
    toast((d && d.msg) || '퇴장되었어요.');
    myId = null;
    showView('view-join');
  });
  socket.on('class:closed', (d) => {
    toast((d && d.msg) || '반이 닫혔어요.');
    myId = null;
    showView('view-join');
  });
  socket.on('idle:sleep', (d) => {
    $('idle-msg').textContent = (d && d.msg) || '15분 동안 움직임이 없어 연결을 쉬고 있어요.';
    $('idle-overlay').classList.remove('hidden');
  });

  $('btn-reconnect').addEventListener('click', () => {
    $('idle-overlay').classList.add('hidden');
    if (!socket.connected) socket.connect();
    else if (myId) doJoin();
  });
  // 와이파이가 잠깐 끊겼다 자동 재연결되면 새 연결이라 서버가 나를 모름 → 같은 토큰으로 다시 입장
  socket.on('connect', () => { if (myId) doJoin(); });

  // 첫 입장 화면 배경으로 3D 하늘 경기장 정면 뷰 즉시 표시
  arena = new window.QuizArena3D($('arena-container'), { mode: 'teacher' });
  initCustomizer();
  initJoystick();
})();
