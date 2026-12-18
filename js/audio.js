const MASTER_LEVEL = 0.9;
const MUSIC_LEVEL = 0.15;
const ROLL_MAX = 0.22;
const ROLL_FULL_SPEED = 14;
const STEP = 0.25;
const LOOKAHEAD = 0.2;
const PUMP_MS = 50;
const GEM_CHAIN_WINDOW = 1.5;

const PENT = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81];
const GEM_STEPS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16];
const BARS = [
  { root: 48, arp: [0, 2, 3, 5, 3, 2, 4, 3] },
  { root: 45, arp: [4, 2, 5, 4, 6, 5, 4, 2] },
  { root: 53, arp: [5, 4, 2, 4, 5, 7, 5, 4] },
  { root: 55, arp: [3, 1, 3, 6, 4, 3, 1, -1] },
  { root: 48, arp: [5, 3, 2, 3, 5, 7, 5, 3] },
  { root: 45, arp: [4, 5, 7, 5, 4, 2, 4, 5] },
  { root: 53, arp: [5, 2, 4, 5, 7, 5, 4, 2] },
  { root: 55, arp: [6, 3, 1, 3, 6, 8, 6, -1] },
];
const STEPS_PER_BAR = 8;
const TOTAL_STEPS = BARS.length * STEPS_PER_BAR;

const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const clamp01 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

export function createAudio() {
  const win = typeof window !== 'undefined' ? window : null;
  const doc = typeof document !== 'undefined' ? document : null;
  const AC = win ? win.AudioContext || win.webkitAudioContext : null;

  let ctx = null;
  let master = null;
  let sfx = null;
  let music = null;
  let arpBus = null;
  let noise = null;
  let roll = null;

  let muted = false;
  let unlocked = false;
  let primed = false;

  let musicOn = false;
  let musicTimer = null;
  let step = 0;
  let nextTime = 0;

  let gemChain = 0;
  let lastGem = -Infinity;
  let rollLevel = 0;
  let rollTone = -1;

  function build() {
    ctx = new AC();

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    limiter.connect(ctx.destination);

    master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER_LEVEL;
    master.connect(limiter);

    sfx = ctx.createGain();
    sfx.connect(master);

    music = ctx.createGain();
    music.gain.value = MUSIC_LEVEL;
    music.connect(master);

    arpBus = ctx.createGain();
    arpBus.connect(music);
    const send = ctx.createGain();
    send.gain.value = 0.32;
    const echo = ctx.createDelay(1);
    echo.delayTime.value = STEP * 1.5;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.28;
    arpBus.connect(send);
    send.connect(echo);
    echo.connect(feedback);
    feedback.connect(echo);
    echo.connect(music);

    const frames = Math.floor(ctx.sampleRate * 2);
    noise = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 220;
    filter.Q.value = 1.1;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(sfx);
    src.start();
    roll = { src, filter, gain };
  }

  function resume() {
    if (!ctx || ctx.state === 'running' || (doc && doc.hidden)) return;
    const p = ctx.resume();
    if (p && p.catch) p.catch(() => {});
  }

  function unlock() {
    if (!AC) return;
    try {
      if (!ctx) build();
      unlocked = true;
      // After a phone call or Siri, iOS leaves the context "interrupted"; only a resume() from a
      // tap brings it back, which is why this runs on every unlock and not only the first.
      resume();
      if (!primed) {
        // Older iOS keeps the context silent until a source is started inside a tap.
        const s = ctx.createBufferSource();
        s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        s.connect(ctx.destination);
        s.start();
        primed = true;
      }
      if (musicOn) beginMusic();
    } catch {}
  }

  function envelope(param, t, peak, attack, dur) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  function tone(out, { type = 'sine', f, f2 = 0, t, dur, peak, attack = 0.006 }) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    if (f2 > 0) osc.frequency.exponentialRampToValueAtTime(f2, t + dur);
    envelope(gain.gain, t, peak, attack, dur);
    osc.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  function burst(out, { type = 'lowpass', freq, q = 0.7, t, dur, peak }) {
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    src.buffer = noise;
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    envelope(gain.gain, t, peak, 0.003, dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.03);
  }

  const sounds = {
    start(t) {
      [67, 72, 76].forEach((n, i) => {
        tone(sfx, { type: 'triangle', f: midi(n), t: t + i * 0.08, dur: 0.24, peak: 0.3 });
      });
    },
    gem(t) {
      gemChain = t - lastGem < GEM_CHAIN_WINDOW ? Math.min(gemChain + 1, GEM_STEPS.length - 1) : 0;
      lastGem = t;
      const f = midi(84 + GEM_STEPS[gemChain]);
      tone(sfx, { f, t, dur: 0.18, peak: 0.3 });
      tone(sfx, { type: 'triangle', f: f * 1.5, t: t + 0.06, dur: 0.3, peak: 0.2 });
    },
    bump(t, s) {
      tone(sfx, { type: 'triangle', f: 230, f2: 70, t, dur: 0.14, peak: 0.75 * s, attack: 0.003 });
      burst(sfx, { freq: 1500, t, dur: 0.07, peak: 0.4 * s });
    },
    land(t, s) {
      tone(sfx, { type: 'triangle', f: 165, f2: 55, t, dur: 0.2, peak: 0.7 * s, attack: 0.003 });
      burst(sfx, { freq: 650, t, dur: 0.11, peak: 0.25 * s });
    },
    fall(t) {
      tone(sfx, { f: 900, f2: 110, t, dur: 0.9, peak: 0.3, attack: 0.02 });
      tone(sfx, { type: 'triangle', f: 450, f2: 60, t: t + 0.05, dur: 0.9, peak: 0.14, attack: 0.02 });
    },
    goal(t) {
      [72, 76, 79, 84].forEach((n, i) => {
        tone(sfx, { type: 'triangle', f: midi(n), t: t + i * 0.09, dur: 0.26, peak: 0.3 });
      });
      [72, 79, 84, 88].forEach((n) => {
        tone(sfx, { type: 'triangle', f: midi(n), t: t + 0.4, dur: 1.1, peak: 0.2, attack: 0.012 });
      });
      burst(sfx, { type: 'highpass', freq: 5000, t: t + 0.4, dur: 0.5, peak: 0.08 });
    },
    timeup(t) {
      tone(sfx, { type: 'sawtooth', f: 311, t, dur: 0.24, peak: 0.16 });
      tone(sfx, { type: 'sawtooth', f: 233, t: t + 0.26, dur: 0.55, peak: 0.16 });
    },
    tick(t) {
      tone(sfx, { type: 'square', f: 1320, t, dur: 0.05, peak: 0.1, attack: 0.002 });
    },
  };

  function play(name, opts) {
    try {
      if (!ctx || muted || ctx.state !== 'running') return;
      if (!Object.prototype.hasOwnProperty.call(sounds, name)) return;
      const strength = opts && opts.strength != null ? clamp01(Number(opts.strength)) : 0.6;
      sounds[name](ctx.currentTime + 0.005, 0.2 + 0.8 * strength);
    } catch {}
  }

  function setRoll(speed, grounded) {
    if (!ctx || !roll || ctx.state !== 'running') return;
    try {
      const r = clamp01(speed / ROLL_FULL_SPEED);
      const level = grounded && r > 0.015 ? ROLL_MAX * r ** 0.7 : 0;
      const t = ctx.currentTime;
      if (Math.abs(level - rollLevel) > 0.003 || (level === 0) !== (rollLevel === 0)) {
        roll.gain.gain.setTargetAtTime(level, t, level === 0 ? 0.03 : 0.06);
        rollLevel = level;
      }
      if (level > 0 && Math.abs(r - rollTone) > 0.01) {
        roll.filter.frequency.setTargetAtTime(220 + 1100 * r, t, 0.08);
        roll.src.playbackRate.setTargetAtTime(0.55 + 0.9 * r, t, 0.08);
        rollTone = r;
      }
    } catch {}
  }

  function scheduleStep(i, t) {
    const bar = BARS[Math.floor(i / STEPS_PER_BAR)];
    const s = i % STEPS_PER_BAR;
    const degree = bar.arp[s];
    if (degree >= 0) {
      tone(arpBus, {
        type: 'triangle',
        f: midi(PENT[degree]),
        t,
        dur: 0.24,
        peak: s % 4 === 0 ? 0.55 : 0.42,
      });
    }
    if (s === 0) tone(music, { type: 'triangle', f: midi(bar.root), t, dur: STEP * 2.4, peak: 0.6, attack: 0.01 });
    else if (s === 3) tone(music, { type: 'triangle', f: midi(bar.root), t, dur: STEP * 0.9, peak: 0.45 });
    else if (s === 4) tone(music, { type: 'triangle', f: midi(bar.root + 7), t, dur: STEP * 1.6, peak: 0.5 });
    else if (s === 6) tone(music, { type: 'triangle', f: midi(bar.root + 12), t, dur: STEP * 0.9, peak: 0.42 });
    if (s % 2 === 1) burst(music, { type: 'highpass', freq: 6500, t, dur: 0.045, peak: 0.12 });
  }

  function pump() {
    musicTimer = null;
    if (!musicOn || !ctx) return;
    try {
      if (ctx.state === 'running') {
        const now = ctx.currentTime;
        if (nextTime < now) nextTime = now + 0.05;
        while (nextTime < now + LOOKAHEAD) {
          scheduleStep(step, nextTime);
          step = (step + 1) % TOTAL_STEPS;
          nextTime += STEP;
        }
      }
    } catch {}
    musicTimer = setTimeout(pump, PUMP_MS);
  }

  function beginMusic() {
    if (!ctx || musicTimer !== null) return;
    const t = ctx.currentTime;
    music.gain.cancelScheduledValues(t);
    music.gain.setTargetAtTime(MUSIC_LEVEL, t, 0.05);
    pump();
  }

  function haltPump() {
    if (musicTimer !== null) clearTimeout(musicTimer);
    musicTimer = null;
  }

  function startMusic() {
    if (musicOn) return;
    musicOn = true;
    step = 0;
    nextTime = 0;
    try {
      if (ctx && !(doc && doc.hidden)) beginMusic();
    } catch {}
  }

  function stopMusic() {
    musicOn = false;
    haltPump();
    try {
      if (ctx) {
        const t = ctx.currentTime;
        music.gain.cancelScheduledValues(t);
        music.gain.setTargetAtTime(0, t, 0.03);
      }
    } catch {}
  }

  function setMuted(value) {
    muted = !!value;
    try {
      if (ctx) {
        const t = ctx.currentTime;
        master.gain.cancelScheduledValues(t);
        master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, t, 0.02);
      }
    } catch {}
  }

  if (doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      try {
        if (doc.hidden) {
          haltPump();
          const p = ctx.suspend();
          if (p && p.catch) p.catch(() => {});
        } else if (unlocked) {
          resume();
          if (musicOn) beginMusic();
        }
      } catch {}
    });
  }

  return {
    unlock,
    play,
    setRoll,
    startMusic,
    stopMusic,
    setMuted,
    get muted() {
      return muted;
    },
  };
}
