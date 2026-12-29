// =============================================================
//  살아남아라 상식퀴즈! — Web Audio API 자체 효과음 모듈
//  · 외부 오디오 파일 없이 가볍게 합성, 음소거 토글 지원
// =============================================================
(function (global) {
  let ctx = null;
  let muted = false;
  let bgmAudio = null;
  let bgmWanted = false;
  let bgmVolume = 0.22;

  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, dur, type, vol, delay, slideTo) {
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime + (delay || 0);
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type || 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(vol || 0.14, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  const Sound = {
    isMuted() { return muted; },
    setMuted(v) {
      muted = !!v;
      if (bgmAudio) {
        if (muted) bgmAudio.pause();
        else if (bgmWanted) bgmAudio.play().catch(() => {});
      }
    },
    toggleMute() {
      this.setMuted(!muted);
      return muted;
    },
    unlock() {
      ensure();
      if (bgmAudio && bgmWanted && !muted && bgmAudio.paused) {
        bgmAudio.play().catch(() => {});
      }
    },
    startBgm(url, vol) {
      bgmWanted = true;
      if (typeof vol === 'number') bgmVolume = Math.max(0, Math.min(1, vol));
      if (!bgmAudio) {
        bgmAudio = new Audio(url);
        bgmAudio.loop = true;
        bgmAudio.preload = 'auto';
      }
      bgmAudio.volume = bgmVolume;
      if (!muted) {
        bgmAudio.play().catch(() => {});
      }
    },
    stopBgm() {
      bgmWanted = false;
      if (bgmAudio) {
        bgmAudio.pause();
        bgmAudio.currentTime = 0;
      }
    },
    tick(urgent) {
      tone(urgent ? 880 : 620, urgent ? 0.09 : 0.06, 'square', urgent ? 0.08 : 0.05, 0);
    },
    push(hit) {
      if (hit) {
        tone(220, 0.14, 'sawtooth', 0.13, 0, 520);
        tone(540, 0.12, 'triangle', 0.11, 0.04, 240);
      } else {
        tone(320, 0.08, 'sine', 0.07, 0, 180);
      }
    },
    lock() {
      tone(523, 0.12, 'triangle', 0.12, 0);
      tone(659, 0.14, 'triangle', 0.12, 0.12);
    },
    drop() {
      tone(420, 0.38, 'sawtooth', 0.11, 0, 95);
      tone(260, 0.32, 'triangle', 0.10, 0.1, 75);
    },
    correct() {
      tone(523.25, 0.14, 'triangle', 0.13, 0);
      tone(659.25, 0.14, 'triangle', 0.13, 0.1);
      tone(783.99, 0.24, 'triangle', 0.15, 0.2);
    },
    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => tone(f, i === 3 ? 0.45 : 0.15, 'triangle', 0.14, i * 0.12));
    },
  };

  global.QuizSound = Sound;
})(window);
