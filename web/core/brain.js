// Energy use and decisions. The same rules run in the simulator, the training runs and (as brain.h) the firmware.
export const BATTERY_WH = 18.5;            // 2S Li-ion, 7.4 V, 2500 mAh
export const LOAD = { rock: 0.08, idle: 0.35, stream: 1.4, walk: 5.5 }; // watts, estimates to be measured on hardware
export const SOLAR_PEAK = 4 * 1.2, SOLAR_LOSS = 0.72; // four 1.2 W panels; angle, heat and charger losses
export const WALK_SPEED = 0.05;            // m/s, a relaxed pace below the top speed
export const ACTIONS = ['explore', 'charge', 'rest'];
export const harvest = light => SOLAR_PEAK * SOLAR_LOSS * light;

// What the robot can sense: battery 0..1, light 0..1, activity 0..1 (people nearby), hour 0..24, parked (already at its charging spot)
const bin = (v, edges) => edges.reduce((n, e) => n + (v >= e), 0);
export const EDGES = { battery: [0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.93], light: [0.15, 0.35, 0.6], activity: [0.15, 0.5], hour: [6, 10, 14, 18] };
export const STATES = 10 * 4 * 3 * 4 * 2;
/** Part of the day: 0 night, 1 morning, 2 midday, 3 afternoon. */
export const partOf = h => bin(h, EDGES.hour) % 4;
export const stateOf = ({ battery, light, activity, hour, parked }) => ((bin(battery, EDGES.battery) * 12 + bin(light, EDGES.light) * 3 + bin(activity, EDGES.activity)) * 4 + partOf(hour)) * 2 + (parked ? 1 : 0);
export const best = (Q, s) => { let k = 0; for (let a = 1; a < 3; a++) if (Q[s * 3 + a] > Q[s * 3 + k]) k = a; return k; };

export const LOW = 0.25, HOT = 60;
/** Safety rules come first, the learned table second. */
export function decide(Q, { battery, light, activity, hour = 12, parked = false, temp = 25 }) {
  if (temp >= HOT) return { action: 2, why: 'too hot' };
  // below the first light level the panels make less than the electronics use, so opening them loses energy
  if (battery < LOW) return light < EDGES.light[0] ? { action: 2, why: 'low battery, no sun' } : { action: 1, why: 'low battery' };
  return { action: best(Q, stateOf({ battery, light, activity, hour, parked })), why: 'learned' };
}
/** Camera and microphone are off whenever the shell is closed or the petals are out. */
export const mayStream = mode => mode === 'explore' || mode === 'manual';
export const PERSON_NEAR = 2.0, CLEAR_FOR = 60; // metres; seconds without people before opening again
