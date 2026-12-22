// Precompute a 5 km comparison (2018 vs TOWN_B, default 2025) centred on every township.
//   node tools/precompute-towns.mjs 臺中市 彰化縣     # some counties
//   node tools/precompute-towns.mjs                   # all (slow: ~2 h)
//   … --green                                          # only refresh greenA / greenB in meta.json, images untouched
// Writes cache/towns/<code>/{a.jpg,b.jpg,cls.png,thumb.jpg,meta.json}.
// cls.png stores the change class ×40 in a grey PNG (read back with round(v/40)).
// Needs sharp (npm ci). Skips towns already computed for the same years unless --force.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as core from '../core.js';

// TOWN_B (env) is the later year; the yearly workflow sets it to last year.
export const TOWN_SIZE_KM = 5, TOWN_A = 2018, TOWN_B = Number(process.env.TOWN_B) || 2025;
const here = path.dirname(new URL(import.meta.url).pathname);
// TOWNS_INDEX / TOWNS_CACHE let the same pipeline run other lists (e.g. data/hk-index.json).
const root = process.env.TOWNS_CACHE ? path.resolve(process.env.TOWNS_CACHE) : path.join(here, '..', 'cache', 'towns');
// CI writes each county's results to its own folder so parallel jobs don't
// overwrite each other with stale copies of the whole cache.
const outRoot = process.env.TOWNS_OUT ? path.resolve(process.env.TOWNS_OUT) : root;
const indexFile = process.env.TOWNS_INDEX ? path.resolve(process.env.TOWNS_INDEX) : path.join(here, '..', 'data', 'towns-index.json');
const towns = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
const args = process.argv.slice(2);
const force = args.includes('--force');
const greenOnly = args.includes('--green');
const counties = args.filter((a) => !a.startsWith('--'));

// Planetary Computer throttles bursts: retry 429 / 5xx with backoff.
const rawFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => {
  for (let i = 0; ; i++) {
    let r;
    try { r = await rawFetch(url, opt); } catch (e) { if (i >= 4) throw e; }
    if (r && (r.ok || (r.status !== 429 && r.status < 500) || i >= 4)) return r;
    await new Promise((ok) => setTimeout(ok, 1500 * 2 ** i));
  }
};

const rgb = (rgba, n) => {
  const out = Buffer.alloc(n * n * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { out[j] = rgba[i]; out[j + 1] = rgba[i + 1]; out[j + 2] = rgba[i + 2]; }
  return out;
};
const jpg = (rgba, n, file, size = n) =>
  sharp(rgb(rgba, n), { raw: { width: n, height: n, channels: 3 } }).resize(size, size).jpeg({ quality: 92, mozjpeg: true, chromaSubsampling: "4:4:4" }).toFile(file);

async function composite(grid, y) {
  const items = await core.searchScenes(grid, `${y}-01-01`, `${y}-12-31`);
  return items.length ? core.buildComposite(items, grid) : null;
}

// --green: rebuild both composites from exactly the scenes the stored result used, then refresh greenA / greenB.
// (The catalogue's own pick can drift between runs, which would mix two sets of images in one report.)
async function refreshGreen(t, grid, metaFile) {
  const m = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  const again = async (y, dates) => {
    const items = (await core.searchScenes(grid, `${y}-01-01`, `${y}-12-31`))
      .filter((it) => dates.includes(`${it.properties.datetime.slice(0, 10)} ${core.sensorOf(it)}`));
    if (items.length !== dates.length) throw new Error(`${items.length} of ${dates.length} stored scenes found for ${y}`);
    return core.composite(await Promise.all(items.map((it) => core.loadScene(it, grid))), grid);
  };
  const [A, B] = await Promise.all([again(m.a, m.datesA), again(m.b, m.datesB)]);
  const was = `${m.greenA} → ${m.greenB}`;
  m.greenA = +core.greenCover(A).toFixed(4); m.greenB = +core.greenCover(B).toFixed(4);
  const dir = path.join(outRoot, String(t.c));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(m));
  return `green ${was} now ${m.greenA} → ${m.greenB}`;
}

async function run(t) {
  // Skip towns already computed for these years (a new TOWN_B recomputes everything).
  const metaFile = path.join(root, String(t.c), 'meta.json');
  if (!force && !greenOnly && fs.existsSync(metaFile)) {
    try { const m = JSON.parse(fs.readFileSync(metaFile, 'utf8')); if (m.a === TOWN_A && m.b === TOWN_B) return 'skip'; } catch { /* recompute */ }
  }
  const dir = path.join(outRoot, String(t.c));
  const grid = core.makeGrid(t.lat, t.lon, TOWN_SIZE_KM);
  if (greenOnly) return refreshGreen(t, grid, metaFile);
  const [A, B] = await Promise.all([composite(grid, TOWN_A), composite(grid, TOWN_B)]);
  if (!A || !B) throw new Error('no clear scene');
  const ch = core.detectChange(A, B, grid);
  fs.mkdirSync(dir, { recursive: true });
  const n = grid.w;
  await jpg(core.rgbaTrueColor(A, grid), n, path.join(dir, 'a.jpg'));
  await jpg(core.rgbaTrueColor(B, grid), n, path.join(dir, 'b.jpg'));
  const g = Buffer.from(ch.cls.map((k) => k * 40));
  await sharp(g, { raw: { width: n, height: n, channels: 1 } }).png({ compressionLevel: 9 }).toFile(path.join(dir, 'cls.png'));
  const th = core.rgbaTrueColor(B, grid), ov = core.rgbaChange(ch, grid, 255);
  for (let i = 0; i < th.length; i += 4) if (ov[i + 3]) th.set(ov.subarray(i, i + 4), i);
  await jpg(th, n, path.join(dir, 'thumb.jpg'), 160);
  const meta = {
    c: t.c, computed: new Date().toISOString().slice(0, 10), a: TOWN_A, b: TOWN_B,
    datesA: A.dates, datesB: B.dates,
    comparedFrac: +ch.comparedFrac.toFixed(4),
    areaHa: ch.areaHa.map((v) => +v.toFixed(2)),
    greenA: +core.greenCover(A).toFixed(4), greenB: +core.greenCover(B).toFixed(4),
    reliable: A.reliable && B.reliable,
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
  return meta.areaHa.slice(1).map((v) => v.toFixed(0)).join('/');
}

const todo = towns.filter((t) => !counties.length || counties.includes(t.k));
let failed = 0;
for (const t of todo) {
  const t0 = Date.now();
  try { console.log(`${t.k}${t.n} ${await run(t)} ${Math.round((Date.now() - t0) / 1000)} s`); }
  catch (e) { failed++; console.log(`${t.k}${t.n} FAILED ${e.message}`); }
}
console.log(`${todo.length - failed}/${todo.length} ok`);
