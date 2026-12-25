// Official debris-flow streams inside each township's 5 km picture, for the 3D view: data/streams3d.json.
// Run after data/debris-streams.geojson changes:  node tools/streams3d.mjs
// { towns: { code: [[risk 0-3, id, name, village, households, landmark, [[u, v, u, v, …], …]]] } }, u and v in thousandths of the box from its north-west corner.
import { readFileSync, writeFileSync } from 'node:fs';
import { makeGrid } from '../core.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url)));
const geo = read('data/debris-streams.geojson'), idx = read('data/towns-index.json'), towns = Array.isArray(idx) ? idx : idx.towns;
const RISK = ['高', '中', '低'];
// The part of a segment inside the unit square, or null.
function clip([x0, y0], [x1, y1]) {
  let a = 0, b = 1; const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0], [dx, 1 - x0], [-dy, y0], [dy, 1 - y0]]) {
    if (!p) { if (q < 0) return null; continue; }
    const r = q / p; if (p < 0) a = Math.max(a, r); else b = Math.min(b, r);
  }
  return a < b ? [[x0 + a * dx, y0 + a * dy], [x0 + b * dx, y0 + b * dy], b < 1] : null;
}
const out = {}; let count = 0;
for (const t of towns) {
  const g = makeGrid(t.lat, t.lon, 5), list = [];
  for (const { properties: p, geometry } of geo.features) {
    const parts = [];
    for (const line of geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates) {
      const pts = line.map(([x, y]) => [(x - g.west) / (g.east - g.west), (g.north - y) / (g.north - g.south)]);
      let run = null;
      for (let i = 1; i < pts.length; i++) {
        const c = clip(pts[i - 1], pts[i]);
        if (!c) { run = null; continue; }
        if (!run) parts.push(run = [c[0]]);
        run.push(c[1]); if (c[2]) run = null;
      }
    }
    const flat = parts.map((r) => r.map((q) => q.map((v) => Math.round(v * 1000))).filter((q, i, a) => !i || q[0] !== a[i - 1][0] || q[1] !== a[i - 1][1]).flat()).filter((r) => r.length >= 4);
    const len = flat.reduce((s, r) => { for (let i = 2; i < r.length; i += 2) s += Math.hypot(r[i] - r[i - 2], r[i + 1] - r[i - 1]); return s; }, 0);
    if (len < 12) continue; // under 60 m inside the picture
    const risk = RISK.indexOf(p.r);
    list.push([risk < 0 ? 3 : risk, p.id, p.n === '-' ? '' : p.n || '', p.v || '', p.h || '', p.m || '', flat]);
  }
  if (list.length) { list.sort((a, b) => a[0] - b[0]); out[t.c] = list; count += list.length; }
}
writeFileSync(new URL('../data/streams3d.json', import.meta.url), JSON.stringify({ towns: out }));
console.log(`${Object.keys(out).length} townships, ${count} streams`);
