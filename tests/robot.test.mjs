import test from 'node:test';
import assert from 'node:assert/strict';
import { BODY, LEGS, MAX_SPEED, MAX_TURN, REACH, gait, gaitReport, legFK, legIK, footLoads } from '../web/core/robot.js';
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

test('leg angles put the foot where it was asked to go', () => {
  for (const up of [0, 0.01, 0.022]) for (let fwd = -0.014; fwd <= 0.014; fwd += 0.002) LEGS.forEach((L, i) => { const f = legFK(i, legIK(fwd, up)); close(f.x - L.x, fwd); close(f.z, up); });
});
test('a foot that is out of reach gives no answer', () => { assert.equal(legIK(0.2, 0), null); assert.equal(legIK(0, 0.5), null); });
test('feet on the ground stay at ground level', () => { for (let p = 0; p < 1; p += 0.01) gait(p, MAX_SPEED, 0).filter(l => l.down).forEach(l => close(l.foot.z, 0)); });
test('at least three feet are always down', () => { for (let p = 0; p < 1; p += 0.005) assert.ok(gait(p, MAX_SPEED, 0).filter(l => l.down).length >= 3); });
test('weight on three feet adds up to the robot', () => { const F = footLoads([{ x: 0.05, y: 0.06 }, { x: -0.05, y: 0.06 }, { x: 0, y: -0.06 }]); close(F.reduce((a, b) => a + b), BODY.mass * 9.81); assert.ok(F.every(f => f > 0)); });
test('walking and turning stay balanced and inside the servo limit', () => {
  for (const [v, w] of [[MAX_SPEED, 0], [-MAX_SPEED, 0], [0, MAX_TURN], [MAX_SPEED / 2, MAX_TURN / 2]]) { const g = gaitReport(v, w); assert.ok(g.margin > 0.005, `balance ${g.margin} at ${v}, ${w}`); assert.ok(g.torqueMargin > 1.8, `torque ${g.torqueMargin}`); }
});
test('the reach fits the drawing', () => assert.ok(REACH > 0.04 && REACH < BODY.leg + BODY.coxa));
