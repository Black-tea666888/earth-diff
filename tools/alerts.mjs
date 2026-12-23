// Screening for possible new bare ground (landslides, cut slopes, river changes) in pilot counties.
//   node tools/alerts.mjs 花蓮縣 南投縣
// Compares the last ~120 days with the same days a year earlier, township by township (5 km box).
// Writes data/alerts.json. These are satellite leads to be checked on site, not confirmed events.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as core from '../core.js';
import { yearsApart, pairedComposites } from '../pairs.js';
import { cropland } from '../agri-core.js';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, '..');
const towns = JSON.parse(fs.readFileSync(path.join(root, 'data', 'towns-index.json'), 'utf8'));
// `all` means every township in Taiwan (for the weekly ranking).
const counties = process.argv[2] === 'all' ? [...new Set(towns.map((t) => t.k))] : process.argv.slice(2);
if (!counties.length && !process.env.ALERT_POINT) { console.error('usage: node tools/alerts.mjs 花蓮縣 南投縣'); process.exit(1); }
// Flag a township when new bare ground + vegetation loss covers at least this many hectares.
const THRESH_HA = Number(process.env.ALERT_HA || 8);
const SPOT_MIN = 3; // ha: a 500 m cell counts as concentrated loss from here up
const WINDOW_DAYS = 120;

const day = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 864e5);
const now = new Date();
// Optional fixed windows (for validating against a known event): ALERT_A=start,end ALERT_B=start,end ALERT_OUT=file
const fixed = (v) => (v ? v.split(',') : null);
const B = fixed(process.env.ALERT_B) ? { start: fixed(process.env.ALERT_B)[0], end: fixed(process.env.ALERT_B)[1] } : { start: day(addDays(now, -WINDOW_DAYS)), end: day(now) };
const A = fixed(process.env.ALERT_A) ? { start: fixed(process.env.ALERT_A)[0], end: fixed(process.env.ALERT_A)[1] } : { start: day(addDays(now, -WINDOW_DAYS - 365)), end: day(addDays(now, -365)) };
const OUT = process.env.ALERT_OUT || path.join(root, 'data', 'alerts.json');

const rawFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => {
  for (let i = 0; ; i++) {
    let r;
    try { r = await rawFetch(url, opt); } catch (e) { if (i >= 4) throw e; }
    if (r && (r.ok || (r.status !== 429 && r.status < 500) || i >= 4)) return r;
    await new Promise((ok) => setTimeout(ok, 1500 * 2 ** i));
  }
};

// Where inside the 5 km box the change is concentrated: split it into 500 m cells, score each by
// net loss (bare + vegetation loss - vegetation gain, in ha) and return up to 3 cells of at least 1 ha,
// each as the centre of its loss pixels. Lets people zoom straight to the spot instead of the whole box.
function hotspots(ch, grid, farm, cellM = 500) {
  const per = Math.max(1, Math.round(cellM / grid.pixelM)), cw = Math.ceil(grid.w / per), chh = Math.ceil(grid.h / per);
  const pxHa = (grid.pixelM * grid.pixelM) / 10000;
  const cells = Array.from({ length: cw * chh }, () => ({ net: 0, loss: 0, farm: 0, sx: 0, sy: 0 }));
  for (let r = 0; r < grid.h; r++) for (let c = 0; c < grid.w; c++) {
    const k = ch.cls[r * grid.w + c]; if (!k) continue;
    const cell = cells[Math.floor(r / per) * cw + Math.floor(c / per)];
    if (k === 1 || k === 2) { cell.net += pxHa; cell.loss++; if (farm?.[r * grid.w + c]) cell.farm++; cell.sx += c; cell.sy += r; } else if (k === 3) cell.net -= pxHa;
  }
  // Concentrated loss: the sum over 500 m cells that each lost at least SPOT_MIN ha net. Greening elsewhere in the 5 km box
  // cannot cancel it (that hid the 2026 Wanlixi landslide), and scattered small patches add nothing.
  const conc = +cells.reduce((sum, x) => sum + (x.net >= SPOT_MIN ? x.net : 0), 0).toFixed(1);
  const spots = cells.map((x, i) => ({ ...x, i })).filter((x) => x.net >= 1 && x.loss).sort((a, b) => b.net - a.net).slice(0, 3).map((x) => {
    const cx = x.sx / x.loss + 0.5, cy = x.sy / x.loss + 0.5;
    return { lat: +(grid.north - (cy / grid.h) * (grid.north - grid.south)).toFixed(5), lon: +(grid.west + (cx / grid.w) * (grid.east - grid.west)).toFixed(5), ha: +x.net.toFixed(1), ...(farm ? { farm: Math.round((x.farm / x.loss) * 100) } : {}) };
  });
  return { spots, conc };
}

// Before and after pictures of the most-changed spot of each flagged township (1.4 km across), shown in the lists.
const SPOT_DIR = path.join(root, 'cache', 'spots', path.basename(OUT, '.json'));
const SPOT_KM = 1.4;
async function spotImages(t, grid, spot, a, b, ch) {
  const size = Math.round((SPOT_KM * 1000) / grid.pixelM), clamp = (v, max) => Math.max(0, Math.min(max - size, Math.round(v - size / 2)));
  const left = clamp(((spot.lon - grid.west) / (grid.east - grid.west)) * grid.w, grid.w), top = clamp(((grid.north - spot.lat) / (grid.north - grid.south)) * grid.h, grid.h);
  for (const [k, scene] of [['a', a], ['b', b]]) {
    await sharp(Buffer.from(core.rgbaTrueColor(scene, grid).buffer), { raw: { width: grid.w, height: grid.h, channels: 4 } })
      .removeAlpha().extract({ left, top, width: size, height: size }).resize(420, 420, { kernel: 'lanczos3' })
      .jpeg({ quality: 80, mozjpeg: true }).toFile(path.join(SPOT_DIR, `${t.c}-${k}.jpg`));
  }
  // The same change classes the figures are counted from, as a transparent overlay.
  await sharp(Buffer.from(core.rgbaChange(ch, grid, 255).buffer), { raw: { width: grid.w, height: grid.h, channels: 4 } })
    .extract({ left, top, width: size, height: size }).resize(420, 420, { kernel: 'nearest' })
    .png({ palette: true, colours: 8, compressionLevel: 9 }).toFile(path.join(SPOT_DIR, `${t.c}-c.png`));
}
fs.rmSync(SPOT_DIR, { recursive: true, force: true });
fs.mkdirSync(SPOT_DIR, { recursive: true });

const YEARS = yearsApart([A.start, A.end], [B.start, B.end]);

async function composite(grid, w) {
  const items = await core.searchScenes(grid, w.start, w.end);
  return items.length ? core.buildComposite(items, grid) : null;
}

// ALERT_POINT=name,lat,lon checks one 5 km box at a known place (e.g. a documented landslide) instead of whole counties.
const pt = process.env.ALERT_POINT ? process.env.ALERT_POINT.split(',') : null;
const targets = pt
  ? [{ c: 0, k: '點位', n: pt[0], en: pt[0], lat: Number(pt[1]), lon: Number(pt[2]) }]
  : towns.filter((t) => counties.includes(t.k));
const items = [];
const all = [];
const skipped = []; // townships without usable images, left out of `all`
let failed = 0;
async function screen(t) {
  try {
    const grid = core.makeGrid(t.lat, t.lon, 5);
    const pair = YEARS ? await pairedComposites(grid, [A.start, A.end], [B.start, B.end]) : await Promise.all([composite(grid, A), composite(grid, B)]);
    const [a, b] = pair || [];
    if (!a || !b) { console.log(`${t.k}${t.n} no ${YEARS ? 'same-season pair' : 'clear scene'}`); skipped.push(t.c); return; }
    const ch = core.detectChange(a, b, grid);
    const haBare = ch.areaHa[1] || 0, haLoss = ch.areaHa[2] || 0, haGain = ch.areaHa[3] || 0;
    console.log(`${t.k}${t.n} bare ${haBare.toFixed(1)} ha, loss ${haLoss.toFixed(1)} ha, gain ${haGain.toFixed(1)} ha | ${a.dates.join(', ')} | ${b.dates.join(', ')}`);
    // A 120-day window cannot give three seasons, so require several clear dates on both sides instead.
    const enough = a.dates.length >= 2 && b.dates.length >= 2;
    // How much of the lost vegetation was on farmland (ESA WorldCover 2021). Reported, never used to drop a place:
    // fallow fields and harvests change farmland, but so did the 2025 Guangfu flood.
    const farm = await cropland(grid).then((x) => x.mask, (e) => { console.log(`${t.k}${t.n} no farmland map: ${e.message}`); return null; });
    let farmPx = 0;
    if (farm) for (let i = 0; i < farm.length; i++) if (farm[i] && (ch.cls[i] === 1 || ch.cls[i] === 2)) farmPx++;
    const haFarm = farm ? +(farmPx * grid.pixelM * grid.pixelM / 10000).toFixed(1) : null;
    const { spots, conc } = hotspots(ch, grid, farm);
    // Flag when the concentrated loss reaches the threshold. Checked on the cases in data/validation.json (verify.html).
    const top = spots.length ? spots[0].ha : 0;
    const flag = enough && conc >= THRESH_HA;
    const img = flag && spots.length ? await spotImages(t, grid, spots[0], a, b, ch).then(() => 2, // 2: with the change overlay
      (e) => { console.log(`${t.k}${t.n} no spot image: ${e.message}`); return 0; }) : 0;
    all.push({ c: t.c, k: t.k, n: t.n, lat: t.lat, lon: t.lon, haBare: +haBare.toFixed(1), haLoss: +haLoss.toFixed(1), haGain: +(ch.areaHa[3] || 0).toFixed(1), haFarm, haConc: conc, datesA: a.dates.length, datesB: b.dates.length, top, flag, ...(img ? { img } : {}), ...(spots.length ? { spots } : {}) });
    if (flag) {
      items.push({
        c: t.c, k: t.k, n: t.n, en: t.en, lat: t.lat, lon: t.lon,
        haBare: +haBare.toFixed(1), haLoss: +haLoss.toFixed(1), haGain: +haGain.toFixed(1), haFarm, haConc: conc, datesA: a.dates.length, datesB: b.dates.length,
        ...(img ? { img } : {}), ...(spots.length ? { spots } : {}),
      });
    }
  } catch (e) { failed++; console.log(`${t.k}${t.n} FAILED ${e.message}`); }
}
// Three townships at a time: most of the wait is image downloads.
const queue = [...targets];
await Promise.all([1, 2, 3].map(async () => { while (queue.length) await screen(queue.shift()); }));
const order = new Map(targets.map((t, i) => [t.c, i]));
all.sort((x, y) => order.get(x.c) - order.get(y.c));

items.sort((x, y) => y.haConc - x.haConc);
const out = {
  generated: now.toISOString(),
  windowB: B, windowA: A,
  thresholdHa: THRESH_HA,
  spotMinHa: SPOT_MIN,
  rule: '集中變化 ≥ 門檻：把 5 公里範圍分成 500 公尺格，加總淨損失（新裸露地 + 植被減少 − 植被增加）至少 3 公頃的格子',
  counties,
  method: YEARS ? 'pairs-s2' : 'clearest', // how scenes were chosen; figures from different methods are not comparable
  checked: targets.length, failed, skipped,
  note: '衛星初篩結果，不是確認的災害。已用已知事件、大型工程和對照點驗證（verify.html），案例仍少，整體準確度未知，請以現場查證及主管機關公告為準。',
  items,
  all,
};
fs.writeFileSync(OUT, OUT.includes('weekly') ? JSON.stringify(out) : JSON.stringify(out, null, 2) + '\n');
console.log(`${items.length} flagged of ${targets.length}`);
