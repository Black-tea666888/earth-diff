// Replace the approximate Hong Kong district centres in data/hk-index.json with
// OpenStreetMap (Nominatim) district centres. A district is only updated when the
// returned name contains the expected English district name; otherwise it keeps
// its old value and the run reports it.
// Usage: node tools/hk-centres.mjs   (Nominatim asks for ≤1 request per second.)
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const file = path.join(here, '..', 'data', 'hk-index.json');
const list = JSON.parse(fs.readFileSync(file, 'utf8'));
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let updated = 0;

for (const d of list) {
  await sleep(1100);
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=3&q=${encodeURIComponent(`${d.en} District, Hong Kong`)}`;
  let hit = null;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'earth-diff/1.0 (https://black-tea666888.github.io/earth-diff/)', Accept: 'application/json' } });
    const body = await r.text();
    if (!r.ok) console.log(`${d.n}: HTTP ${r.status} ${body.slice(0, 120)}`);
    const list2 = JSON.parse(body);
    hit = list2.find((h) => String(h.display_name).includes(d.en)) || null;
  } catch (e) { console.log(`${d.n}: ${e.message}`); }
  if (!hit || !String(hit.display_name).includes(d.en)) {
    console.log(`${d.n}: kept ${d.lat}, ${d.lon} (no matching result)`);
    continue;
  }
  const bb = hit.boundingbox.map(Number); // [south, north, west, east]
  d.lat = +((bb[0] + bb[1]) / 2).toFixed(5);
  d.lon = +((bb[2] + bb[3]) / 2).toFixed(5);
  delete d.approx;
  updated++;
  console.log(`${d.n}: ${d.lat}, ${d.lon}`);
}
fs.writeFileSync(file, JSON.stringify(list, null, 1) + '\n');
console.log(`${updated}/${list.length} districts updated from OpenStreetMap`);
