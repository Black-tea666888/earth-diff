// Prepare ground heights for the 3D view of every township and Hong Kong district.
//   node tools/heights.mjs            # writes cache/{towns,hk}/<code>/dem.png, skipping the ones that exist
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as core from '../core.js';
import { fetchHeights, packHeights, HEIGHT_N } from '../heights.js';

const here = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const rawFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => {
  for (let i = 0; ; i++) {
    let r;
    try { r = await rawFetch(url, opt); } catch (e) { if (i >= 4) throw e; }
    if (r && (r.ok || (r.status !== 429 && r.status < 500) || i >= 4)) return r;
    await new Promise((ok) => setTimeout(ok, 1500 * 2 ** i));
  }
};
const jobs = [['data/towns-index.json', 'towns'], ['data/hk-index.json', 'hk']].flatMap(([f, dir]) =>
  JSON.parse(fs.readFileSync(path.join(here, f), 'utf8')).map((t) => ({ t, dir: path.join(here, 'cache', dir, String(t.c)) })))
  .filter((j) => fs.existsSync(j.dir) && !fs.existsSync(path.join(j.dir, 'dem.png')));
const failed = []; let done = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let j; (j = jobs.shift());) {
    try {
      const { h } = await fetchHeights(core.makeGrid(j.t.lat, j.t.lon, 5));
      let lo = Infinity, hi = -Infinity; for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      await sharp(packHeights(h), { raw: { width: HEIGHT_N, height: HEIGHT_N, channels: 3 } }).png({ compressionLevel: 9 }).toFile(path.join(j.dir, 'dem.png'));
      done++; console.log(j.t.c, j.t.n, lo.toFixed(0), hi.toFixed(0));
    } catch (e) { failed.push(j.t.c); console.log('FAILED', j.t.c, j.t.n, e.message); }
  }
}));
console.log(`done ${done}, failed ${failed.length}`, failed.join(' '));
if (failed.length > 10) process.exit(1);
