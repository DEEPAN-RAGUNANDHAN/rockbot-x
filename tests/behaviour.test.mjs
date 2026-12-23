import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STATES, decide, harvest, mayStream } from '../web/core/brain.js';
import { RULE, LEARNED, trial } from '../web/core/days.js';
import { POLICY } from '../web/core/policy.js';
import { N, blocked, cells, chargingSpot, crowd, light, sun } from '../web/core/world.js';
const day = { battery: 0.8, light: 0.8, activity: 0.1, hour: 11 };

test('the camera and microphone are only allowed while exploring or being driven', () => { for (const m of ['rock', 'charge', 'seek', undefined]) assert.equal(mayStream(m), false); assert.ok(mayStream('explore') && mayStream('manual')); });
test('safety rules win over the learned table', () => {
  const wild = Array(STATES * 3).fill(0).map((_, i) => i % 3 === 0 ? 99 : 0); // a table that always wants to explore
  assert.equal(decide(wild, { ...day, battery: 0.1 }).action, 1); assert.equal(decide(wild, { ...day, battery: 0.1, light: 0 }).action, 2); assert.equal(decide(wild, { ...day, temp: 70 }).action, 2); assert.equal(decide(wild, day).action, 0);
});
test('the learned table is complete', () => { assert.equal(POLICY.length, STATES * 3); assert.ok(POLICY.every(Number.isFinite)); });
test('the sun rises, sets and gives no power at night', () => { assert.equal(sun(2).up, 0); assert.equal(harvest(light(8, 8, 23)), 0); assert.ok(sun(12).up > sun(8).up); });
test('the chosen spot is sunny, much quieter than the nearest one, and reachable', () => {
  let quiet = 0, nearest = 0, n = 0; for (const h of [9, 11, 13, 15]) for (const [x, y] of [[8.2, 8.2], [5.2, 7.2], [11.8, 3.2], [7.8, 14.2]]) {
    const q = chargingSpot(x, y, h), a = chargingSpot(x, y, h, 0, 'nearest'); quiet += q.cell.seen + crowd(q.cell.x, q.cell.y, 13); nearest += a.cell.seen + crowd(a.cell.x, a.cell.y, 13); n++;
    assert.ok(light(q.cell.x, q.cell.y, h) > 0.15, `no sun at ${h}`); assert.ok(q.path.every(c => c.free && !blocked(c.x, c.y)), 'path goes through something'); for (let i = 1; i < q.path.length; i++) assert.ok(Math.hypot(q.path[i].x - q.path[i - 1].x, q.path[i].y - q.path[i - 1].y) < 0.75, 'path jumps'); }
  assert.ok(quiet < nearest / 3, `quiet ${quiet / n}, nearest ${nearest / n}`);
});
test('the grid covers the courtyard', () => { assert.equal(cells.length, N * N); assert.ok(cells.filter(c => c.free).length > N * N / 2); });
test('on unseen days the learned table explores more than the simple rule and never runs flat', () => {
  const o = { days: 5, runs: 12, seed: 5550000 }, a = trial(LEARNED(POLICY), o), b = trial(RULE, o); assert.ok(a.explored > b.explored, `${a.explored} against ${b.explored}`); assert.ok(a.flat < 0.1, `flat ${a.flat}`);
});
test('the README numbers come from the saved results', () => { const r = JSON.parse(readFileSync(new URL('../docs/results.json', import.meta.url))), md = readFileSync(new URL('../README.md', import.meta.url), 'utf8'); for (const v of [r.policies.learned.explored, r.policies.rule.explored, r.policies.random.flat, r.spots.nearest.disturbed]) assert.ok(md.includes(v.toFixed(2)), `README does not have ${v.toFixed(2)}`); });
