// Runs whole days quickly, for training and for comparing ways of deciding.
import { chargingSpot, footfall, light, sun, cells } from './world.js';
import { BATTERY_WH, LOAD, WALK_SPEED, harvest, decide } from './brain.js';
export const rng = s => () => { s |= 0; s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
export const STEP = 1 / 6; // hours

// Finding a spot is slow, so remember the answer for each start cell, hour and cloud level.
const memo = new Map(), FREE = cells.filter(c => c.free);
const spot = (c, h, cloud, mode) => { const H = Math.floor(h), q = Math.round(cloud * 4) / 4, k = `${c.i},${c.j},${H},${q},${mode}`; if (!memo.has(k)) memo.set(k, chargingSpot(c.x, c.y, H + 0.5, q, mode)); return memo.get(k); };
const STARTS = FREE.filter((_, i) => i % 37 === 0); // places the robot ends up after exploring

export class Days {
  constructor(seed, mode = 'quiet') { this.r = rng(seed); this.mode = mode; this.h = 6; this.day = 0; this.b = 0.5 + this.r() * 0.4; this.cell = STARTS[Math.floor(this.r() * STARTS.length)]; this.parked = false; this.cloud = this.r() ** 2; this.n = { explored: 0, disturbed: 0, opened: 0, flat: 0, in: 0, out: 0, walked: 0 }; }
  sense() { return { battery: this.b, light: sun(this.h).up * (1 - 0.75 * this.cloud), activity: footfall(this.h), hour: this.h, parked: this.parked }; }
  /** One ten-minute step. Returns the reward. */
  step(a) {
    const { h, cloud, n, r } = this; let use = 0, gain = 0, value = 0;
    if (a === 0) { this.parked = false; this.cell = STARTS[Math.floor(r() * STARTS.length)]; use = (LOAD.walk * 0.5 + LOAD.stream) * STEP; const see = sun(h).up > 0.1 ? 1 : 0.15; value = see; n.explored += see * STEP; n.walked += WALK_SPEED * 0.5 * STEP * 3600; }
    else if (a === 1) {
      let left = STEP; if (!this.parked) { const s = spot(this.cell, h, cloud, this.mode), hours = Math.min(STEP, s.length / WALK_SPEED / 3600); use += LOAD.walk * hours; left -= hours; n.walked += s.length; this.cell = s.cell; this.parked = true; }
      const L = light(this.cell.x, this.cell.y, h, cloud); n.opened += left; const visits = this.cell.seen * footfall(h) * 6 * left; let open = left; if (r() < 1 - Math.exp(-visits)) { n.disturbed++; open *= 0.5; value -= 0.4; } gain = harvest(L) * open; use += LOAD.idle * left;
    } else use = LOAD.rock * STEP;
    const was = this.b; this.b = Math.min(1, this.b + (gain - use) / BATTERY_WH); n.in += gain; n.out += use; let reward = value + (this.b - was) * 6;
    if (this.b <= 0.05) { n.flat++; reward -= 150; this.b = 0.25; } // someone has to come and fetch it
    this.h += STEP; if (this.h >= 24) { this.h -= 24; this.day++; } if (Math.floor(this.h * 6) % 18 === 0) this.cloud = Math.max(0, Math.min(1, this.cloud + (r() - 0.5) * 0.5)); return reward;
  }
}
/** Average results per day for a way of choosing actions. */
export function trial(choose, { days = 10, runs = 60, mode = 'quiet', seed = 900000 } = {}) {
  const t = { explored: 0, disturbed: 0, opened: 0, flat: 0, in: 0, out: 0, walked: 0 };
  for (let k = 0; k < runs; k++) { const D = new Days(seed + k, mode); while (D.day < days) D.step(choose(D.sense(), D)); for (const x in t) t[x] += D.n[x]; }
  for (const x in t) t[x] /= runs * days; return t;
}
/** The hand-written rule: rest in the dark, start charging below 30%, stop above 80%. */
export const RULE = ({ battery, light, parked }) => light < 0.15 ? 2 : battery < 0.3 || (parked && battery < 0.8) ? 1 : 0;
export const LEARNED = Q => s => decide(Q, s).action;
