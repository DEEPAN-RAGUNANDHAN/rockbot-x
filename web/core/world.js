// The test world: a 16 m square courtyard with buildings, trees, hedges, footpaths, sun and people.
export const SIZE = 16, CELL = 0.5, N = SIZE / CELL;
export const BUILDINGS = [{ x: 3, y: 13.4, w: 5, d: 3.2, h: 4 }, { x: 14, y: 5, w: 2.6, d: 5, h: 3.4 }];
export const TREES = [[2.2, 9.2], [5.6, 10.2], [10.8, 13.6], [13.6, 10.4], [2.4, 2.4], [6.4, 1.8], [9.8, 5.4], [1.6, 5.6]].map(([x, y]) => ({ x, y, r: 0.85, h: 3.2 }));
export const HEDGES = [{ x: 11.9, y: 11.9, w: 2.6, d: 0.45, h: 0.9 }, { x: 4.1, y: 3.7, w: 3.2, d: 0.45, h: 0.9 }, { x: 14.2, y: 13.0, w: 0.45, d: 2.2, h: 0.9 }, { x: 1.2, y: 7.4, w: 1.8, d: 0.45, h: 0.9 }];
// footpaths people use, with how busy each is
export const PATHS = [{ w: 1, p: [[0, 7.2], [5, 7], [8, 8], [11.4, 7.6], [12, 3], [11, 0]] }, { w: 0.8, p: [[8, 8], [7.4, 11.5], [8.2, 16]] }, { w: 0.35, p: [[5, 7], [4.4, 5], [8, 3], [12, 3]] }];

const seg = (px, py, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, k = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - ax - k * dx, py - ay - k * dy); };
export const pathDistance = (x, y, path) => Math.min(...path.p.slice(1).map((b, i) => seg(x, y, path.p[i], b)));
const inBox = (x, y, b, pad = 0) => Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(y - b.y) < b.d / 2 + pad;
export const blocked = (x, y, pad = 0.12) => x < pad || y < pad || x > SIZE - pad || y > SIZE - pad || BUILDINGS.some(b => inBox(x, y, b, pad)) || HEDGES.some(b => inBox(x, y, b, pad)) || TREES.some(t => Math.hypot(x - t.x, y - t.y) < 0.16 + pad);

/** How many people are about at hour h, 0..1. Busiest at 9, 13 and 17:30. */
export const footfall = h => { const g = (c, w) => Math.exp(-(((h - c) / w) ** 2)); return Math.min(1, 0.02 + 0.85 * g(9, 0.9) + 0.95 * g(13, 1.1) + 0.9 * g(17.5, 1.2) + 0.22 * g(13, 4.5)); };
/** Expected people near a point, 0..about 1. */
export const crowd = (x, y, h) => footfall(h) * Math.min(1, PATHS.reduce((s, p) => s + p.w * Math.exp(-((pathDistance(x, y, p) / 1.1) ** 2)), 0));

const SAMPLES = PATHS.flatMap(P => P.p.slice(1).flatMap((b, i) => { const a = P.p[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])); return Array.from({ length: n }, (_, k) => ({ x: a[0] + (b[0] - a[0]) * k / n, y: a[1] + (b[1] - a[1]) * k / n, w: P.w })); }));
const hidden = (x, y, s) => { const d = Math.hypot(s.x - x, s.y - y), n = Math.ceil(d / 0.2); for (let i = 1; i < n; i++) { const k = i / n, X = x + (s.x - x) * k, Y = y + (s.y - y) * k; if (BUILDINGS.some(b => inBox(X, Y, b)) || TREES.some(t => Math.hypot(X - t.x, Y - t.y) < 0.2)) return true; if (k < 0.75 && HEDGES.some(b => inBox(X, Y, b))) return true; } return false; };
/** How easily people on the paths could see (and step on) something here. 0 = out of the way, 1 = in the open. */
export function exposure(x, y) { let s = 0; for (const p of SAMPLES) { const d = Math.hypot(p.x - x, p.y - y); if (d < 6 && !hidden(x, y, p)) s += p.w * Math.exp(-((d / 2.4) ** 2)); } return Math.min(1, s / 3); }

/** Sun height (0..1) and direction at hour h. Day runs 6:00 to 18:00. */
export function sun(h) { const k = (h - 6) / 12; if (k <= 0 || k >= 1) return { up: 0, x: 0, y: 0, alt: 0 }; const alt = Math.sin(Math.PI * k) * 1.2, a = Math.PI * (1 - k); return { up: Math.sin(alt), alt, x: Math.cos(a) * 0.95, y: -0.31 }; }
/** Sunlight reaching the ground, 0..1, after shadows from buildings and trees and the cloud cover. */
export function light(x, y, h, cloud = 0) {
  const s = sun(h); if (!s.up) return 0; const clear = s.up * (1 - 0.75 * cloud), l = Math.hypot(s.x, s.y), dx = s.x / l, dy = s.y / l, tan = Math.tan(s.alt); let k = 1;
  for (let d = 0.15; d < 9; d += 0.2) { const X = x + dx * d, Y = y + dy * d, z = d * tan; if (z > 4.2) break; if (BUILDINGS.some(b => z < b.h && inBox(X, Y, b)) || HEDGES.some(b => z < b.h && inBox(X, Y, b))) { k = 0.12; break; } if (TREES.some(t => z > 1.2 && z < t.h && Math.hypot(X - t.x, Y - t.y) < t.r)) k = Math.min(k, 0.3); }
  return clear * k;
}

export const cells = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + 0.5) * CELL, y = (j + 0.5) * CELL; cells.push({ i, j, x, y, free: !blocked(x, y, 0.32), seen: 0 }); }
cells.forEach(c => { if (c.free) c.seen = exposure(c.x, c.y); });
const at = (i, j) => i < 0 || j < 0 || i >= N || j >= N ? null : cells[j * N + i];
export const cellAt = (x, y) => at(Math.max(0, Math.min(N - 1, Math.floor(x / CELL))), Math.max(0, Math.min(N - 1, Math.floor(y / CELL))));
const nearestFree = c => c.free ? c : cells.filter(q => q.free).reduce((a, q) => Math.hypot(q.x - c.x, q.y - c.y) < Math.hypot(a.x - c.x, a.y - c.y) ? q : a);

/** Cheapest walk from one point to every cell, where busy places cost more. Dijkstra on the grid. */
export function reach(x, y, h, avoid = 6) {
  const start = nearestFree(cellAt(x, y)), cost = new Float64Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1), len = new Float64Array(N * N), done = new Uint8Array(N * N), id = c => c.j * N + c.i; const open = [start]; cost[id(start)] = 0;
  while (open.length) { let b = 0; for (let k = 1; k < open.length; k++) if (cost[id(open[k])] < cost[id(open[b])]) b = k; const c = open.splice(b, 1)[0], C = id(c); if (done[C]) continue; done[C] = 1;
    for (const [a, d] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const q = at(c.i + a, c.j + d); if (!q?.free || done[id(q)] || (a && d && (!at(c.i + a, c.j).free || !at(c.i, c.j + d).free))) continue; const l = Math.hypot(a, d) * CELL, n = cost[C] + l * (1 + avoid * crowd(q.x, q.y, h)); if (n < cost[id(q)]) { cost[id(q)] = n; len[id(q)] = len[C] + l; from[id(q)] = C; open.push(q); } } }
  return { cost, len, to(c) { const out = []; for (let k = id(c); k >= 0; k = from[k]) out.unshift(cells[k]); return out; } };
}
/** Average light a cell will get over the next few hours. */
const ahead = (c, h, cloud) => (light(c.x, c.y, h, cloud) + light(c.x, c.y, h + 1, cloud) + light(c.x, c.y, h + 2, cloud)) / 3;
/**
 * Where to charge. 'quiet' wants sun, few people, and cover from the paths. 'nearest' is the simple
 * alternative used for comparison: the closest place with good sun, ignoring people.
 */
export function chargingSpot(x, y, h, cloud = 0, mode = 'quiet') {
  const R = reach(x, y, h, mode === 'quiet' ? 6 : 0), top = Math.max(0.05, sun(h).up * (1 - 0.75 * cloud)); let best = null, bs = -Infinity;
  for (const c of cells) { const k = c.j * N + c.i; if (!c.free || R.cost[k] === Infinity) continue; const s = ahead(c, h, cloud) / top; const score = mode === 'quiet' ? s * 1.2 - c.seen * 2.2 - crowd(c.x, c.y, 13) * 1.2 - R.cost[k] * 0.02 : (s > 0.75 ? 10 : s * 5) - R.len[k]; if (score > bs) { bs = score; best = c; } }
  return { cell: best, score: bs, path: R.to(best), length: R.len[best.j * N + best.i] };
}
