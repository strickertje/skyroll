// Units are metres, Y is up, the course runs toward -Z.
// Box `pos` is the centre, `size` is full extents, `rot` is Euler XYZ in radians.

const RAMP_DOWN = -Math.atan2(2, 8);
const RAMP_UP = Math.atan2(1, 6);

export const LEVEL = {
  name: 'Lantern Run',
  timeLimit: 60,
  ballRadius: 0.5,
  start: [0, 0.5, 1],
  startYaw: 0,
  killY: -14,
  boxes: [
    { kind: 'floor', pos: [0, -0.5, 0], size: [6, 1, 6], rot: [0, 0, 0] },
    { kind: 'floor', pos: [0, -0.5, -8], size: [3, 1, 10], rot: [0, 0, 0] },
    { kind: 'floor', pos: [0, -0.5, -17], size: [8, 1, 8], rot: [0, 0, 0] },
    { kind: 'bumper', pos: [0, 0.75, -17], size: [1.5, 1.5, 1.5], rot: [0, Math.PI / 4, 0] },
    {
      kind: 'ramp',
      pos: [0, -1 - 0.5 * Math.cos(RAMP_DOWN), -25 - 0.5 * Math.sin(RAMP_DOWN)],
      size: [4, 1, Math.hypot(8, 2)],
      rot: [RAMP_DOWN, 0, 0],
    },
    { kind: 'floor', pos: [0, -2.5, -32], size: [6, 1, 6], rot: [0, 0, 0] },
    { kind: 'floor', pos: [-8, -2.5, -32], size: [10, 1, 2.2], rot: [0, 0, 0] },
    { kind: 'floor', pos: [-16, -2.5, -32], size: [6, 1, 6], rot: [0, 0, 0] },
    {
      kind: 'bumper',
      pos: [-16, -1.4, -32],
      size: [1.2, 1.2, 1.2],
      rot: [0, 0, 0],
      move: { axis: [0, 0, 1], amp: 1.8, period: 3, phase: 0 },
    },
    { kind: 'floor', pos: [-16, -2.5, -39], size: [2.5, 1, 8], rot: [0, 0, 0] },
    { kind: 'floor', pos: [-16, -2.5, -45], size: [5, 1, 4], rot: [0, 0, 0] },
    {
      kind: 'ramp',
      pos: [-16, -1.5 - 0.5 * Math.cos(RAMP_UP), -50 - 0.5 * Math.sin(RAMP_UP)],
      size: [3.5, 1, Math.hypot(6, 1)],
      rot: [RAMP_UP, 0, 0],
    },
    { kind: 'floor', pos: [-16, -1.5, -57], size: [7, 1, 8], rot: [0, 0, 0] },
  ],
  gems: [
    { pos: [0.6, 0.9, -5] },
    { pos: [-0.6, 0.9, -7.5] },
    { pos: [0.6, 0.9, -10] },
    { pos: [-0.6, 0.9, -12.5] },
    { pos: [-2.5, 0.9, -17] },
    { pos: [2.5, 0.9, -17] },
    { pos: [0, -0.1, -25] },
    { pos: [-5, -1.1, -32] },
    { pos: [-8, -1.1, -32] },
    { pos: [-11, -1.1, -32] },
    { pos: [-16, -1.1, -37] },
    { pos: [-16, -1.1, -39.5] },
    { pos: [-16, -1.1, -42] },
    { pos: [-16, -0.1, -55] },
  ],
  goal: { pos: [-16, -0.5, -58.5], radius: 1.3 },
};

export function boxCenter(box, time) {
  const m = box.move;
  if (!m) return box.pos;
  const s = m.amp * Math.sin((2 * Math.PI * time) / m.period + m.phase);
  return [box.pos[0] + m.axis[0] * s, box.pos[1] + m.axis[1] * s, box.pos[2] + m.axis[2] * s];
}

export function boxVelocity(box, time) {
  const m = box.move;
  if (!m) return [0, 0, 0];
  const w = (2 * Math.PI) / m.period;
  const s = m.amp * w * Math.cos(w * time + m.phase);
  return [m.axis[0] * s, m.axis[1] * s, m.axis[2] * s];
}
