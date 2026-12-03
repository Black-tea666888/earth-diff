// Precompute preset results into cache/<id>/ so the page opens instantly.
//   npm install && node tools/precompute.mjs            # all presets
//   node tools/precompute.mjs shuinan taoyuan            # some presets
// Writes: a.png, b.png (true colour), cls.bin (one byte per pixel = change
// class), lapse/<year>.png and meta.json.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import * as core from '../core.js';
import { PRESETS, presetPeriods, lapseYearsFor } from '../presets.js';

const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'cache');
const want = process.argv.slice(2);

function savePng(file, rgba, grid) {
  const png = new PNG({ width: grid.w, height: grid.h });
  png.data = Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  fs.writeFileSync(file, PNG.sync.write(png, { colorType: 6 }));
}

async function composite(grid, s, e, opts) {
  const items = await core.searchScenes(grid, s, e);
  return items.length ? core.buildComposite(items, grid, opts) : null;
}

async function run(p) {
  const t0 = Date.now();
  const dir = path.join(root, p.id);
  fs.mkdirSync(path.join(dir, 'lapse'), { recursive: true });
  const grid = core.makeGrid(p.lat, p.lon, p.size);
  const P = presetPeriods(p);
  console.log(`${p.id}: comparing ${P.A.join('..')} vs ${P.B.join('..')}`);
  const [A, B] = await Promise.all([composite(grid, ...P.A), composite(grid, ...P.B)]);
  if (!A || !B) throw new Error(`${p.id}: no clear scene`);
  const ch = core.detectChange(A, B, grid);
  savePng(path.join(dir, 'a.png'), core.rgbaTrueColor(A, grid), grid);
  savePng(path.join(dir, 'b.png'), core.rgbaTrueColor(B, grid), grid);
  fs.writeFileSync(path.join(dir, 'cls.bin'), ch.cls);

  // Time-lapse: same settings as the app (4 scenes a year, 1 per quarter).
  const years = lapseYearsFor(+P.A[0].slice(0, 4), +P.B[0].slice(0, 4));
  const frames = [];
  if (years.length > 1) {
    for (const y of years) {
      try {
        const comp = await composite(grid, `${y}-01-01`, `${y}-12-31`, { tries: 10, want: 4, perQuarter: 1 });
        if (!comp) { console.log(`  ${y}: too cloudy`); continue; }
        savePng(path.join(dir, 'lapse', `${y}.png`), core.rgbaTrueColor(comp, grid), grid);
        frames.push({ year: y, green: +core.greenCover(comp).toFixed(4), n: comp.dates.length });
        console.log(`  ${y}: green ${(frames.at(-1).green * 100).toFixed(1)}%`);
      } catch (e) { console.log(`  ${y}: ${e.message}`); }
    }
  }

  const meta = {
    id: p.id,
    computed: new Date().toISOString().slice(0, 10),
    datesA: A.dates, datesB: B.dates,
    comparedFrac: +ch.comparedFrac.toFixed(4),
    areaHa: ch.areaHa.map((v) => +v.toFixed(2)),
    frames,
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
  console.log(`${p.id}: done in ${Math.round((Date.now() - t0) / 1000)} s`, meta.areaHa);
}

let failed = 0;
for (const p of PRESETS) {
  if (want.length && !want.includes(p.id)) continue;
  try { await run(p); } catch (e) { failed++; console.error(e); }
}
process.exit(failed ? 1 : 0);
