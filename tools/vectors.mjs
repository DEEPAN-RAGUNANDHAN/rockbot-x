// Writes walking examples from the simulator so the C++ version can be checked against them.
import { writeFileSync } from 'node:fs';
import { gait, MAX_SPEED, MAX_TURN } from '../web/core/robot.js';
import { rng } from '../web/core/days.js';
const r = rng(11), out = []; for (let n = 0; n < 200; n++) { const p = +r().toFixed(4), v = +((r() * 2 - 1) * MAX_SPEED).toFixed(5), w = +((r() * 2 - 1) * MAX_TURN).toFixed(5); gait(p, v, w).forEach((l, i) => out.push([i, p, v, w, l.yaw.toFixed(6), l.lift.toFixed(6)].join(' '))); }
writeFileSync(new URL('../firmware/test_host/gait_cases.txt', import.meta.url), out.join('\n') + '\n');
