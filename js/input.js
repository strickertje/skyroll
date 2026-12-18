const STICK_RADIUS = 60;
const BASE_SIZE = STICK_RADIUS * 2;
const KNOB_SIZE = 52;
const DEAD_ZONE = 0.08;
const SMOOTH_TAU = 0.045;
const RAD = Math.PI / 180;
const TILT_FULL = 18 * RAD;

const KEY_DIRS = {
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
  ArrowUp: [0, 1],
  KeyW: [0, 1],
  ArrowDown: [0, -1],
  KeyS: [0, -1],
};

const clampUnit = (v) => Math.max(-1, Math.min(1, v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const reject = (v, n) => {
  const d = dot(v, n);
  return [v[0] - n[0] * d, v[1] - n[1] * d, v[2] - n[2] * d];
};
const length = (v) => Math.hypot(v[0], v[1], v[2]);
const scale = (v, s) => [v[0] * s, v[1] * s, v[2] * s];

function upVector(beta, gamma) {
  const b = beta * RAD;
  const g = gamma * RAD;
  const cb = Math.cos(b);
  return [-Math.sin(g) * cb, Math.sin(b), Math.cos(g) * cb];
}

function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

export function createInput(touchEl) {
  const win = typeof window !== 'undefined' ? window : null;
  const doc = typeof document !== 'undefined' ? document : null;
  const tiltAvailable = !!(win && typeof win.DeviceOrientationEvent !== 'undefined');

  const stick = { x: 0, y: 0 };
  const tilt = { x: 0, y: 0 };
  const smooth = { x: 0, y: 0 };
  const held = new Set();

  let pointerId = null;
  let originX = 0;
  let originY = 0;
  let lastT = 0;

  let tiltEnabled = false;
  let tiltListening = false;
  let tiltActive = false;
  let neutralUp = null;
  let lastUp = null;
  let needCalibrate = false;

  let base = null;
  let knob = null;

  function makeDisc(size, css) {
    const el = doc.createElement('div');
    Object.assign(el.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      width: `${size}px`,
      height: `${size}px`,
      margin: `${-size / 2}px 0 0 ${-size / 2}px`,
      borderRadius: '50%',
      boxSizing: 'border-box',
      pointerEvents: 'none',
      display: 'none',
      willChange: 'transform',
    });
    Object.assign(el.style, css);
    touchEl.appendChild(el);
    return el;
  }

  if (touchEl && touchEl.style) {
    Object.assign(touchEl.style, {
      touchAction: 'none',
      userSelect: 'none',
      webkitUserSelect: 'none',
      webkitTouchCallout: 'none',
      webkitTapHighlightColor: 'transparent',
    });
  }

  if (doc && touchEl && typeof doc.createElement === 'function') {
    base = makeDisc(BASE_SIZE, {
      border: '2px solid rgba(255, 255, 255, 0.5)',
      background: 'rgba(255, 255, 255, 0.1)',
    });
    knob = makeDisc(KNOB_SIZE, {
      background: '#ffd166',
      opacity: '0.92',
      boxShadow: '0 2px 10px rgba(0, 0, 0, 0.35)',
    });
  }

  function place(el, x, y) {
    if (el) el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }

  function showStick(visible) {
    const display = visible ? 'block' : 'none';
    if (base) base.style.display = display;
    if (knob) knob.style.display = display;
  }

  function localPoint(e) {
    const r = touchEl.getBoundingClientRect ? touchEl.getBoundingClientRect() : { left: 0, top: 0 };
    return [e.clientX - r.left, e.clientY - r.top];
  }

  function isControl(target) {
    return !!(
      target &&
      target !== touchEl &&
      typeof target.closest === 'function' &&
      target.closest('button, a, input, select, textarea, label, [data-no-stick]')
    );
  }

  function endStick() {
    if (pointerId !== null && touchEl.releasePointerCapture) {
      try {
        touchEl.releasePointerCapture(pointerId);
      } catch {}
    }
    pointerId = null;
    stick.x = 0;
    stick.y = 0;
    showStick(false);
  }

  function onPointerDown(e) {
    if (pointerId !== null || isControl(e.target)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    pointerId = e.pointerId;
    try {
      touchEl.setPointerCapture(pointerId);
    } catch {}
    [originX, originY] = localPoint(e);
    stick.x = 0;
    stick.y = 0;
    place(base, originX, originY);
    place(knob, originX, originY);
    showStick(true);
  }

  function onPointerMove(e) {
    if (e.pointerId !== pointerId) return;
    e.preventDefault();
    const [px, py] = localPoint(e);
    let dx = px - originX;
    let dy = py - originY;
    const dist = Math.hypot(dx, dy);
    if (dist > STICK_RADIUS) {
      const over = (dist - STICK_RADIUS) / dist;
      originX += dx * over;
      originY += dy * over;
      dx = px - originX;
      dy = py - originY;
      place(base, originX, originY);
    }
    stick.x = dx / STICK_RADIUS;
    stick.y = -dy / STICK_RADIUS;
    place(knob, px, py);
  }

  function onPointerEnd(e) {
    if (e.pointerId !== pointerId) return;
    endStick();
  }

  function onTouchGuard(e) {
    if (e.cancelable && !isControl(e.target)) e.preventDefault();
  }

  function onKeyDown(e) {
    if (!KEY_DIRS[e.code] || e.metaKey || e.ctrlKey || e.altKey) return;
    held.add(e.code);
    if (e.code.startsWith('Arrow') && e.preventDefault) e.preventDefault();
  }

  function onKeyUp(e) {
    held.delete(e.code);
  }

  function onBlur() {
    held.clear();
  }

  function screenAngle() {
    if (!win) return 0;
    const so = win.screen && win.screen.orientation;
    if (so && typeof so.angle === 'number') return so.angle;
    if (typeof win.orientation === 'number') return win.orientation;
    return 0;
  }

  function onOrientation(e) {
    if (e.beta == null || e.gamma == null) return;
    const up = upVector(e.beta, e.gamma);
    lastUp = up;
    tiltActive = true;
    if (needCalibrate || !neutralUp) {
      neutralUp = up;
      needCalibrate = false;
    }
    const a = screenAngle() * RAD;
    const screenRight = [Math.cos(a), -Math.sin(a), 0];
    const screenUp = [Math.sin(a), Math.cos(a), 0];
    let right = reject(screenRight, neutralUp);
    let fwd;
    if (length(right) > 1e-3) {
      right = scale(right, 1 / length(right));
      fwd = cross(neutralUp, right);
    } else {
      fwd = reject(screenUp, neutralUp);
      fwd = scale(fwd, 1 / (length(fwd) || 1));
      right = cross(fwd, neutralUp);
    }
    let x = -Math.asin(clampUnit(dot(up, right))) / TILT_FULL;
    let y = -Math.asin(clampUnit(dot(up, fwd))) / TILT_FULL;
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    tilt.x = x;
    tilt.y = y;
  }

  function onRotate() {
    needCalibrate = true;
    tilt.x = 0;
    tilt.y = 0;
  }

  function calibrate() {
    if (lastUp) {
      neutralUp = lastUp;
      needCalibrate = false;
    } else {
      needCalibrate = true;
    }
    tilt.x = 0;
    tilt.y = 0;
  }

  // iOS only shows the motion permission prompt when requestPermission() runs inside the tap itself,
  // so nothing may be awaited before that call.
  async function enableTilt() {
    if (!tiltAvailable) return false;
    try {
      const DOE = win.DeviceOrientationEvent;
      if (typeof DOE.requestPermission === 'function') {
        const answer = await DOE.requestPermission();
        if (answer !== 'granted') return false;
      }
      if (!tiltListening) {
        win.addEventListener('deviceorientation', onOrientation);
        tiltListening = true;
      }
      tiltEnabled = true;
      lastUp = null;
      tiltActive = false;
      calibrate();
      return true;
    } catch {
      return false;
    }
  }

  function disableTilt() {
    if (tiltListening && win) win.removeEventListener('deviceorientation', onOrientation);
    tiltListening = false;
    tiltEnabled = false;
    tiltActive = false;
    lastUp = null;
    tilt.x = 0;
    tilt.y = 0;
  }

  function keyVector() {
    let x = 0;
    let y = 0;
    for (const code of held) {
      x += KEY_DIRS[code][0];
      y += KEY_DIRS[code][1];
    }
    x = clampUnit(x);
    y = clampUnit(y);
    const m = Math.hypot(x, y);
    return m > 1 ? [x / m, y / m] : [x, y];
  }

  function get() {
    const t = nowMs();
    const dt = Math.min(0.1, Math.max(0, (t - lastT) / 1000));
    lastT = t;

    let x = stick.x;
    let y = stick.y;
    let m = Math.hypot(x, y);
    if (tiltEnabled) {
      const tm = Math.hypot(tilt.x, tilt.y);
      if (tm > m) {
        x = tilt.x;
        y = tilt.y;
        m = tm;
      }
    }
    const [kx, ky] = keyVector();
    const km = Math.hypot(kx, ky);
    if (km > m) {
      x = kx;
      y = ky;
      m = km;
    }

    if (m < DEAD_ZONE) {
      x = 0;
      y = 0;
    } else {
      const k = (Math.min(m, 1) - DEAD_ZONE) / (1 - DEAD_ZONE) / m;
      x *= k;
      y *= k;
    }

    const blend = 1 - Math.exp(-dt / SMOOTH_TAU);
    smooth.x += (x - smooth.x) * blend;
    smooth.y += (y - smooth.y) * blend;
    if (x === 0 && y === 0 && Math.hypot(smooth.x, smooth.y) < 0.002) {
      smooth.x = 0;
      smooth.y = 0;
    }
    return { x: smooth.x, y: smooth.y };
  }

  function reset() {
    endStick();
    held.clear();
    smooth.x = 0;
    smooth.y = 0;
  }

  if (touchEl && typeof touchEl.addEventListener === 'function') {
    touchEl.addEventListener('pointerdown', onPointerDown);
    touchEl.addEventListener('pointermove', onPointerMove);
    touchEl.addEventListener('pointerup', onPointerEnd);
    touchEl.addEventListener('pointercancel', onPointerEnd);
    touchEl.addEventListener('lostpointercapture', onPointerEnd);
    // Older iOS versions ignore touch-action: none, and pinch zoom there only stops on the
    // WebKit gesture events, so scrolling and zooming are also blocked at the touch level.
    touchEl.addEventListener('touchstart', onTouchGuard, { passive: false });
    touchEl.addEventListener('touchmove', onTouchGuard, { passive: false });
    touchEl.addEventListener('gesturestart', onTouchGuard, { passive: false });
    touchEl.addEventListener('contextmenu', onTouchGuard);
  }

  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('keydown', onKeyDown);
    win.addEventListener('keyup', onKeyUp);
    win.addEventListener('blur', onBlur);
    win.addEventListener('orientationchange', onRotate);
    const so = win.screen && win.screen.orientation;
    if (so && typeof so.addEventListener === 'function') so.addEventListener('change', onRotate);
  }

  return {
    get,
    reset,
    calibrate,
    enableTilt,
    disableTilt,
    tiltAvailable,
    get tiltEnabled() {
      return tiltEnabled;
    },
    get tiltActive() {
      return tiltActive;
    },
  };
}
