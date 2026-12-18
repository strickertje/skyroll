import assert from 'node:assert/strict';
import { LEVEL } from '../js/level.js';
import { createWorld } from '../js/physics.js';

const DT = 1 / 120;
const NO_TILT = { x: 0, z: 0 };
const results = [];

function test(name, fn) {
  try {
    const note = fn();
    results.push({ name, ok: true, note });
  } catch (error) {
    results.push({ name, ok: false, note: error.message });
  }
}

function run(world, seconds, tilt, onStep, dt = DT) {
  const events = [];
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    world.step(dt, typeof tilt === 'function' ? tilt(world.state) : tilt);
    events.push(...world.state.events.splice(0));
    if (onStep && onStep(world.state, events) === false) break;
  }
  return events;
}

function place(world, pos, vel = [0, 0, 0]) {
  world.reset();
  world.state.pos.splice(0, 3, ...pos);
  world.state.vel.splice(0, 3, ...vel);
}

function flatLevel(boxes, extra = {}) {
  return {
    timeLimit: 600,
    ballRadius: 0.5,
    start: [0, 0.5, 0],
    killY: -14,
    boxes,
    gems: [],
    goal: { pos: [0, -500, 0], radius: 1 },
    ...extra,
  };
}

const count = (events, type) => events.filter((e) => e.type === type).length;

test('rests on the start pad for 3 s', () => {
  const world = createWorld(LEVEL);
  const events = run(world, 3, NO_TILT, (s) => {
    assert.ok(Math.abs(s.pos[1] - LEVEL.start[1]) < 1e-6, `sinking or hopping: y=${s.pos[1]}`);
  });
  const s = world.state;
  assert.ok(Math.abs(s.pos[0] - LEVEL.start[0]) < 1e-9 && Math.abs(s.pos[2] - LEVEL.start[2]) < 1e-9, 'drifted');
  assert.ok(Math.hypot(...s.vel) < 1e-9, 'still moving');
  assert.equal(s.grounded, true);
  assert.equal(s.status, 'playing');
  assert.ok(Math.abs(s.time - 3) < 1e-6);
  assert.equal(events.length, 0);
});

test('reset restores the start state', () => {
  const world = createWorld(LEVEL);
  const { state } = world;
  run(world, 2.5, { x: 0, z: -1 });
  assert.ok(state.gems.some(Boolean));
  world.reset();
  assert.equal(world.state, state);
  assert.deepEqual(state.pos, LEVEL.start);
  assert.deepEqual(state.vel, [0, 0, 0]);
  assert.deepEqual(state.quat, [0, 0, 0, 1]);
  assert.equal(state.time, 0);
  assert.equal(state.status, 'playing');
  assert.ok(state.gems.every((g) => g === false));
  assert.equal(state.gems.length, LEVEL.gems.length);
  assert.equal(state.events.length, 0);
});

test('sideways tilt falls and emits fall exactly once', () => {
  const world = createWorld(LEVEL);
  let fellAt = null;
  const events = run(world, 12, { x: 1, z: 0 }, (s) => {
    if (s.status === 'fell' && fellAt === null) fellAt = { time: s.time, y: s.pos[1] };
  });
  assert.equal(world.state.status, 'fell');
  assert.equal(count(events, 'fall'), 1);
  assert.equal(count(events, 'goal') + count(events, 'timeup'), 0);
  assert.equal(world.state.time, fellAt.time, 'time must freeze after falling');
  assert.ok(world.state.pos[1] < fellAt.y - 5, 'ball must keep falling');
  assert.ok(world.state.pos[0] > 3);
  return `fell after ${fellAt.time.toFixed(2)} s`;
});

test('tilt magnitude is clamped to 1', () => {
  const a = createWorld(LEVEL);
  const b = createWorld(LEVEL);
  run(a, 0.5, { x: 0, z: -1 });
  run(b, 0.5, { x: 0, z: -5 });
  assert.ok(Math.abs(a.state.vel[2] - b.state.vel[2]) < 1e-9);
  const c = createWorld(LEVEL);
  run(c, 0.3, { x: 1, z: 1 });
  const speed = Math.hypot(c.state.vel[0], c.state.vel[2]);
  const d = createWorld(LEVEL);
  run(d, 0.3, { x: 1, z: 0 });
  assert.ok(Math.abs(speed - d.state.vel[0]) < 1e-6);
  assert.ok(c.state.vel[0] > 0 && c.state.vel[2] > 0, 'tilt must push toward +X and +Z');
});

test('flat ground: top speed 12-14 m/s and stops within 2.5 s', () => {
  const world = createWorld(flatLevel([{ kind: 'floor', pos: [0, -0.5, 0], size: [20, 1, 2000], rot: [0, 0, 0] }]));
  run(world, 10, { x: 0, z: -1 });
  const top = -world.state.vel[2];
  assert.ok(top > 12 && top < 14, `top speed ${top}`);
  let stopTime = null;
  let t = 0;
  run(world, 4, NO_TILT, (s) => {
    t += DT;
    if (stopTime === null && Math.hypot(...s.vel) < 1e-6) stopTime = t;
  });
  assert.ok(stopTime !== null && stopTime < 2.5, `stop time ${stopTime}`);
  const q = world.state.quat;
  assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-9, 'quat not normalised');
  assert.ok(Math.abs(q[3]) < 0.9999, 'ball did not spin');
  return `top ${top.toFixed(2)} m/s, stop ${stopTime.toFixed(2)} s`;
});

test('no ghost bump at a seam between coplanar boxes', () => {
  const split = createWorld(
    flatLevel([
      { kind: 'floor', pos: [0, -0.5, 0], size: [6, 1, 10], rot: [0, 0, 0] },
      { kind: 'floor', pos: [0, -0.5, -10], size: [3, 1, 10], rot: [0, 0, 0] },
      { kind: 'floor', pos: [0, -0.5, -20], size: [8, 1, 10], rot: [0, 0, 0] },
    ]),
  );
  const single = createWorld(flatLevel([{ kind: 'floor', pos: [0, -0.5, -10], size: [8, 1, 30], rot: [0, 0, 0] }]));
  for (const world of [split, single]) place(world, [0.3, 0.5, 3], [0, 0, -10]);
  let maxVy = 0;
  let maxDy = 0;
  let groundedAll = true;
  const events = [];
  const forward = { x: 0, z: -1 };
  for (let i = 0; i < 240; i++) {
    split.step(DT, forward);
    single.step(DT, forward);
    events.push(...split.state.events.splice(0));
    maxVy = Math.max(maxVy, Math.abs(split.state.vel[1]));
    maxDy = Math.max(maxDy, Math.abs(split.state.pos[1] - 0.5));
    groundedAll = groundedAll && split.state.grounded;
    assert.ok(Math.abs(split.state.vel[2] - single.state.vel[2]) < 1e-6, `speed lost at z=${split.state.pos[2]}`);
  }
  assert.ok(split.state.pos[2] < -16, 'did not cross both seams');
  assert.ok(maxVy < 1e-3, `vy changed: ${maxVy}`);
  assert.ok(maxDy < 1e-4, `height changed: ${maxDy}`);
  assert.ok(groundedAll);
  assert.equal(events.length, 0);

  const world = createWorld(LEVEL);
  place(world, [0, 0.5, -1], [0, 0, -10]);
  let before = null;
  let after = null;
  let levelVy = 0;
  run(world, 0.6, forward, (s) => {
    levelVy = Math.max(levelVy, Math.abs(s.vel[1]));
    if (s.pos[2] > -2.9) before = -s.vel[2];
    if (after === null && s.pos[2] < -3.1) after = -s.vel[2];
  });
  assert.ok(levelVy < 1e-3, `vy changed on the real level: ${levelVy}`);
  assert.ok(after !== null && after >= before, `speed lost over the start/bridge seam: ${before} -> ${after}`);
});

test('straight forward collects the bridge gems, then the bumper throws the ball back', () => {
  const world = createWorld(LEVEL);
  let bumpAt = null;
  let approach = 0;
  const events = run(world, 6, { x: 0, z: -1 }, (s, all) => {
    if (bumpAt === null) {
      if (all.some((e) => e.type === 'bump')) bumpAt = { z: s.pos[2], vz: s.vel[2], time: s.time };
      else approach = s.vel[2];
    }
    return bumpAt === null;
  });
  const gems = events.filter((e) => e.type === 'gem').map((e) => e.index);
  assert.deepEqual(gems, [0, 1, 2, 3]);
  assert.deepEqual(world.state.gems.slice(0, 5), [true, true, true, true, false]);
  assert.ok(bumpAt, 'no bump event');
  assert.ok(bumpAt.z < -13 && bumpAt.z > -17, `bump at z=${bumpAt.z}`);
  assert.ok(approach < -5, `approach ${approach}`);
  assert.ok(bumpAt.vz >= 8, `not thrown back: vz=${bumpAt.vz}`);
  assert.ok(events.find((e) => e.type === 'bump').strength >= 8);
  assert.equal(world.state.status, 'playing');
  assert.ok(Math.abs(world.state.pos[0]) < 1e-6, 'drifted sideways');
});

test('bumper reverses the approach velocity', () => {
  const level = flatLevel([
    { kind: 'floor', pos: [0, -0.5, 0], size: [40, 1, 40], rot: [0, 0, 0] },
    { kind: 'bumper', pos: [6, 0.75, 0], size: [1.5, 1.5, 1.5], rot: [0, 0, 0] },
  ]);
  for (const speed of [2, 5, 12]) {
    const world = createWorld(level);
    place(world, [4.4, 0.5, 0.2], [speed, 0, 0]);
    let hit = null;
    const events = run(world, 6, NO_TILT, (s, all) => {
      if (all.length) hit = [...s.vel];
      return hit === null;
    });
    assert.equal(count(events, 'bump'), 1, `speed ${speed}: expected one bump`);
    assert.ok(hit[0] <= -8, `speed ${speed}: outgoing vx=${hit[0]}`);
    assert.ok(Math.abs(hit[1]) < 1e-6 && Math.abs(hit[2]) < 1e-6);
    assert.ok(world.state.pos[0] <= 6 - 0.75 - 0.5 + 1e-6, 'ball left inside the bumper');
  }
});

test('moving bumper knocks a resting ball away', () => {
  const world = createWorld(LEVEL);
  place(world, [-16, -1.5, -30.6]);
  const events = run(world, 3, NO_TILT, (s, all) => !all.some((e) => e.type === 'bump'));
  assert.equal(count(events, 'bump'), 1);
  assert.ok(world.state.vel[2] >= 8, `vz=${world.state.vel[2]}`);
});

test('rolls down the first ramp without bouncing', () => {
  const world = createWorld(LEVEL);
  place(world, [0, 0.5, -19.5], [0, 0, -6]);
  const normal = [0, 8 / Math.hypot(8, 2), -2 / Math.hypot(8, 2)];
  let maxGap = 0;
  const events = run(world, 3, { x: 0, z: -0.3 }, (s) => {
    if (s.pos[2] < -21.2 && s.pos[2] > -28.8) {
      const gap = (s.pos[1] + 1) * normal[1] + (s.pos[2] + 25) * normal[2] - 0.5;
      maxGap = Math.max(maxGap, gap);
    }
    return s.pos[2] > -31;
  });
  assert.ok(world.state.pos[2] <= -31, 'never reached the lower pad');
  assert.ok(Math.abs(world.state.pos[1] + 1.5) < 0.02, `not resting on the lower pad: y=${world.state.pos[1]}`);
  assert.ok(maxGap < 0.08, `left the ramp surface by ${maxGap}`);
  assert.equal(count(events, 'bump'), 0);
  assert.ok(events.filter((e) => e.type === 'land').every((e) => e.strength < 4));
  assert.ok(world.state.gems[6], 'ramp gem not collected');
  return `max gap ${maxGap.toFixed(3)} m`;
});

test('climbs the final ramp from a short run-up', () => {
  const world = createWorld(LEVEL);
  place(world, [-16, -1.5, -44.5]);
  run(world, 6, { x: 0, z: -1 }, (s) => s.pos[2] > -54);
  const s = world.state;
  assert.ok(s.pos[2] <= -54, `stalled at z=${s.pos[2]}`);
  assert.ok(Math.abs(s.pos[1] + 0.5) < 0.1, `not on the top pad: y=${s.pos[1]}`);

  place(world, [-16, -1.5 + 0.2, -48.3]);
  run(world, 0.5, NO_TILT);
  const startZ = world.state.pos[2];
  run(world, 4, { x: 0, z: -1 }, (st) => st.pos[2] > -54);
  assert.ok(world.state.pos[2] <= -54, `cannot climb from rest on the ramp (from z=${startZ})`);
});

test('goal: emitted once, time freezes, ball settles', () => {
  const world = createWorld(LEVEL);
  place(world, [-16, -0.5, -54.5]);
  const events = run(world, 6, { x: 0, z: -1 });
  const s = world.state;
  assert.equal(s.status, 'goal');
  assert.equal(count(events, 'goal'), 1);
  assert.equal(count(events, 'fall') + count(events, 'timeup'), 0);
  assert.ok(s.time < 2, `time kept running: ${s.time}`);
  assert.ok(Math.hypot(...s.vel) < 1e-6, 'did not settle');
  assert.ok(s.pos[2] > -61 && Math.abs(s.pos[1] + 0.5) < 1e-6, 'rolled off after the goal');
  assert.ok(events.some((e) => e.type === 'gem' && e.index === 13));
});

test('timeup: emitted once at the time limit', () => {
  const world = createWorld(LEVEL);
  const events = run(world, LEVEL.timeLimit + 3, NO_TILT);
  assert.equal(world.state.status, 'timeup');
  assert.equal(count(events, 'timeup'), 1);
  assert.equal(world.state.time, LEVEL.timeLimit);
  run(world, 1, { x: 1, z: 0 });
  assert.ok(Math.hypot(...world.state.vel) < 1e-6, 'tilt must be ignored after timeup');
});

test('robust at dt = 1/30', () => {
  const coarse = createWorld(LEVEL);
  const fine = createWorld(LEVEL);
  run(coarse, 1.5, { x: 0, z: -1 }, null, 1 / 30);
  run(fine, 1.5, { x: 0, z: -1 });
  assert.ok(Math.abs(coarse.state.pos[2] - fine.state.pos[2]) < 0.05, 'coarse and fine steps diverge');
  assert.ok(Math.abs(coarse.state.pos[1] - 0.5) < 1e-6);

  const drop = createWorld(LEVEL);
  place(drop, [0, 12, 0]);
  const events = run(drop, 4, NO_TILT, (s) => assert.ok(s.pos[1] > 0.49, `tunnelled: y=${s.pos[1]}`), 1 / 30);
  assert.ok(count(events, 'land') >= 1);
  assert.ok(Math.abs(drop.state.pos[1] - 0.5) < 1e-6 && drop.state.grounded);
});

const WAYPOINTS = [
  { x: 0, z: -3.5, v: 8 },
  { x: 0, z: -11.5, v: 9, arrive: 6 },
  { x: 2.7, z: -15, v: 6 },
  { x: 2.7, z: -18.8, v: 6 },
  { x: 0, z: -22, v: 6, arrive: 5 },
  { x: 0, z: -29.5, v: 6, arrive: 5 },
  { x: -1.5, z: -32, v: 5, arrive: 4 },
  { x: -12.6, z: -32, v: 8, arrive: 4 },
  { x: -14, z: -33.7, v: 4 },
  { x: -15.3, z: -35.5, v: 4 },
  { x: -16, z: -37, v: 5 },
  { x: -16, z: -45, v: 8 },
  { x: -16, z: -53.5, v: 8, arrive: 6 },
  { x: -16, z: -58.5, v: 6, arrive: 2 },
];

function autopilot(world, waypoints) {
  const s = world.state;
  let index = 0;
  let from = { x: s.pos[0], z: s.pos[2] };
  const events = [];
  const maxSteps = Math.ceil((world.level.timeLimit + 1) / DT);
  for (let i = 0; i < maxSteps && s.status === 'playing'; i++) {
    let target = waypoints[index];
    while (index < waypoints.length - 1 && Math.hypot(target.x - s.pos[0], target.z - s.pos[2]) < 0.6) {
      from = target;
      target = waypoints[++index];
    }
    const segX = target.x - from.x;
    const segZ = target.z - from.z;
    const segLen = Math.hypot(segX, segZ) || 1;
    const dirX = segX / segLen;
    const dirZ = segZ / segLen;
    const toX = target.x - s.pos[0];
    const toZ = target.z - s.pos[2];
    const remaining = toX * dirX + toZ * dirZ;
    const crossX = toX - remaining * dirX;
    const crossZ = toZ - remaining * dirZ;
    const arrive = target.arrive ?? target.v;
    const along = Math.sign(remaining) * Math.min(target.v, Math.sqrt(arrive * arrive + 2 * 5 * Math.abs(remaining)));
    const wantX = dirX * along + crossX * 3;
    const wantZ = dirZ * along + crossZ * 3;
    const tilt = { x: (wantX - s.vel[0]) * 0.5, z: (wantZ - s.vel[2]) * 0.5 };
    const mag = Math.hypot(tilt.x, tilt.z);
    if (mag > 1) {
      tilt.x /= mag;
      tilt.z /= mag;
    }
    world.step(DT, tilt);
    events.push(...s.events.splice(0));
  }
  return { events, waypoint: index };
}

test('autopilot finishes the course inside the time limit', () => {
  const world = createWorld(LEVEL);
  const { events, waypoint } = autopilot(world, WAYPOINTS);
  const s = world.state;
  const where = `status=${s.status} t=${s.time.toFixed(2)} waypoint=${waypoint} pos=[${s.pos.map((n) => n.toFixed(2))}]`;
  assert.equal(s.status, 'goal', where);
  assert.ok(s.time < LEVEL.timeLimit, where);
  assert.equal(count(events, 'goal'), 1);
  assert.equal(count(events, 'fall'), 0);
  return `finished in ${s.time.toFixed(2)} s, ${s.gems.filter(Boolean).length}/${s.gems.length} gems, ${count(events, 'bump')} bumps`;
});

let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.note ? ` - ${r.note}` : ''}`);
}
console.log(`${results.length - failed}/${results.length} passed`);
if (failed) process.exit(1);
