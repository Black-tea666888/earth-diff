// Merge cache/towns/*/meta.json into data/town-stats.json for the ranking.
import fs from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, '..', 'cache', 'towns');
const out = {};
for (const c of fs.existsSync(root) ? fs.readdirSync(root) : []) {
  const f = path.join(root, c, 'meta.json');
  if (!fs.existsSync(f)) continue;
  const m = JSON.parse(fs.readFileSync(f, 'utf8'));
  out[c] = { h: m.areaHa.slice(1).map((v) => Math.round(v * 10) / 10), q: m.comparedFrac, g: [m.greenA, m.greenB], r: m.reliable !== false };
}
fs.writeFileSync(path.join(here, '..', 'data', 'town-stats.json'), JSON.stringify(out));
console.log(Object.keys(out).length, 'towns');
