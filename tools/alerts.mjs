// Screening for possible new bare ground (landslides, cut slopes, river changes) in pilot counties.
//   node tools/alerts.mjs 花蓮縣 南投縣
// Compares the last ~120 days with the same days a year earlier, township by township (5 km box).
// Writes data/alerts.json. These are satellite leads to be checked on site, not confirmed events.
import fs from 'node:fs';
import path from 'node:path';
import * as core from '../core.js';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, '..');
const towns = JSON.parse(fs.readFileSync(path.join(root, 'data', 'towns-index.json'), 'utf8'));
// `all` means every township in Taiwan (for the weekly ranking).
const counties = process.argv[2] === 'all' ? [...new Set(towns.map((t) => t.k))] : process.argv.slice(2);
if (!counties.length && !process.env.ALERT_POINT) { console.error('usage: node tools/alerts.mjs 花蓮縣 南投縣'); process.exit(1); }
// Flag a township when new bare ground + vegetation loss covers at least this many hectares.
const THRESH_HA = Number(process.env.ALERT_HA || 8);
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
let failed = 0;
for (const t of targets) {
  try {
    const grid = core.makeGrid(t.lat, t.lon, 5);
    const [a, b] = await Promise.all([composite(grid, A), composite(grid, B)]);
    if (!a || !b) { console.log(`${t.k}${t.n} no clear scene`); continue; }
    const ch = core.detectChange(a, b, grid);
    const haBare = ch.areaHa[1] || 0, haLoss = ch.areaHa[2] || 0, haGain = ch.areaHa[3] || 0;
    // Net loss: farmland that is bare in one season and green in another shows up as both loss and gain,
    // while a landslide, flood deposit or clearing shows up almost only as loss. Validated on 6 cases (verify.html).
    const net = haBare + haLoss - haGain;
    console.log(`${t.k}${t.n} bare ${haBare.toFixed(1)} ha, loss ${haLoss.toFixed(1)} ha`);
    // A 120-day window cannot give three seasons, so require several clear dates on both sides instead.
    const enough = a.dates.length >= 2 && b.dates.length >= 2;
    all.push({ c: t.c, k: t.k, n: t.n, lat: t.lat, lon: t.lon, haBare: +haBare.toFixed(1), haLoss: +haLoss.toFixed(1), haGain: +(ch.areaHa[3] || 0).toFixed(1), datesA: a.dates.length, datesB: b.dates.length });
    if (net >= THRESH_HA && enough) {
      items.push({
        c: t.c, k: t.k, n: t.n, en: t.en, lat: t.lat, lon: t.lon,
        haBare: +haBare.toFixed(1), haLoss: +haLoss.toFixed(1), haGain: +haGain.toFixed(1), datesA: a.dates.length, datesB: b.dates.length,
      });
    }
  } catch (e) { failed++; console.log(`${t.k}${t.n} FAILED ${e.message}`); }
}

items.sort((x, y) => (y.haBare + y.haLoss) - (x.haBare + x.haLoss));
const out = {
  generated: now.toISOString(),
  windowB: B, windowA: A,
  thresholdHa: THRESH_HA,
  rule: '新裸露地 + 植被減少 − 植被增加 ≥ 門檻（扣掉季節性農地的來回變化）',
  counties,
  checked: targets.length, failed,
  note: '衛星初篩結果，不是確認的災害。已用 4 個已知事件和 4 個對照點驗證（verify.html），案例仍少，整體準確度未知，請以現場查證及主管機關公告為準。',
  items,
  all,
};
fs.writeFileSync(OUT, OUT.includes('weekly') ? JSON.stringify(out) : JSON.stringify(out, null, 2) + '\n');
console.log(`${items.length} flagged of ${targets.length}`);
