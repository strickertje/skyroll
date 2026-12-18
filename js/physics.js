import { boxCenter, boxVelocity } from './level.js';

const GRAVITY = 30;
const MAX_TILT = (22 * Math.PI) / 180;

// Full tilt gives 30*sin(22deg) = 11.2 m/s^2 along the floor; 11.2 = ROLL_DRAG*v + ROLL_FRICTION
// puts top speed near 13 m/s. IDLE_DRAG only acts as tilt goes to zero, so the ball stops in
// about 2 s from top speed without creating a tilt dead zone.
const ROLL_DRAG = 0.82;
const IDLE_DRAG = 1.2;
const ROLL_FRICTION = 0.6;
const SETTLE_DRAG = 6;

const RESTITUTION = 0.2;
// Below this impact speed contacts are fully inelastic, otherwise ramp joints and crests cause hops.
const BOUNCE_MIN_SPEED = 2.5;
const LAND_EVENT_MIN = 2.5;
const BUMP_EVENT_MIN = 1.5;

const BUMPER_KICK = 9;
const BUMPER_RESTITUTION = 1.1;

const GEM_RADIUS = 0.9;
const GOAL_VERTICAL_SQUASH = 0.5;
const MAX_SPEED = 60;
const SUBSTEP = 1 / 240;
const MAX_DT = 1 / 20;
const ITERATIONS = 4;

function rotationMatrix(rot) {
  const a = Math.cos(rot[0]);
  const b = Math.sin(rot[0]);
  const c = Math.cos(rot[1]);
  const d = Math.sin(rot[1]);
  const e = Math.cos(rot[2]);
  const f = Math.sin(rot[2]);
  return [
    c * e, -c * f, d,
    a * f + b * e * d, a * e - b * f * d, -b * c,
    b * f - a * e * d, b * e + a * f * d, a * c,
  ];
}

export function createWorld(level) {
  const radius = level.ballRadius;
  const boxes = level.boxes.map((box) => ({
    box,
    m: rotationMatrix(box.rot || [0, 0, 0]),
    hx: box.size[0] / 2,
    hy: box.size[1] / 2,
    hz: box.size[2] / 2,
    bumper: box.kind === 'bumper',
    moving: Boolean(box.move),
  }));

  const state = {
    pos: [0, 0, 0],
    vel: [0, 0, 0],
    quat: [0, 0, 0, 1],
    grounded: false,
    time: 0,
    gems: level.gems.map(() => false),
    status: 'playing',
    events: [],
  };

  const groundNormal = [0, 1, 0];
  const spin = [0, 0, 0];
  const contact = { nx: 0, ny: 0, nz: 0, depth: 0 };
  let landStrength = 0;
  let bumpStrength = 0;

  function reset() {
    state.pos[0] = level.start[0];
    state.pos[1] = level.start[1];
    state.pos[2] = level.start[2];
    state.vel[0] = state.vel[1] = state.vel[2] = 0;
    state.quat[0] = state.quat[1] = state.quat[2] = 0;
    state.quat[3] = 1;
    state.grounded = false;
    state.time = 0;
    for (let i = 0; i < state.gems.length; i++) state.gems[i] = false;
    state.status = 'playing';
    state.events.length = 0;
    groundNormal[0] = 0;
    groundNormal[1] = 1;
    groundNormal[2] = 0;
    spin[0] = spin[1] = spin[2] = 0;
    landStrength = 0;
    bumpStrength = 0;
  }

  function findContact(b, center) {
    const m = b.m;
    const dx = state.pos[0] - center[0];
    const dy = state.pos[1] - center[1];
    const dz = state.pos[2] - center[2];
    const lx = m[0] * dx + m[3] * dy + m[6] * dz;
    const ly = m[1] * dx + m[4] * dy + m[7] * dz;
    const lz = m[2] * dx + m[5] * dy + m[8] * dz;
    const qx = Math.max(-b.hx, Math.min(b.hx, lx));
    const qy = Math.max(-b.hy, Math.min(b.hy, ly));
    const qz = Math.max(-b.hz, Math.min(b.hz, lz));
    let nx = lx - qx;
    let ny = ly - qy;
    let nz = lz - qz;
    const distSq = nx * nx + ny * ny + nz * nz;
    if (distSq > radius * radius) return false;

    let depth;
    if (distSq > 1e-12) {
      const dist = Math.sqrt(distSq);
      nx /= dist;
      ny /= dist;
      nz /= dist;
      depth = radius - dist;
    } else {
      const px = b.hx - Math.abs(lx);
      const py = b.hy - Math.abs(ly);
      const pz = b.hz - Math.abs(lz);
      nx = ny = nz = 0;
      if (py <= px && py <= pz) {
        ny = ly < 0 ? -1 : 1;
        depth = py + radius;
      } else if (px <= pz) {
        nx = lx < 0 ? -1 : 1;
        depth = px + radius;
      } else {
        nz = lz < 0 ? -1 : 1;
        depth = pz + radius;
      }
    }
    contact.nx = m[0] * nx + m[1] * ny + m[2] * nz;
    contact.ny = m[3] * nx + m[4] * ny + m[5] * nz;
    contact.nz = m[6] * nx + m[7] * ny + m[8] * nz;
    contact.depth = depth;
    return true;
  }

  function collide(playing) {
    const pos = state.pos;
    const vel = state.vel;
    let grounded = false;
    let bestY = 0.5;

    for (let iter = 0; iter < ITERATIONS; iter++) {
      let any = false;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        const center = b.moving ? boxCenter(b.box, state.time) : b.box.pos;
        if (!findContact(b, center)) continue;
        any = true;
        const { nx, ny, nz, depth } = contact;
        pos[0] += nx * depth;
        pos[1] += ny * depth;
        pos[2] += nz * depth;

        let vn = vel[0] * nx + vel[1] * ny + vel[2] * nz;
        if (b.moving && playing) {
          const bv = boxVelocity(b.box, state.time);
          vn -= bv[0] * nx + bv[1] * ny + bv[2] * nz;
        }

        if (b.bumper) {
          if (vn < 0.01) {
            const out = Math.max(BUMPER_KICK, -vn * BUMPER_RESTITUTION);
            const dv = out - vn;
            vel[0] += nx * dv;
            vel[1] += ny * dv;
            vel[2] += nz * dv;
            if (out > bumpStrength) bumpStrength = out;
          }
          continue;
        }

        if (vn < 0) {
          const impact = -vn;
          const e = impact > BOUNCE_MIN_SPEED ? RESTITUTION : 0;
          const dv = (1 + e) * impact;
          vel[0] += nx * dv;
          vel[1] += ny * dv;
          vel[2] += nz * dv;
          if (ny > 0.5) {
            if (impact > LAND_EVENT_MIN && impact > landStrength) landStrength = impact;
          } else if (impact > BUMP_EVENT_MIN && impact > bumpStrength) {
            bumpStrength = impact;
          }
        }
        if (ny > bestY) {
          bestY = ny;
          grounded = true;
          groundNormal[0] = nx;
          groundNormal[1] = ny;
          groundNormal[2] = nz;
        }
      }
      if (!any) break;
    }
    state.grounded = grounded;
  }

  function integrateSpin(h) {
    if (state.grounded) {
      const v = state.vel;
      const n = groundNormal;
      spin[0] = (n[1] * v[2] - n[2] * v[1]) / radius;
      spin[1] = (n[2] * v[0] - n[0] * v[2]) / radius;
      spin[2] = (n[0] * v[1] - n[1] * v[0]) / radius;
    }
    const w = Math.hypot(spin[0], spin[1], spin[2]);
    if (w < 1e-6) return;
    const half = (w * h) / 2;
    const s = Math.sin(half) / w;
    const ax = spin[0] * s;
    const ay = spin[1] * s;
    const az = spin[2] * s;
    const aw = Math.cos(half);
    const q = state.quat;
    const bx = q[0];
    const by = q[1];
    const bz = q[2];
    const bw = q[3];
    let x = aw * bx + ax * bw + ay * bz - az * by;
    let y = aw * by - ax * bz + ay * bw + az * bx;
    let z = aw * bz + ax * by - ay * bx + az * bw;
    let ww = aw * bw - ax * bx - ay * by - az * bz;
    const len = Math.hypot(x, y, z, ww) || 1;
    q[0] = x / len;
    q[1] = y / len;
    q[2] = z / len;
    q[3] = ww / len;
  }

  function checkOutcome() {
    const pos = state.pos;
    for (let i = 0; i < level.gems.length; i++) {
      if (state.gems[i]) continue;
      const g = level.gems[i].pos;
      const dx = pos[0] - g[0];
      const dy = pos[1] - g[1];
      const dz = pos[2] - g[2];
      if (dx * dx + dy * dy + dz * dz < GEM_RADIUS * GEM_RADIUS) {
        state.gems[i] = true;
        state.events.push({ type: 'gem', index: i });
      }
    }

    const goal = level.goal;
    const gx = pos[0] - goal.pos[0];
    const gy = (pos[1] - goal.pos[1]) * GOAL_VERTICAL_SQUASH;
    const gz = pos[2] - goal.pos[2];
    if (gx * gx + gy * gy + gz * gz < goal.radius * goal.radius) {
      state.status = 'goal';
      state.events.push({ type: 'goal' });
    } else if (pos[1] < level.killY) {
      state.status = 'fell';
      state.events.push({ type: 'fall' });
    } else if (state.time >= level.timeLimit) {
      state.time = level.timeLimit;
      state.status = 'timeup';
      state.events.push({ type: 'timeup' });
    }
  }

  function substep(h, tiltX, tiltZ) {
    const playing = state.status === 'playing';
    const vel = state.vel;
    const pos = state.pos;

    let tx = playing ? tiltX : 0;
    let tz = playing ? tiltZ : 0;
    let mag = Math.hypot(tx, tz);
    if (mag > 1) {
      tx /= mag;
      tz /= mag;
      mag = 1;
    }
    if (mag > 1e-6) {
      const angle = mag * MAX_TILT;
      const horizontal = (GRAVITY * Math.sin(angle)) / mag;
      vel[0] += tx * horizontal * h;
      vel[1] -= GRAVITY * Math.cos(angle) * h;
      vel[2] += tz * horizontal * h;
    } else {
      vel[1] -= GRAVITY * h;
    }

    if (state.grounded) {
      const n = groundNormal;
      const vn = vel[0] * n[0] + vel[1] * n[1] + vel[2] * n[2];
      const sx = vel[0] - vn * n[0];
      const sy = vel[1] - vn * n[1];
      const sz = vel[2] - vn * n[2];
      const speed = Math.hypot(sx, sy, sz);
      if (speed > 0) {
        const settling = state.status === 'goal' || state.status === 'timeup';
        const idle = 1 - mag;
        const k = settling ? SETTLE_DRAG : ROLL_DRAG + IDLE_DRAG * idle * idle;
        const next = Math.max(0, speed * Math.exp(-k * h) - ROLL_FRICTION * h);
        const scale = next / speed;
        vel[0] = sx * scale + vn * n[0];
        vel[1] = sy * scale + vn * n[1];
        vel[2] = sz * scale + vn * n[2];
      }
    }

    const total = Math.hypot(vel[0], vel[1], vel[2]);
    if (total > MAX_SPEED) {
      const scale = MAX_SPEED / total;
      vel[0] *= scale;
      vel[1] *= scale;
      vel[2] *= scale;
    }

    pos[0] += vel[0] * h;
    pos[1] += vel[1] * h;
    pos[2] += vel[2] * h;
    if (playing) state.time += h;

    collide(playing);
    integrateSpin(h);
    if (playing) checkOutcome();
  }

  function step(dt, tilt) {
    if (!(dt > 0)) return;
    const clamped = Math.min(dt, MAX_DT);
    const count = Math.max(1, Math.ceil(clamped / SUBSTEP - 1e-9));
    const h = clamped / count;
    const tiltX = tilt && Number.isFinite(tilt.x) ? tilt.x : 0;
    const tiltZ = tilt && Number.isFinite(tilt.z) ? tilt.z : 0;
    for (let i = 0; i < count; i++) substep(h, tiltX, tiltZ);

    if (bumpStrength > 0) state.events.push({ type: 'bump', strength: bumpStrength });
    if (landStrength > 0) state.events.push({ type: 'land', strength: landStrength });
    bumpStrength = 0;
    landStrength = 0;
  }

  reset();
  return { level, state, reset, step };
}
