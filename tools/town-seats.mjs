// Move each township's box centre from its geometric centre to its 公所
// (township office), found with OpenStreetMap Nominatim. Mountain townships'
// centres are often empty forest; the office sits where people live and build.
// Runs in GitHub Actions (1 request per second, per the Nominatim policy).
//   node tools/town-seats.mjs
import fs from 'node:fs';
import path from 'node:path';

const file = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data', 'towns-index.json');
const towns = JSON.parse(fs.readFileSync(file, 'utf8'));
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function find(q) {
  const u = `https://nominatim.openstreetmap.org/search?format=json&limit=3&countrycodes=tw&accept-language=zh-TW&q=${encodeURIComponent(q)}`;
  const r = await fetch(u, { headers: { 'User-Agent': 'earth-diff-precompute/1.0' } });
  if (!r.ok) throw new Error(`nominatim ${r.status}`);
  return r.json();
}

let moved = 0;
for (const t of towns) {
  t.clat ??= t.lat; t.clon ??= t.lon; // keep the geometric centre
  const [w, s, e, n] = t.b;
  let hit = null;
  for (const q of [`${t.k}${t.n}公所`, `${t.n}公所 ${t.k}`]) {
    try {
      const res = await find(q);
      hit = res.find((x) => +x.lon >= w && +x.lon <= e && +x.lat >= s && +x.lat <= n);
    } catch (err) { console.log(t.k + t.n, err.message); }
    await sleep(1100);
    if (hit) break;
  }
  if (hit) {
    t.lat = +(+hit.lat).toFixed(5); t.lon = +(+hit.lon).toFixed(5); t.seat = 1; moved++;
    console.log(`${t.k}${t.n} → ${hit.display_name.split(',')[0]}`);
  } else {
    t.lat = t.clat; t.lon = t.clon; delete t.seat;
    console.log(`${t.k}${t.n} (no office found, keep centre)`);
  }
}
fs.writeFileSync(file, JSON.stringify(towns));
console.log(`${moved}/${towns.length} moved to the township office`);
