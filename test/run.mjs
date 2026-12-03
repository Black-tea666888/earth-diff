// Node smoke test: node test/run.mjs <lat> <lon> <sizeKm> <beforeStart> <beforeEnd> <afterStart> <afterEnd> <outPrefix>
import fs from 'node:fs';
import { PNG } from 'pngjs';
import * as core from '../core.js';

const [lat, lon, size, bs, be, as, ae, out = 'out'] = process.argv.slice(2);
const grid = core.makeGrid(+lat, +lon, +size);
const log = (m) => console.log('  ', m);

async function period(s, e) {
  const items = await core.searchScenes(grid, s, e);
  console.log(`${s}..${e}: ${items.length} scenes`);
  return core.buildComposite(items, grid, { onProgress: log });
}
const t0 = Date.now();
const A = await period(bs, be);
const B = await period(as, ae);
if (!A || !B) { console.log('no clear scene'); process.exit(1); }
const ch = core.detectChange(A, B, grid);
console.log({ before: A.dates.join(','), after: B.dates.join(','), clearA: A.clearFrac.toFixed(3), clearB: B.clearFrac.toFixed(3),
  compared: ch.comparedFrac.toFixed(3), changed: ch.changedFrac.toFixed(3),
  ha: Object.fromEntries(core.CLASSES.map((c, i) => [c?.key || 'none', +ch.areaHa[i].toFixed(1)])),
  sec: (Date.now() - t0) / 1000 });

const save = (name, rgba) => {
  const png = new PNG({ width: grid.w, height: grid.h });
  png.data = Buffer.from(rgba.buffer);
  fs.writeFileSync(`${out}_${name}.png`, PNG.sync.write(png));
};
save('a', core.rgbaTrueColor(A, grid));
save('b', core.rgbaTrueColor(B, grid));
// change overlay composited over the after image
const base = core.rgbaTrueColor(B, grid), ov = core.rgbaChange(ch, grid, 255);
for (let i = 0; i < base.length; i += 4) if (ov[i + 3]) base.set(ov.subarray(i, i + 4), i);
save('chg', base);
