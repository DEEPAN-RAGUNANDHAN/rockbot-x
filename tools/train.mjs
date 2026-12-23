// Learns the decision table from simulated days, compares it with simpler choices on days it never saw, and writes the results.
import { writeFileSync } from 'node:fs';
import { Days, trial, RULE, LEARNED, rng } from '../web/core/days.js';
import { STATES, ACTIONS, EDGES, LOW, HOT, stateOf, decide, best } from '../web/core/brain.js';
import { gaitReport, MAX_SPEED, MAX_TURN, BODY } from '../web/core/robot.js';
const Q = new Float64Array(STATES * 3), seen = new Uint32Array(STATES * 3), pay = new Float64Array(STATES * 3), next = Array.from({ length: STATES * 3 }, () => new Map()), r = rng(7), curve = [], GAMMA = 0.995;
// Model-based reinforcement learning: try things in simulated days, keep counts of what followed, plan on those counts, repeat.
const ROUNDS = 6, EPISODES = 700; let choose = s => RULE(s), top;
for (let round = 0; round < ROUNDS; round++) {
  for (let e = 0; e < EPISODES; e++) { const D = new Days(round * EPISODES + e); let s = D.sense(), hold = 0, held = 0;
    while (D.day < 4) { const safe = decide(Q, s); let a = safe.why === 'learned' ? choose(s) : safe.action; if (safe.why === 'learned') { if (hold > 0) { a = held; hold--; } else if (r() < 0.08) { a = held = Math.floor(r() * 3); hold = Math.floor(r() * 6); } }
      const k = stateOf(s) * 3 + a, R = D.step(a), t = D.sense(), T = stateOf(t); seen[k]++; pay[k] += R; next[k].set(T, (next[k].get(T) || 0) + 1); s = t; } }
  for (let sweep = 0; sweep < 1500; sweep++) { let change = 0; for (let k = 0; k < STATES * 3; k++) { if (seen[k] < 15) { Q[k] = -1e6; continue; } let v = 0; for (const [T, n] of next[k]) { const m = Math.max(Q[T * 3], Q[T * 3 + 1], Q[T * 3 + 2]); v += n * (m < -1e5 ? 0 : m); } v = (pay[k] + GAMMA * v) / seen[k]; change = Math.max(change, Math.abs(v - Q[k])); Q[k] = v; } if (change < 0.001) break; }
  const known = s => Q[stateOf(s) * 3 + best(Q, stateOf(s))] > -1e5; choose = s => known(s) ? best(Q, stateOf(s)) : RULE(s);
  const check = trial(s => { const d = decide(Q, s); return d.why === 'learned' ? choose(s) : d.action; }, { runs: 40, seed: 500000 }), score = check.explored - 10 * check.flat; // validation days, separate from the test days
  if (!top || score > top.score) top = { score, round: round + 1, Q: Q.slice() };
  curve.push({ round: round + 1, score, ...check });
}
Q.set(top.Q);
for (let k = 0; k < STATES * 3; k++) if (Q[k] < -1e5) Q[k] = -999;
// situations training never reached use the hand-written rule instead of an empty row
const mid = (edges, i, top) => i === 0 ? edges[0] / 2 : i === edges.length ? (edges.at(-1) + top) / 2 : (edges[i - 1] + edges[i]) / 2, never = [];
for (let s = 0; s < STATES; s++) if (Math.max(Q[s * 3], Q[s * 3 + 1], Q[s * 3 + 2]) < -900) { never.push(s); const b = Math.floor(s / 96), l = Math.floor(s / 24) % 4; Q[s * 3] = Q[s * 3 + 1] = Q[s * 3 + 2] = 0; Q[s * 3 + RULE({ battery: mid(EDGES.battery, b, 1), light: mid(EDGES.light, l, 1), parked: s % 2 })] = 1; }
const q = [...Q].map(v => +v.toFixed(3)), random = () => { const g = rng(5); return () => Math.floor(g() * 3); };
const results = {
  note: 'Averages per simulated day over 60 runs of 10 days each. The test days use random seeds that training never saw.',
  policies: { random: trial(random()), rule: trial(RULE), learned: trial(LEARNED(q)) },
  spots: { nearest: trial(LEARNED(q), { mode: 'nearest' }), quiet: trial(LEARNED(q)) },
  gait: { ...gaitReport(), maxTurn: MAX_TURN, mass: BODY.mass, turning: gaitReport(0, MAX_TURN) }, states: STATES, keptRound: top.round, unvisited: never.length
};
writeFileSync(new URL('../web/core/policy.js', import.meta.url), `// Made by tools/train.mjs. Rows are states, columns are ${ACTIONS.join(', ')}.\nexport const POLICY = ${JSON.stringify(q)};\n`);
const f = a => a.map(v => v + 'f').join(', ');
writeFileSync(new URL('../firmware/include/policy.h', import.meta.url), `// Made by tools/train.mjs. Do not edit by hand.\n#pragma once\nconstexpr float BATTERY_EDGES[] = {${f(EDGES.battery)}};\nconstexpr float LIGHT_EDGES[] = {${f(EDGES.light)}};\nconstexpr float ACTIVITY_EDGES[] = {${f(EDGES.activity)}};\nconstexpr float HOUR_EDGES[] = {${f(EDGES.hour.map(v => v + ".0"))}};\nconstexpr float LOW_BATTERY = ${LOW}f, HOT_C = ${HOT}.0f;\nconstexpr float POLICY[${STATES}][3] = {\n${Array.from({ length: STATES }, (_, s) => `  {${q.slice(s * 3, s * 3 + 3).map(v => v.toFixed(3) + 'f').join(', ')}}`).join(',\n')}\n};\n`);
const g = rng(42), cases = Array.from({ length: 400 }, () => { const s = { battery: +g().toFixed(3), light: +g().toFixed(3), activity: +g().toFixed(3), hour: +(g() * 24).toFixed(2), parked: g() < 0.5, temp: Math.round(15 + g() * 55) }; return `${s.battery} ${s.light} ${s.activity} ${s.hour} ${+s.parked} ${s.temp} ${decide(q, s).action}`; });
writeFileSync(new URL('../firmware/test_host/cases.txt', import.meta.url), cases.join('\n') + '\n');
writeFileSync(new URL('../docs/results.json', import.meta.url), JSON.stringify({ ...results, curve }, (k, v) => typeof v === 'number' ? +v.toFixed(4) : v, 1));
console.log(JSON.stringify(results, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v, 1));
