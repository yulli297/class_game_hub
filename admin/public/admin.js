(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = 'gongnori_admin_pw';
  const POLL_MS = 5000;
  const IDLE_MS = 15 * 60 * 1000;

  const socket = io('/admin', { autoConnect: true });

  let authed = false;
  let snapshot = null;
  let selectedGame = 'all';
  let liveOnly = false;
  let pendingClose = null;
  let pollTimer = null;
  let idleTimer = null;
  let idlePaused = false;
  let toastTimer = null;
  let loginInFlight = false;

  const STATUS_LABEL = {
    live: '진행 중',
    waiting: '대기 중',
    idle: '미사용',
  };

  function showView(id) {
    for (const v of ['view-login', 'view-dashboard']) {
      const el = $(v);
      if (el) el.classList.toggle('active', v === id);
    }
  }

  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function setConnBadge(text, stateClass) {
    const el = $('conn-badge');
    if (!el) return;
    el.textContent = text;
    el.className = `pill pill-conn ${stateClass || ''}`.trim();
  }

  function formatUptime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d > 0) return `${d}일 ${h}시간 ${m}분`;
    if (h > 0) return `${h}시간 ${m}분`;
    return `${m}분`;
  }

  function formatTime(ts) {
    const d = new Date(ts || Date.now());
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function formatMin(min, suffix) {
    if (min == null) return '-';
    if (min <= 0) return suffix ? '방금' : '1분 미만';
    if (min < 60) return `${min}분${suffix || ''}`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    return `${h}시간 ${m}분${suffix || ''}`;
  }

  // ---------- 15분 무입력 휴식 ----------
  function resetIdleTimer() {
    if (idlePaused) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      enterIdle('15분 동안 조작이 없어 서버 연결을 잠시 쉬어요. 화면을 누르면 다시 연결돼요.');
    }, IDLE_MS);
  }

  function enterIdle(msg) {
    idlePaused = true;
    stopPolling();
    clearTimeout(idleTimer);
    setConnBadge('절전 중', 'is-idle');
    if (socket.connected) socket.disconnect();
    if ($('idle-msg')) $('idle-msg').textContent = msg;
    if ($('idle-overlay')) $('idle-overlay').classList.remove('hidden');
  }

  function resumeFromIdle() {
    idlePaused = false;
    if ($('idle-overlay')) $('idle-overlay').classList.add('hidden');
    setConnBadge('연결 중...', 'is-warn');
    socket.connect();
    resetIdleTimer();
  }

  let lastPingAt = 0;
  function onUserActivity() {
    if (idlePaused) return;
    resetIdleTimer();
    const now = Date.now();
    if (socket.connected && now - lastPingAt > 30000) {
      lastPingAt = now;
      socket.emit('admin:ping');
    }
  }
  for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel']) {
    window.addEventListener(ev, onUserActivity, { passive: true });
  }

  // ---------- 폴링 ----------
  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPolling() {
    stopPolling();
    const autoChk = $('chk-auto-refresh');
    if (!authed || idlePaused || (autoChk && !autoChk.checked)) return;
    pollTimer = setInterval(() => {
      if (!authed || idlePaused || document.hidden || !socket.connected) return;
      requestSnapshot(true);
    }, POLL_MS);
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && authed && !idlePaused && socket.connected) {
      requestSnapshot(true);
    }
  });

  // ---------- 렌더링 ----------
  function renderSnapshot(data) {
    if (!data) return;
    snapshot = data;
    const srv = data.server || {};
    const games = data.games || [];
    const allClasses = data.classes || [];

    $('stat-uptime').textContent = formatUptime(srv.uptimeSec);
    $('stat-active-classes').textContent = `${srv.totalActiveClasses || 0}반 (열림 ${srv.totalClasses || 0})`;
    $('stat-live-classes').textContent = `${srv.totalLiveClasses || 0}반`;
    $('stat-online').textContent = `${srv.totalOnline || 0}대`;
    $('stat-updated').textContent = `갱신 ${formatTime(srv.now)}`;

    renderGamesGrid(games);
    renderFilterTabs(games, allClasses);
    renderClassesTable(allClasses);
  }

  function renderGamesGrid(games) {
    const grid = $('games-grid');
    if (!grid) return;
    grid.innerHTML = '';

    for (const g of games) {
      const card = document.createElement('article');
      card.className = `game-card ${g.id} status-${g.status}${selectedGame === g.id ? ' is-selected' : ''}`;
      card.dataset.game = g.id;
      card.tabIndex = 0;

      // 상단: 교과·놀이 종류 + 실행 상태 배지
      const top = document.createElement('div');
      top.className = 'gc-top';

      const metaWrap = document.createElement('div');
      metaWrap.className = 'gc-tags';
      const subjTag = document.createElement('span');
      subjTag.className = 'gc-tag';
      subjTag.textContent = g.subject;
      const kindTag = document.createElement('span');
      kindTag.className = 'gc-tag';
      kindTag.textContent = g.kind;
      metaWrap.append(subjTag, kindTag);

      const statusBadge = document.createElement('span');
      statusBadge.className = `status-pill is-${g.status}`;
      statusBadge.textContent = STATUS_LABEL[g.status] || g.status;

      top.append(metaWrap, statusBadge);

      // 제목
      const title = document.createElement('h3');
      title.className = 'gc-title';
      title.textContent = g.name;

      // 지표 (사용 반 수, 접속 기기 수)
      const metrics = document.createElement('div');
      metrics.className = 'gc-metrics';

      const mClass = document.createElement('div');
      mClass.className = 'gc-metric';
      const mClassLbl = document.createElement('span');
      mClassLbl.textContent = '사용 중인 반';
      const mClassVal = document.createElement('strong');
      mClassVal.textContent = g.limited
        ? `${g.activeClasses} / ${g.maxClasses}반`
        : `${g.openClasses}반 (제한 없음)`;
      mClass.append(mClassLbl, mClassVal);

      const mOnline = document.createElement('div');
      mOnline.className = 'gc-metric';
      const mOnlineLbl = document.createElement('span');
      mOnlineLbl.textContent = '접속 기기';
      const mOnlineVal = document.createElement('strong');
      mOnlineVal.textContent = `${g.online}대 (교사 ${g.teachers} · 학생 ${g.students})`;
      mOnline.append(mOnlineLbl, mOnlineVal);

      metrics.append(mClass, mOnline);

      // 하단 바로가기 링크
      const links = document.createElement('div');
      links.className = 'gc-links';

      const aStu = document.createElement('a');
      aStu.className = 'gc-link';
      aStu.href = g.studentUrl;
      aStu.target = '_blank';
      aStu.rel = 'noopener';
      aStu.textContent = '학생 화면 ↗';

      const aTch = document.createElement('a');
      aTch.className = 'gc-link';
      aTch.href = g.teacherUrl;
      aTch.target = '_blank';
      aTch.rel = 'noopener';
      aTch.textContent = '교사 화면 ↗';

      links.append(aStu, aTch);

      card.append(top, title, metrics, links);

      card.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        selectedGame = selectedGame === g.id ? 'all' : g.id;
        renderSnapshot(snapshot);
      });
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          if (e.target.closest('a')) return;
          e.preventDefault();
          selectedGame = selectedGame === g.id ? 'all' : g.id;
          renderSnapshot(snapshot);
        }
      });

      grid.appendChild(card);
    }
  }

  function renderFilterTabs(games, allClasses) {
    const wrap = $('filter-tabs');
    if (!wrap) return;
    wrap.innerHTML = '';

    const makeTab = (id, label, count) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `filter-btn${selectedGame === id ? ' active' : ''}`;
      btn.dataset.game = id;
      btn.textContent = count > 0 ? `${label} (${count})` : label;
      btn.addEventListener('click', () => {
        selectedGame = id;
        renderSnapshot(snapshot);
      });
      return btn;
    };

    wrap.appendChild(makeTab('all', '전체', allClasses.length));
    for (const g of games) {
      wrap.appendChild(makeTab(g.id, g.name, g.openClasses));
    }
  }

  function renderClassesTable(allClasses) {
    const tbody = $('classes-tbody');
    const table = $('classes-table');
    const empty = $('classes-empty');
    const countBadge = $('classes-count');
    if (!tbody || !table || !empty) return;

    const filtered = allClasses.filter((c) => {
      if (selectedGame !== 'all' && c.game !== selectedGame) return false;
      if (liveOnly && !c.isLive) return false;
      return true;
    });

    if (countBadge) countBadge.textContent = `${filtered.length}개`;

    tbody.innerHTML = '';
    if (!filtered.length) {
      table.classList.add('hidden');
      empty.classList.remove('hidden');
      empty.textContent = selectedGame === 'all' && !liveOnly
        ? '현재 열려 있는 반이 없어요.'
        : '선택한 조건에 맞는 열린 반이 없어요.';
      return;
    }

    table.classList.remove('hidden');
    empty.classList.add('hidden');

    for (const c of filtered) {
      const tr = document.createElement('tr');

      const tdGame = document.createElement('td');
      const gTag = document.createElement('span');
      gTag.className = `game-dot ${c.game}`;
      gTag.textContent = c.gameName;
      tdGame.appendChild(gTag);

      const tdName = document.createElement('td');
      const strongName = document.createElement('strong');
      strongName.textContent = c.name;
      tdName.appendChild(strongName);

      const tdPhase = document.createElement('td');
      const phasePill = document.createElement('span');
      phasePill.className = `status-pill ${c.isLive ? 'is-live' : 'is-waiting'}`;
      phasePill.textContent = c.phase;
      tdPhase.appendChild(phasePill);

      const tdDetail = document.createElement('td');
      tdDetail.className = 'td-detail';
      tdDetail.textContent = c.detail || '-';

      const tdOnline = document.createElement('td');
      tdOnline.textContent = `${c.online}대 (교사 ${c.teachers} · 학생 ${c.students})`;

      const tdAge = document.createElement('td');
      tdAge.textContent = formatMin(c.ageMin, '');

      const tdIdle = document.createElement('td');
      tdIdle.textContent = formatMin(c.idleMin, ' 전');

      const tdAct = document.createElement('td');
      const btnClose = document.createElement('button');
      btnClose.type = 'button';
      btnClose.className = 'btn btn-danger btn-xs btn-close-class';
      btnClose.dataset.game = c.game;
      btnClose.dataset.id = c.id;
      btnClose.dataset.name = c.name;
      btnClose.textContent = '반 닫기';
      btnClose.addEventListener('click', () => openCloseModal(c));
      tdAct.appendChild(btnClose);

      tr.append(tdGame, tdName, tdPhase, tdDetail, tdOnline, tdAge, tdIdle, tdAct);
      tbody.appendChild(tr);
    }
  }

  // ---------- 모달 ----------
  function openCloseModal(cls) {
    pendingClose = cls;
    $('modal-close-title').textContent = `「${cls.name}」 반을 닫을까요?`;
    $('modal-close-desc').textContent = `[${cls.gameName}] 접속 중인 학생·선생님이 모두 나가게 되고, 현재 진행 기록이 사라져요.`;
    $('modal-close').classList.remove('hidden');
  }

  function closeCloseModal() {
    pendingClose = null;
    $('modal-close').classList.add('hidden');
  }

  // ---------- 서버 통신 ----------
  function attemptLogin(pw, silent) {
    if (loginInFlight) return;
    if (!pw) {
      if (!silent) $('login-msg').textContent = '관리자 비밀번호를 입력해 주세요.';
      return;
    }
    loginInFlight = true;
    $('btn-login').disabled = true;
    if (!silent) $('login-msg').textContent = '';

    socket.emit('admin:login', { pw }, (res) => {
      loginInFlight = false;
      $('btn-login').disabled = false;
      if (!res || !res.ok) {
        authed = false;
        try { sessionStorage.removeItem(STORAGE_KEY); } catch (e) {}
        showView('view-login');
        if (!silent) $('login-msg').textContent = (res && res.msg) || '로그인에 실패했어요.';
        return;
      }
      authed = true;
      try { sessionStorage.setItem(STORAGE_KEY, pw); } catch (e) {}
      $('login-pw').value = '';
      $('login-msg').textContent = '';
      showView('view-dashboard');
      renderSnapshot(res.snapshot);
      startPolling();
      resetIdleTimer();
    });
  }

  function requestSnapshot(silent) {
    if (!authed || !socket.connected) return;
    socket.emit('admin:snapshot', (res) => {
      if (!res || !res.ok) {
        if (res && res.authRequired) {
          authed = false;
          stopPolling();
          showView('view-login');
          $('login-msg').textContent = res.msg || '다시 로그인해 주세요.';
        }
        return;
      }
      renderSnapshot(res.snapshot);
      if (!silent) showToast('현황을 새로고침했어요.');
    });
  }

  // ---------- 소켓 이벤트 ----------
  socket.on('connect', () => {
    setConnBadge('실시간 연결됨', 'is-ok');
    const saved = (() => { try { return sessionStorage.getItem(STORAGE_KEY) || ''; } catch (e) { return ''; } })();
    if (saved) {
      attemptLogin(saved, true);
    } else if (authed) {
      authed = false;
      showView('view-login');
    }
  });

  socket.on('disconnect', () => {
    stopPolling();
    if (!idlePaused) setConnBadge('재연결 중...', 'is-warn');
  });

  socket.on('admin:info', (info) => {
    if (info && !info.passwordReady) {
      $('login-msg').textContent = '서버에 ADMIN_PASSWORD 환경변수가 아직 설정되지 않았어요.';
    }
  });

  socket.on('admin:idle', (data) => {
    enterIdle((data && data.msg) || '15분 동안 조작이 없어 연결을 잠시 쉬어요.');
  });

  // ---------- UI 이벤트 ----------
  $('form-login').addEventListener('submit', (e) => {
    e.preventDefault();
    attemptLogin($('login-pw').value.trim(), false);
  });

  $('btn-refresh').addEventListener('click', () => {
    resetIdleTimer();
    requestSnapshot(false);
  });

  $('chk-auto-refresh').addEventListener('change', () => {
    resetIdleTimer();
    if ($('chk-auto-refresh').checked) {
      startPolling();
      requestSnapshot(true);
    } else {
      stopPolling();
    }
  });

  $('chk-live-only').addEventListener('change', () => {
    liveOnly = $('chk-live-only').checked;
    if (snapshot) renderSnapshot(snapshot);
  });

  $('btn-logout').addEventListener('click', () => {
    stopPolling();
    authed = false;
    snapshot = null;
    selectedGame = 'all';
    try { sessionStorage.removeItem(STORAGE_KEY); } catch (e) {}
    socket.emit('admin:logout', () => {});
    showView('view-login');
    showToast('로그아웃했어요.');
  });

  $('btn-cancel-close').addEventListener('click', closeCloseModal);

  $('btn-confirm-close').addEventListener('click', () => {
    if (!pendingClose) return;
    const target = pendingClose;
    $('btn-confirm-close').disabled = true;
    socket.emit('admin:closeClass', { game: target.game, id: target.id }, (res) => {
      $('btn-confirm-close').disabled = false;
      closeCloseModal();
      if (res && res.snapshot) renderSnapshot(res.snapshot);
      showToast((res && res.msg) || (res && res.ok ? `「${target.name}」 반을 닫았어요.` : '반을 닫지 못했어요.'));
    });
  });

  $('modal-close').addEventListener('click', (e) => {
    if (e.target === $('modal-close')) closeCloseModal();
  });

  $('btn-reconnect').addEventListener('click', resumeFromIdle);

  resetIdleTimer();
})();
