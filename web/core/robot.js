// Body, legs and gait. Units: metres, seconds, kilograms, newtons, radians. x = forward, y = left, z = up.
export const BODY = {
  mass: 0.56,            // kg, target from the parts list
  hipX: [0.046, 0, -0.046], hipY: 0.032, // hip positions, mirrored left and right
  coxa: 0.012,           // hip yaw axis to lift axis
  leg: 0.052,            // lift axis to foot (one rigid piece: these legs have two joints, not three)
  height: 0.035,         // lift axis above the ground while standing
  swing: 0.022,          // how high a foot lifts
  cycle: 1.0,            // seconds for one full step cycle
  maxYaw: 0.27,          // largest hip swing either side; more than this leaves too little balance
  servoTorque: 2.2 * 0.0980665 // N m. MG90S stall torque at 6 V (2.2 kg cm)
};
export const REACH = Math.sqrt(BODY.leg ** 2 - BODY.height ** 2) + BODY.coxa; // hip to foot, seen from above
export const HALF_TRACK = BODY.hipY + REACH;
export const MAX_SPEED = 4 * REACH * Math.sin(BODY.maxYaw) / BODY.cycle; // each half cycle moves the body one stride
export const MAX_TURN = MAX_SPEED / HALF_TRACK;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Legs 0..5 = front left, front right, middle left, middle right, rear left, rear right.
export const LEGS = [0, 1, 2, 3, 4, 5].map(i => ({ side: i % 2 ? -1 : 1, x: BODY.hipX[i >> 1], y: (i % 2 ? -1 : 1) * BODY.hipY, group: (i === 0 || i === 3 || i === 4) ? 0 : 1 }));

/** Joint angles for a foot that should be `fwd` ahead of its hip and `up` above the ground. */
export function legIK(fwd, up) {
  const s = (BODY.height - up) / BODY.leg; if (Math.abs(s) > 1) return null;
  const lift = Math.asin(s), r = BODY.coxa + BODY.leg * Math.cos(lift), k = fwd / r; if (Math.abs(k) > 1) return null;
  return { yaw: Math.asin(k), lift };
}
/** The foot position those angles give, in body coordinates. Used to check legIK. */
export function legFK(i, { yaw, lift }) {
  const L = LEGS[i], r = BODY.coxa + BODY.leg * Math.cos(lift);
  return { x: L.x + r * Math.sin(yaw), y: L.y + L.side * r * Math.cos(yaw), z: BODY.height - BODY.leg * Math.sin(lift) };
}
/** Tripod gait. phase 0..1, v in m/s, w in rad/s (positive = turn left). Three feet are always down. */
export function gait(phase, v, w) {
  return LEGS.map((L, i) => {
    const speed = clamp(v - w * L.side * HALF_TRACK, -MAX_SPEED, MAX_SPEED), stride = speed * BODY.cycle / 2;
    const p = (phase + L.group * 0.5) % 1, down = p < 0.5, k = down ? p * 2 : (p - 0.5) * 2;
    const moving = Math.abs(stride) > 1e-5, fwd = down ? stride * (0.5 - k) : stride * (k - 0.5), up = down || !moving ? 0 : BODY.swing * Math.sin(Math.PI * k);
    const joints = legIK(fwd, up); return { ...joints, down: down || !moving, foot: legFK(i, joints) };
  });
}
const edge = (p, a, b) => ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
/** Smallest distance from the centre of mass to the edge of the triangle of feet. Negative = it would tip. */
export function stability(feet, com = { x: 0, y: 0 }) {
  const c = feet.reduce((a, f) => ({ x: a.x + f.x / feet.length, y: a.y + f.y / feet.length }), { x: 0, y: 0 });
  const h = [...feet].sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x));
  return Math.min(...h.map((f, i) => edge(com, f, h[(i + 1) % h.length])));
}
/** Weight on each of three feet (newtons), from force and moment balance about the centre of mass. */
export function footLoads([a, b, c], mass = BODY.mass) {
  const d = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y), A = ((b.y - c.y) * -c.x + (c.x - b.x) * -c.y) / d, B = ((c.y - a.y) * -c.x + (a.x - c.x) * -c.y) / d;
  return [A, B, 1 - A - B].map(k => k * mass * 9.81);
}
/** Walks one cycle and reports the numbers that decide whether the design is workable. */
export function gaitReport(v = MAX_SPEED, w = 0, mass = BODY.mass) {
  let margin = Infinity, torque = 0, slip = 0;
  for (let s = 0; s < 200; s++) {
    const legs = gait(s / 200, v, w), group = [0, 1].map(g => legs.filter((_, i) => LEGS[i].group === g)).find(g => g.every(l => l.down)), feet = group.map(l => l.foot), ids = legs.map((l, i) => i).filter(i => group.includes(legs[i]));
    margin = Math.min(margin, stability(feet)); footLoads(feet, mass).forEach((F, k) => { torque = Math.max(torque, F * BODY.leg * Math.cos(group[k].lift)); slip = Math.max(slip, Math.abs(Math.abs(feet[k].y - LEGS[ids[k]].y) - REACH)); });
  }
  return { speed: v, margin, torque, torqueMargin: BODY.servoTorque / torque, slip };
}
