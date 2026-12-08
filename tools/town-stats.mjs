// Merge cache/towns/*/meta.json into data/town-stats.json for the ranking.
import fs from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname);
// TOWNS_CACHE / STATS_OUT select another region's cache (e.g. cache/hk → data/hk-stats.json).
const root = process.env.TOWNS_CACHE ? path.resolve(process.env.TOWNS_CACHE) : path.join(here, '..', 'cache', 'towns');
const out = {};
let years = null;
for (const c of fs.existsSync(root) ? fs.readdirSync(root) : []) {
  const f = path.join(root, c, 'meta.json');
  if (!fs.existsSync(f)) continue;
  const m = JSON.parse(fs.readFileSync(f, 'utf8'));
  years ??= [m.a, m.b];
  out[c] = { h: m.areaHa.slice(1).map((v) => Math.round(v * 10) / 10), q: m.comparedFrac, g: [m.greenA, m.greenB], r: m.reliable !== false };
}
// "_y" holds the two compared years so pages don't hard-code them.
if (years) out._y = years;
fs.writeFileSync(process.env.STATS_OUT ? path.resolve(process.env.STATS_OUT) : path.join(here, '..', 'data', 'town-stats.json'), JSON.stringify(out));
console.log(Object.keys(out).length, 'towns');
