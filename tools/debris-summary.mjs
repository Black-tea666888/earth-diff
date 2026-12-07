// Per-township summary of the debris-flow potential streams, so pages that only need counts
// don't download the full GeoJSON. Writes data/debris-by-town.json: { "縣市鄉鎮": [total, high, medium, low, watch] }.
import { readFileSync, writeFileSync } from 'node:fs';
const g = JSON.parse(readFileSync('data/debris-streams.geojson', 'utf8'));
const out = {};
const idx = { 高: 1, 中: 2, 低: 3, 持續觀察: 4 };
for (const f of g.features) {
  const p = f.properties, k = p.k + p.t;
  const o = out[k] || (out[k] = [0, 0, 0, 0, 0]);
  o[0]++; if (idx[p.r]) o[idx[p.r]]++;
}
writeFileSync('data/debris-by-town.json', JSON.stringify({ source: g.source, title: g.title, towns: out }));
console.log(Object.keys(out).length, 'townships');
