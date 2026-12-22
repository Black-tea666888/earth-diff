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
const SPOT_MIN = 3, SPOT_BIG = 10; // ha in one 500 m cell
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
function hotspots(ch, grid, cellM = 500) {
  const per = Math.max(1, Math.round(cellM / grid.pixelM)), cw = Math.ceil(grid.w / per), chh = Math.ceil(grid.h / per);
  const pxHa = (grid.pixelM * grid.pixelM) / 10000;
  const cells = Array.from({ length: cw * chh }, () => ({ net: 0, loss: 0, sx: 0, sy: 0 }));
  for (let r = 0; r < grid.h; r++) for (let c = 0; c < grid.w; c++) {
    const k = ch.cls[r * grid.w + c]; if (!k) continue;
    const cell = cells[Math.floor(r / per) * cw + Math.floor(c / per)];
    if (k === 1 || k === 2) { cell.net += pxHa; cell.loss++; cell.sx += c; cell.sy += r; } else if (k === 3) cell.net -= pxHa;
  }
  return cells.map((x, i) => ({ ...x, i })).filter((x) => x.net >= 1 && x.loss).sort((a, b) => b.net - a.net).slice(0, 3).map((x) => {
    const cx = x.sx / x.loss + 0.5, cy = x.sy / x.loss + 0.5;
    return { lat: +(grid.north - (cy / grid.h) * (grid.north - grid.south)).toFixed(5), lon: +(grid.west + (cx / grid.w) * (grid.east - grid.west)).toFixed(5), ha: +x.net.toFixed(1) };
  });
}

// Same-season pairs. Picking the clearest scenes of each year on their own can compare October rice with December
// stubble, which reads as hundreds of hectares of new bare ground. So each later scene is matched with an earlier one
// taken within PAIR_DAYS of the same calendar date, and only matched scenes go into the two composites.
const YEAR_APART = Math.round((Date.parse(B.start) - Date.parse(A.start)) / 864e5 / 365.25);
const PAIRABLE = YEAR_APART >= 1 && Math.abs(Date.parse(B.start) - Date.parse(A.start) - YEAR_APART * 365.25 * 864e5) < 15 * 864e5;
const PAIR_DAYS = 16, PAIRS = 5;
async function pairedComposites(grid) {
  const clear = async (w) => {
    const list = (await core.searchScenes(grid, w.start, w.end)).slice(0, 30);
    const bad = await Promise.all(list.map((it) => core.localCloud(it, grid).catch(() => 1)));
    return list.map((it, i) => ({ it, bad: bad[i], t: Date.parse(it.properties.datetime) })).filter((x) => x.bad < 0.4);
  };
  const [a, b] = await Promise.all([clear(A), clear(B)]);
  const cand = [];
  for (const x of a) for (const y of b) {
    const gap = Math.abs(y.t - x.t - YEAR_APART * 365.25 * 864e5) / 864e5;
    if (gap <= PAIR_DAYS) cand.push({ x, y, gap, cost: x.bad + y.bad + gap / 40 });
  }
  cand.sort((p, q) => p.cost - q.cost);
  const pairs = [], used = new Set(), months = new Map();
  for (const p of cand) {
    const mo = new Date(p.y.t).getUTCMonth();
    if (pairs.length >= PAIRS || used.has(p.x) || used.has(p.y) || (months.get(mo) || 0) >= 2) continue;
    used.add(p.x); used.add(p.y); months.set(mo, (months.get(mo) || 0) + 1); pairs.push(p);
  }
  if (!pairs.length) return null;
  const got = (await Promise.all(pairs.map((p) => Promise.all([core.loadScene(p.x.it, grid), core.loadScene(p.y.it, grid)]).catch(() => null)))).filter(Boolean);
  return got.length ? [core.composite(got.map((g) => g[0]), grid), core.composite(got.map((g) => g[1]), grid)] : null;
}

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
    const pair = PAIRABLE ? await pairedComposites(grid) : await Promise.all([composite(grid, A), composite(grid, B)]);
    const [a, b] = pair || [];
    if (PAIRABLE && !pair) { // no matching dates: listed, but with nothing to compare
      console.log(`${t.k}${t.n} no same-season pair`);
      all.push({ c: t.c, k: t.k, n: t.n, lat: t.lat, lon: t.lon, haBare: 0, haLoss: 0, haGain: 0, datesA: 0, datesB: 0, top: 0, flag: false });
      continue;
    }
    if (!a || !b) { console.log(`${t.k}${t.n} no clear scene`); continue; }
    const ch = core.detectChange(a, b, grid);
    const haBare = ch.areaHa[1] || 0, haLoss = ch.areaHa[2] || 0, haGain = ch.areaHa[3] || 0;
    // Net loss: farmland that is bare in one season and green in another shows up as both loss and gain,
    // while a landslide, flood deposit or clearing shows up almost only as loss. Validated on 6 cases (verify.html).
    const net = haBare + haLoss - haGain;
    console.log(`${t.k}${t.n} bare ${haBare.toFixed(1)} ha, loss ${haLoss.toFixed(1)} ha, gain ${haGain.toFixed(1)} ha | ${a.dates.join(', ')} | ${b.dates.join(', ')}`);
    // A 120-day window cannot give three seasons, so require several clear dates on both sides instead.
    const enough = a.dates.length >= 2 && b.dates.length >= 2;
    const spots = hotspots(ch, grid);
    // Flag: large net change that is also concentrated somewhere (a 500 m cell with >= 3 ha), or one heavily changed cell (>= 10 ha).
    // Scattered small patches alone do not flag. Thresholds set on the validation cases in data/validation.json.
    const top = spots.length ? spots[0].ha : 0;
    const flag = enough && ((net >= THRESH_HA && top >= SPOT_MIN) || top >= SPOT_BIG);
    all.push({ c: t.c, k: t.k, n: t.n, lat: t.lat, lon: t.lon, haBare: +haBare.toFixed(1), haLoss: +haLoss.toFixed(1), haGain: +(ch.areaHa[3] || 0).toFixed(1), datesA: a.dates.length, datesB: b.dates.length, top, flag, ...(spots.length ? { spots } : {}) });
    if (flag) {
      items.push({
        c: t.c, k: t.k, n: t.n, en: t.en, lat: t.lat, lon: t.lon,
        haBare: +haBare.toFixed(1), haLoss: +haLoss.toFixed(1), haGain: +haGain.toFixed(1), datesA: a.dates.length, datesB: b.dates.length,
        ...(spots.length ? { spots } : {}),
      });
    }
  } catch (e) { failed++; console.log(`${t.k}${t.n} FAILED ${e.message}`); }
}

items.sort((x, y) => (y.haBare + y.haLoss) - (x.haBare + x.haLoss));
const out = {
  generated: now.toISOString(),
  windowB: B, windowA: A,
  thresholdHa: THRESH_HA,
  spotMinHa: SPOT_MIN, spotBigHa: SPOT_BIG,
  rule: '淨變化（新裸露地 + 植被減少 − 植被增加）≥ 門檻，且最集中的 500 公尺範圍至少 3 公頃；或單一 500 公尺範圍淨變化 ≥ 10 公頃',
  counties,
  checked: targets.length, failed,
  note: '衛星初篩結果，不是確認的災害。已用已知事件、大型工程和對照點驗證（verify.html），案例仍少，整體準確度未知，請以現場查證及主管機關公告為準。',
  items,
  all,
};
fs.writeFileSync(OUT, OUT.includes('weekly') ? JSON.stringify(out) : JSON.stringify(out, null, 2) + '\n');
console.log(`${items.length} flagged of ${targets.length}`);
