// Crop-damage run for one event: node tools/agri.mjs danas-2025
// Or a custom event: AGRI_ID=x AGRI_NAME=… AGRI_START=YYYY-MM-DD AGRI_END=YYYY-MM-DD AGRI_REGION="嘉義縣 臺南市麻豆區" node tools/agri.mjs
// Writes data/agri/<id>.json (stats table), cache/agri/<id>/<town>-{pre,post,diff,level}.png and <town>.json (100 m cells),
// and updates data/agri/index.json.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as agri from '../agri-core.js';

const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8'));
const cfg = { ...agri.DEFAULTS, ...read('data/agri-config.json') };
const events = read('data/agri-events.json');
const id = process.argv[2] || process.env.AGRI_ID;
let ev = events.find((e) => e.id === id);
if (!ev && process.env.AGRI_START) {
  ev = { id, name: process.env.AGRI_NAME || id, name_en: process.env.AGRI_NAME_EN || process.env.AGRI_NAME || id, start: process.env.AGRI_START, end: process.env.AGRI_END || process.env.AGRI_START, region: (process.env.AGRI_REGION || '').split(/[\s,]+/).filter(Boolean) };
}
if (!ev || !ev.region?.length) { console.error('unknown event; see data/agri-events.json'); process.exit(1); }

globalThis.AGRI_DEBUG = !!process.env.AGRI_DEBUG;
const rawFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => {
  for (let i = 0; ; i++) {
    let r;
    try { r = await rawFetch(url, opt); } catch (e) { if (i >= 4) throw e; }
    if (r && (r.ok || (r.status !== 429 && r.status < 500) || i >= 4)) return r;
    await new Promise((ok) => setTimeout(ok, 1500 * 2 ** i));
  }
};

const towns = read('data/towns-index.json');
const geo = JSON.parse(fs.readFileSync(path.join(root, 'data', 'towns.geojson'), 'utf8'));
const geomOf = new Map(geo.features.map((f) => [f.properties['名稱'], f.geometry]));
const targets = towns.filter((t) => ev.region.some((r) => r === t.k || r === t.k + t.n));
if (!targets.length) { console.error('region matched no township'); process.exit(1); }

const outDir = path.join(root, 'cache', 'agri', ev.id);
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(path.join(root, 'data', 'agri'), { recursive: true });
const png = (rgba, W, H, file) => sharp(Buffer.from(rgba.buffer), { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 9, palette: true, quality: 90 }).toFile(file);

const rows = [];
for (const t of targets) {
  const t0 = Date.now();
  const geom = geomOf.get(t.k + t.n);
  if (!geom) { console.log(`${t.k}${t.n} no polygon`); continue; }
  try {
    const r = await agri.analyzeTown(t, geom, ev, cfg, { parallel: 3 });
    const errs = r.boxes.filter((b) => b.error);
    if (errs.length) console.log(`  ${errs.length} box errors, e.g. ${errs[0].error}`);
    const done = r.boxes.filter((b) => !b.skipped && !b.error).length;
    console.log(`  boxes: ${done} analysed, ${r.boxes.filter((b) => b.skipped === 'farmland').length} little farmland, ${r.boxes.filter((b) => b.skipped === 'noscene').length} no scene`);
    // Self-check: the table must add up from the same pixels the map shows.
    const s = r.stats, sum = s.levelHa.reduce((a, b) => a + b, 0);
    if (Math.abs(sum - s.cropAssessedHa) > 0.5) throw new Error(`level areas ${sum} != assessed ${s.cropAssessedHa}`);
    const { W, H, layers, cells } = r.mosaic;
    for (const k of Object.keys(layers)) await png(layers[k], W, H, path.join(outDir, `${t.c}-${k}.png`));
    fs.writeFileSync(path.join(outDir, `${t.c}.json`), JSON.stringify(agri.packCells(cells)));
    // Same calendar dates one year earlier, with no event: how much NDVI drop is normal for the season
    // (harvest, ploughing). The gap between the two is the part more likely caused by the event.
    let base = null;
    if (cfg.baseline !== false) {
      const back = (d) => `${+d.slice(0, 4) - 1}${d.slice(4)}`;
      try { base = (await agri.analyzeTown(t, geom, { start: back(ev.start), end: back(ev.end) }, cfg, { parallel: 3 })).stats; } catch (e) { console.log(`  baseline failed ${e.message}`); }
      if (base) console.log(`  same dates a year earlier: ${base.damagedPct}%`);
    }
    rows.push({ c: t.c, k: t.k, n: t.n, en: t.en, lat: t.lat, lon: t.lon, bounds: r.lat.bounds.map((v) => +v.toFixed(6)), nx: r.lat.nx, ny: r.lat.ny, wc: r.wc, stats: s, ...(base ? { base } : {}), boxes: r.boxes });
    console.log(`${t.k}${t.n} crop ${s.cropAssessedHa} ha assessed, damaged ${s.damagedHa} ha (${s.damagedPct}%) ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (e) { console.log(`${t.k}${t.n} FAILED ${e.message}`); }
}

const sumOf = (f) => +rows.reduce((a, r) => a + (f(r.stats) || 0), 0).toFixed(1);
const totals = {
  cropHa: sumOf((s) => s.cropHa), cropAssessedHa: sumOf((s) => s.cropAssessedHa), damagedHa: sumOf((s) => s.damagedHa),
  levelHa: [0, 1, 2, 3].map((k) => sumOf((s) => s.levelHa[k])), cropNoDataHa: sumOf((s) => s.cropNoDataHa), floodHa: sumOf((s) => s.floodHa), skippedCropHa: sumOf((s) => s.skippedCropHa),
};
totals.damagedPct = totals.cropAssessedHa ? +((100 * totals.damagedHa) / totals.cropAssessedHa).toFixed(1) : null;
const bRows = rows.filter((r) => r.base?.cropAssessedHa);
if (bRows.length) {
  const a = bRows.reduce((x, r) => x + r.base.cropAssessedHa, 0), dmg = bRows.reduce((x, r) => x + r.base.damagedHa, 0);
  totals.baseDamagedPct = +((100 * dmg) / a).toFixed(1);
}
const out = { ...ev, config: cfg, generated: new Date().toISOString(), towns: rows, totals };
fs.writeFileSync(path.join(root, 'data', 'agri', `${ev.id}.json`), JSON.stringify(out));
const idxFile = path.join(root, 'data', 'agri', 'index.json');
const idx = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, 'utf8')) : [];
const entry = { id: ev.id, name: ev.name, name_en: ev.name_en, start: ev.start, end: ev.end, region: ev.region, towns: rows.length, damagedHa: totals.damagedHa, damagedPct: totals.damagedPct, baseDamagedPct: totals.baseDamagedPct ?? null, byTown: Object.fromEntries(rows.map((r) => [r.c, [r.stats.damagedPct, r.base?.damagedPct ?? null, r.stats.floodHa]])), generated: out.generated };
fs.writeFileSync(idxFile, JSON.stringify([entry, ...idx.filter((e) => e.id !== ev.id)], null, 1) + '\n');
console.log(`${rows.length}/${targets.length} townships`);
if (!rows.length || !totals.cropAssessedHa) { console.error('nothing assessed'); process.exit(1); }
