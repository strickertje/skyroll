import { LEVEL } from './level.js';
import { createWorld } from './physics.js';
import { createRenderer } from './render.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const el = {
  canvas: $('game'),
  touch: $('touch-layer'),
  time: $('hud-time'),
  gems: $('hud-gems'),
  speed: $('hud-speed'),
  restart: $('btn-restart'),
  toast: $('toast'),
  overlay: $('overlay'),
  title: $('overlay-title'),
  sub: $('overlay-sub'),
  stats: $('overlay-stats'),
  play: $('btn-play'),
  tilt: $('btn-tilt'),
  sound: $('btn-sound'),
};

const STEP = 1 / 120;
const BEST_KEY = 'skyroll.best.lantern-run';

const world = createWorld(LEVEL);
const renderer = createRenderer(el.canvas, LEVEL);
const input = createInput(el.touch);
const audio = createAudio();

let phase = 'title';
let phaseTime = 0;
let camYaw = LEVEL.startYaw;
let acc = 0;
let last = 0;
let lastTick = 0;
let toastTimer = 0;
const tilt = { x: 0, z: 0 };
const hud = { time: '', gems: '', speed: '', low: false };

function readBest() {
  try {
    const v = parseFloat(localStorage.getItem(BEST_KEY));
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

function writeBest(v) {
  try {
    localStorage.setItem(BEST_KEY, String(v));
  } catch {}
}

function toast(text, ms = 1100) {
  el.toast.textContent = text;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
}

function setPhase(next) {
  phase = next;
  phaseTime = 0;
}

function showOverlay(title, sub, stats, playLabel) {
  el.title.textContent = title;
  el.sub.textContent = sub;
  el.stats.replaceChildren(
    ...stats.map((line) => {
      const p = document.createElement('p');
      p.textContent = line;
      return p;
    })
  );
  el.play.textContent = playLabel;
  el.overlay.classList.remove('hidden');
}

function startRun() {
  world.reset();
  world.state.events.length = 0;
  camYaw = LEVEL.startYaw;
  acc = 0;
  lastTick = 0;
  tilt.x = 0;
  tilt.z = 0;
  input.reset();
  if (input.tiltEnabled) input.calibrate();
  el.overlay.classList.add('hidden');
  setPhase('ready');
  toast('READY', 900);
  audio.play('start');
}

function gemCount() {
  let n = 0;
  for (const g of world.state.gems) if (g) n++;
  return n;
}

function handleEvents() {
  const events = world.state.events;
  for (const e of events) {
    if (e.type === 'gem') audio.play('gem');
    else if (e.type === 'bump') audio.play('bump', { strength: Math.min(1, (e.strength || 6) / 12) });
    else if (e.type === 'land') audio.play('land', { strength: Math.min(1, (e.strength || 4) / 12) });
    else if (e.type === 'fall' && phase === 'playing') {
      setPhase('fell');
      toast('FALL OUT', 1400);
      audio.play('fall');
    } else if (e.type === 'goal' && phase === 'playing') {
      setPhase('goal');
      toast('GOAL!', 1800);
      audio.play('goal');
    } else if (e.type === 'timeup' && phase === 'playing') {
      setPhase('timeup');
      toast('TIME UP', 1500);
      audio.play('timeup');
    }
  }
  events.length = 0;
}

function finishGoal() {
  const t = world.state.time;
  const best = readBest();
  const isBest = best === null || t < best;
  if (isBest) writeBest(t);
  showOverlay(
    'Goal!',
    isBest ? 'New best time.' : 'Nice run.',
    [
      `Time ${t.toFixed(1)} s`,
      `Lanterns ${gemCount()} / ${LEVEL.gems.length}`,
      `Best ${(isBest ? t : best).toFixed(1)} s`,
    ],
    'Play again'
  );
  setPhase('title');
}

function updateCamYaw(dt) {
  const [vx, , vz] = world.state.vel;
  const sp = Math.hypot(vx, vz);
  if (sp < 1) return;
  let diff = Math.atan2(-vx, -vz) - camYaw;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  // Rolling back toward the camera would whip the view around; turn slowly then.
  const k = 2.5 * Math.min(1, sp / 6) * (Math.abs(diff) > 2.4 ? 0.3 : 1);
  camYaw += diff * (1 - Math.exp(-k * dt));
}

function updateHud() {
  const s = world.state;
  const remaining = Math.max(0, LEVEL.timeLimit - s.time);
  const timeText = remaining.toFixed(1);
  if (timeText !== hud.time) el.time.textContent = hud.time = timeText;
  const low = remaining < 10 && phase === 'playing';
  if (low !== hud.low) el.time.classList.toggle('low', (hud.low = low));
  const gemText = `${gemCount()} / ${LEVEL.gems.length}`;
  if (gemText !== hud.gems) el.gems.textContent = hud.gems = gemText;
  const speedText = `${Math.round(Math.hypot(s.vel[0], s.vel[1], s.vel[2]) * 3.6)} km/h`;
  if (speedText !== hud.speed) el.speed.textContent = hud.speed = speedText;
  if (low) {
    const sec = Math.ceil(remaining);
    if (sec !== lastTick) {
      lastTick = sec;
      audio.play('tick');
    }
  }
}

function frame(ms) {
  requestAnimationFrame(frame);
  const now = ms / 1000;
  const dt = Math.min(0.1, last ? now - last : 0);
  last = now;
  phaseTime += dt;

  if (phase === 'ready' && phaseTime > 0.9) {
    setPhase('playing');
    toast('GO!', 700);
  }

  if (phase === 'playing') {
    const i = input.get();
    const c = Math.cos(camYaw);
    const s = Math.sin(camYaw);
    tilt.x = i.x * c - i.y * s;
    tilt.z = -i.x * s - i.y * c;
  } else {
    tilt.x = 0;
    tilt.z = 0;
  }

  if (phase === 'playing' || phase === 'fell' || phase === 'goal' || phase === 'timeup') {
    acc += dt;
    while (acc >= STEP) {
      world.step(STEP, tilt);
      acc -= STEP;
    }
    handleEvents();
    if (phase === 'playing') updateCamYaw(dt);
  }

  if (phase === 'fell' && phaseTime > 1.6) startRun();
  if (phase === 'goal' && phaseTime > 2.4) finishGoal();
  if (phase === 'timeup' && phaseTime > 1.8) {
    showOverlay('Time up', 'The lanterns went out. Try a faster line.', [], 'Try again');
    setPhase('title');
  }

  const st = world.state;
  audio.setRoll(phase === 'playing' ? Math.hypot(st.vel[0], st.vel[2]) : 0, phase === 'playing' && st.grounded);
  updateHud();
  renderer.render({ state: st, camYaw, tilt, phase, now, dt });
}

function resize() {
  renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
}

function keepAwake() {
  try {
    navigator.wakeLock?.request('screen').catch(() => {});
  } catch {}
}

el.play.addEventListener('click', () => {
  audio.unlock();
  audio.startMusic();
  keepAwake();
  startRun();
});

el.restart.addEventListener('click', () => {
  audio.unlock();
  if (phase !== 'title') startRun();
});

el.tilt.addEventListener('click', async () => {
  if (input.tiltEnabled) {
    input.disableTilt();
    el.tilt.textContent = 'Tilt controls: off';
    return;
  }
  const ok = await input.enableTilt();
  el.tilt.textContent = ok ? 'Tilt controls: on' : 'Tilt controls: not available here';
});

el.sound.addEventListener('click', () => {
  audio.unlock();
  audio.setMuted(!audio.muted);
  el.sound.textContent = audio.muted ? 'Sound: off' : 'Sound: on';
});

window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 250));
document.addEventListener('visibilitychange', () => {
  last = 0;
  input.reset();
  if (!document.hidden && phase !== 'title') keepAwake();
});
// iOS Safari ignores user-scalable=no for pinch gestures.
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => e.preventDefault());

const best = readBest();
if (best !== null) el.stats.textContent = `Best ${best.toFixed(1)} s`;

resize();
requestAnimationFrame(frame);
