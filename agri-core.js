// Earth Diff crop-damage module: compare one Sentinel-2 scene before and one after a typhoon or
// heavy-rain event over the farmland of a township, and grade the NDVI drop into four levels.
// Pure ES module: runs in the browser (custom events) and in Node (tools/agri.mjs).
import * as core from './core.js';

// Defaults; data/agri-config.json overrides them.
export const DEFAULTS = {
  maxCloud: 20,          // % cloud, cloud shadow or no data allowed over a 5 km box before switching to another date
  preDays: 30,           // look for the "before" scene this many days before the event starts
  postDays: 21,          // and the "after" scene this many days after it ends
  minPreNdvi: 0.3,       // farmland greener than this before the event is assessed; lower is bare or fallow
  thresholds: [-0.1, -0.2, -0.35], // NDVI change: >= t0 none, t0..t1 light, t1..t2 moderate, < t2 severe
  boxKm: 5,
  minCropHa: 25,         // skip a 5 km box with less farmland than this inside the township
  cropClasses: [40],     // ESA WorldCover 2021 class 40 = cropland
  floodNdwi: 0,          // after-event NDWI above this, where it was below 0 before, counts as flooded farmland
};

export const LEVELS = [
  { key: 'none', zh: '未受損', en: 'No damage', color: [190, 227, 160] },
  { key: 'light', zh: '輕度', en: 'Light', color: [250, 204, 21] },
  { key: 'moderate', zh: '中度', en: 'Moderate', color: [249, 115, 22] },
  { key: 'severe', zh: '重度', en: 'Severe', color: [220, 38, 38] },
];

// Pixel codes in the 10 m class array.
export const OUT = 0, NODATA = 1, NOTVEG = 2, L0 = 10; // L0 + level (0..3)

const PC = 'https://planetarycomputer.microsoft.com/api';
const nd = (a, b) => (a - b) / (a + b);
const dayMs = 864e5;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const shift = (d, n) => iso(Date.parse(d) + n * dayMs);

// ---------- 5 km lattice over a township ----------
export function lattice(bbox, cfg = DEFAULTS) {
  const [w, s, e, n] = bbox;
  const S = cfg.boxKm * 1000, px = 500;
  const latc = (s + n) / 2;
  const dLat = S / 111320, dLon = S / (111320 * Math.cos((latc * Math.PI) / 180));
  const nx = Math.max(1, Math.ceil((e - w) / dLon - 1e-9)), ny = Math.max(1, Math.ceil((n - s) / dLat - 1e-9));
  const boxes = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const west = w + i * dLon, north = n - j * dLat;
    boxes.push({ i, j, grid: { west, east: west + dLon, north, south: north - dLat, w: px, h: px, pixelM: S / px, lat: north - dLat / 2, lon: west + dLon / 2, sizeKm: cfg.boxKm } });
  }
  return { nx, ny, bounds: [w, n - ny * dLat, w + nx * dLon, n], boxes };
}

// Keep the main body of a township: drop far-off islets (e.g. Toucheng's outlying islands), which would
// stretch the 5 km lattice over open sea. Parts within ~25 km of the largest part are kept.
export function mainBody(geom) {
  if (geom.type !== 'MultiPolygon' || geom.coordinates.length < 2) return geom;
  const box = (poly) => { let w = 180, s = 90, e = -180, n = -90; for (const [x, y] of poly[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); } return [w, s, e, n]; };
  const parts = geom.coordinates.map((p) => ({ p, b: box(p) }));
  const big = parts.reduce((a, q) => ((q.b[2] - q.b[0]) * (q.b[3] - q.b[1]) > (a.b[2] - a.b[0]) * (a.b[3] - a.b[1]) ? q : a));
  const near = (q) => q.b[0] < big.b[2] + 0.25 && q.b[2] > big.b[0] - 0.25 && q.b[1] < big.b[3] + 0.25 && q.b[3] > big.b[1] - 0.25;
  return { type: 'MultiPolygon', coordinates: parts.filter(near).map((q) => q.p) };
}
export function bboxOf(geom) {
  let w = 180, s = 90, e = -180, n = -90;
  for (const poly of geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates) for (const [x, y] of poly[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return [w, s, e, n];
}

// Rasterise a (Multi)Polygon onto a grid: 1 where the pixel centre is inside (even-odd rule, so holes work).
export function rasterize(geom, grid) {
  const { w, h } = grid, mask = new Uint8Array(w * h);
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  const rings = polys.flat();
  const pxLon = (grid.east - grid.west) / w, pxLat = (grid.north - grid.south) / h;
  for (let r = 0; r < h; r++) {
    const y = grid.north - (r + 0.5) * pxLat, xs = [];
    for (const ring of rings) for (let k = 0, m = ring.length - 1; k < ring.length; m = k++) {
      const [x1, y1] = ring[m], [x2, y2] = ring[k];
      if ((y1 > y) !== (y2 > y)) xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - grid.west) / pxLon - 0.5)), c1 = Math.min(w - 1, Math.floor((xs[k + 1] - grid.west) / pxLon - 0.5));
      for (let c = c0; c <= c1; c++) mask[r * w + c] = 1;
    }
  }
  return mask;
}

// ---------- farmland: ESA WorldCover 10 m ----------
async function stac(body, signal) {
  const r = await fetch(core.STAC_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!r.ok) throw new Error(`STAC ${r.status}`);
  return (await r.json()).features;
}
export async function cropland(grid, cfg = DEFAULTS, signal) {
  const { west: w, south: s, east: e, north: n } = grid;
  const feats = await stac({ collections: ['esa-worldcover'], intersects: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] }, limit: 20 }, signal);
  if (!feats.length) throw new Error('no WorldCover tile');
  // WorldCover items carry start_datetime (datetime may be null); use the newest year (2021).
  const when = (f) => f.properties.datetime || f.properties.start_datetime || f.id;
  const latest = feats.reduce((a, f) => (when(f) > a ? when(f) : a), '');
  const out = new Uint8Array(grid.w * grid.h);
  const hist = {};
  for (const f of feats.filter((x) => when(x) === latest)) {
    f.collection ??= 'esa-worldcover';
    const [map] = await core.fetchCrop(f, grid, ['map'], grid.w, signal);
    for (let i = 0; i < out.length; i++) { const v = map[i]; if (v) { hist[v] = (hist[v] || 0) + 1; if (cfg.cropClasses.includes(v)) out[i] = 1; } }
  }
  return { mask: out, version: String(latest).slice(0, 4), hist, items: feats.length };
}

// ---------- scene choice: nearest the event, switch when too cloudy ----------
// side 'pre' prefers the latest date before the event, 'post' the earliest after.
export async function pickScene(grid, start, end, side, cfg = DEFAULTS, signal) {
  const tried = [];
  for (const widen of [1, 2]) {
    const s = side === 'pre' ? shift(end, -(Date.parse(end) - Date.parse(start)) / dayMs * widen) : start;
    const e = side === 'post' ? shift(start, (Date.parse(end) - Date.parse(start)) / dayMs * widen) : end;
    const items = (await core.searchScenes(grid, s, e, { maxCloud: 80, limit: 60, landsat: false, signal }))
      .filter((f) => !tried.some((t) => t.id === f.id))
      .sort((a, b) => (side === 'pre' ? b.properties.datetime.localeCompare(a.properties.datetime) : a.properties.datetime.localeCompare(b.properties.datetime)));
    for (let k = 0; k < items.length && tried.length < 16; k += 4) {
      const batch = items.slice(k, k + 4);
      const clouds = await Promise.all(batch.map((it) => core.localCloud(it, grid, signal).catch(() => 1)));
      for (let q = 0; q < batch.length; q++) {
        const it = batch[q];
        tried.push({ id: it.id, date: it.properties.datetime.slice(0, 10), cloud: Math.round(clouds[q] * 100) });
      }
      const ok = tried.find((t) => t.cloud <= cfg.maxCloud);
      if (ok) return { item: items.find((f) => f.id === ok.id) || batch.find((f) => f.id === ok.id), info: { ...ok, switched: tried.indexOf(ok) > 0, widened: widen > 1, tried: tried.length } };
    }
  }
  if (!tried.length) return null;
  // Nothing clear enough: use the least cloudy one tried and say so.
  const best = tried.slice().sort((a, b) => a.cloud - b.cloud)[0];
  const items = await core.searchScenes(grid, best.date, best.date, { maxCloud: 100, landsat: false, signal });
  const item = items.find((f) => f.id === best.id) || items[0];
  return item ? { item, info: { ...best, switched: true, overCloud: true, tried: tried.length } } : null;
}

// ---------- one 5 km box ----------
export function classify(pre, post, inTown, crop, cfg = DEFAULTS) {
  const n = inTown.length, cls = new Uint8Array(n), ndPre = new Float32Array(n).fill(NaN), ndPost = new Float32Array(n).fill(NaN), flood = new Uint8Array(n);
  const [t0, t1, t2] = cfg.thresholds;
  for (let i = 0; i < n; i++) {
    if (!inTown[i]) continue;
    const okA = pre.clear[i] && !(pre.red[i] + pre.green[i] + pre.blue[i] < 0.09 && pre.nir[i] < 0.12);
    const okB = post.clear[i] && !(post.red[i] + post.green[i] + post.blue[i] < 0.09 && post.nir[i] < 0.12);
    if (okA) ndPre[i] = nd(pre.nir[i], pre.red[i]);
    if (okB) ndPost[i] = nd(post.nir[i], post.red[i]);
    if (!okA || !okB) { cls[i] = NODATA; continue; }
    // Standing water after the event where there was none before (NDWI = (green - NIR) / (green + NIR)).
    if (nd(post.green[i], post.nir[i]) > cfg.floodNdwi && nd(pre.green[i], pre.nir[i]) < 0) flood[i] = 1;
    if (ndPre[i] < cfg.minPreNdvi) { cls[i] = NOTVEG; continue; }
    const d = ndPost[i] - ndPre[i];
    cls[i] = L0 + (d >= t0 ? 0 : d >= t1 ? 1 : d >= t2 ? 2 : 3);
  }
  return { cls, ndPre, ndPost, flood };
}

export async function analyzeBox(box, geom, cfg, ev, signal) {
  const grid = box.grid;
  const inTown = rasterize(geom, grid);
  let townPx = 0;
  for (let i = 0; i < inTown.length; i++) townPx += inTown[i];
  if (!townPx) return { i: box.i, j: box.j, empty: true };
  const crop = await cropland(grid, cfg, signal);
  let cropPx = 0;
  for (let i = 0; i < inTown.length; i++) if (inTown[i] && crop.mask[i]) cropPx++;
  const pxHa = (grid.pixelM * grid.pixelM) / 10000;
  const base = { i: box.i, j: box.j, townHa: +(townPx * pxHa).toFixed(2), cropHa: +(cropPx * pxHa).toFixed(2), wc: crop.version };
  if (globalThis.AGRI_DEBUG) console.log('worldcover', box.i, box.j, crop.items, crop.version, JSON.stringify(crop.hist));
  if (cropPx * pxHa < cfg.minCropHa) return { ...base, skipped: 'farmland' };
  const preEnd = shift(ev.start, -1), postStart = shift(ev.end, 1);
  const [a, b] = await Promise.all([
    pickScene(grid, shift(ev.start, -cfg.preDays), preEnd, 'pre', cfg, signal),
    pickScene(grid, postStart, shift(ev.end, cfg.postDays), 'post', cfg, signal),
  ]);
  if (!a || !b) return { ...base, skipped: 'noscene', pre: a?.info, post: b?.info };
  const [A, B] = await Promise.all([core.loadScene(a.item, grid, signal), core.loadScene(b.item, grid, signal)]);
  const { cls, ndPre, ndPost, flood } = classify(A, B, inTown, crop.mask, cfg);
  return { ...base, pre: a.info, post: b.info, cls, ndPre, ndPost, flood, crop: crop.mask, grid };
}

// ---------- township statistics (10 m pixels) ----------
export function townStats(boxes) {
  const s = { townHa: 0, cropHa: 0, skippedCropHa: 0, cropAnalyzedHa: 0, cropNoDataHa: 0, cropNotVegHa: 0, cropAssessedHa: 0, levelHa: [0, 0, 0, 0], otherVegHa: 0, otherDamagedHa: 0, floodHa: 0 };
  for (const b of boxes) {
    if (b.empty || b.error) continue;
    s.townHa += b.townHa; s.cropHa += b.cropHa;
    if (!b.cls) { s.skippedCropHa += b.cropHa; continue; }
    const pxHa = (b.grid.pixelM * b.grid.pixelM) / 10000;
    for (let i = 0; i < b.cls.length; i++) {
      const k = b.cls[i];
      if (k === OUT) continue;
      if (b.crop[i]) {
        s.cropAnalyzedHa += pxHa;
        if (b.flood?.[i]) s.floodHa += pxHa;
        if (k === NODATA) s.cropNoDataHa += pxHa;
        else if (k === NOTVEG) s.cropNotVegHa += pxHa;
        else { s.cropAssessedHa += pxHa; s.levelHa[k - L0] += pxHa; }
      } else if (k >= L0) {
        s.otherVegHa += pxHa;
        if (k - L0 >= 2) s.otherDamagedHa += pxHa;
      }
    }
  }
  const r = (v) => +v.toFixed(1);
  const damaged = s.levelHa[1] + s.levelHa[2] + s.levelHa[3];
  return {
    townHa: r(s.townHa), cropHa: r(s.cropHa), skippedCropHa: r(s.skippedCropHa), cropAnalyzedHa: r(s.cropAnalyzedHa),
    cropNoDataHa: r(s.cropNoDataHa), cropNotVegHa: r(s.cropNotVegHa), cropAssessedHa: r(s.cropAssessedHa),
    levelHa: s.levelHa.map(r), damagedHa: r(damaged),
    damagedPct: s.cropAssessedHa ? +((100 * damaged) / s.cropAssessedHa).toFixed(1) : null,
    severePct: s.cropAssessedHa ? +((100 * (s.levelHa[2] + s.levelHa[3])) / s.cropAssessedHa).toFixed(1) : null,
    floodHa: r(s.floodHa),
    otherVegHa: r(s.otherVegHa), otherDamagedPct: s.otherVegHa ? +((100 * s.otherDamagedHa) / s.otherVegHa).toFixed(1) : null,
  };
}

// ---------- mosaics for display (20 m) and 100 m cells for clicking ----------
const ramp = (v) => { // NDVI -0.1..0.9: brown -> yellow -> green
  const t = Math.max(0, Math.min(1, (v + 0.1) / 1));
  const stops = [[140, 81, 10], [223, 194, 125], [246, 232, 160], [166, 217, 106], [26, 152, 80], [0, 104, 55]];
  const x = t * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(x)), f = x - k;
  return stops[k].map((c, q) => Math.round(c + (stops[k + 1][q] - c) * f));
};
const diverge = (d) => { // NDVI change -0.5..+0.5: red -> white -> green
  const t = Math.max(-1, Math.min(1, d / 0.5));
  return t < 0 ? [255, Math.round(255 * (1 + t * 0.85)), Math.round(255 * (1 + t * 0.9))] : [Math.round(255 * (1 - t * 0.85)), Math.round(255 * (1 - t * 0.4)), Math.round(255 * (1 - t * 0.85))];
};

// Returns RGBA layers for the township's lattice at `scale` (2 = 20 m) and the 100 m cell table.
export function mosaic(lat, boxes, scale = 2) {
  const bw = 500 / scale, W = lat.nx * bw, H = lat.ny * bw;
  const layers = { pre: new Uint8ClampedArray(W * H * 4), post: new Uint8ClampedArray(W * H * 4), diff: new Uint8ClampedArray(W * H * 4), level: new Uint8ClampedArray(W * H * 4), flood: new Uint8ClampedArray(W * H * 4) };
  const CW = lat.nx * 50, CH = lat.ny * 50;
  const cells = { cw: CW, ch: CH, pre: new Int8Array(CW * CH).fill(-128), post: new Int8Array(CW * CH).fill(-128), d: new Int8Array(CW * CH).fill(-128), crop: new Uint8Array(CW * CH), dmg: new Uint8Array(CW * CH).fill(255) };
  const put = (arr, o, [r, g, b], a = 255) => { arr[o] = r; arr[o + 1] = g; arr[o + 2] = b; arr[o + 3] = a; };
  for (const b of boxes) {
    if (!b.cls) continue;
    const n = 500;
    for (let y = 0; y < bw; y++) for (let x = 0; x < bw; x++) {
      let sp = 0, cp = 0, sq = 0, cq = 0, sd = 0, cd = 0, cnt = [0, 0, 0, 0], crop = 0, inside = 0, fl = 0;
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const i = (y * scale + dy) * n + x * scale + dx, k = b.cls[i];
        if (k === OUT) continue;
        inside++;
        if (b.ndPre[i] === b.ndPre[i]) { sp += b.ndPre[i]; cp++; }
        if (b.ndPost[i] === b.ndPost[i]) { sq += b.ndPost[i]; cq++; }
        if (k >= L0) { sd += b.ndPost[i] - b.ndPre[i]; cd++; }
        if (b.crop[i]) { crop++; if (k >= L0) cnt[k - L0]++; if (b.flood?.[i]) fl++; }
      }
      if (!inside) continue;
      const o = (((b.j * bw + y) * W) + b.i * bw + x) * 4;
      if (cp) put(layers.pre, o, ramp(sp / cp));
      if (cq) put(layers.post, o, ramp(sq / cq));
      if (cd) put(layers.diff, o, diverge(sd / cd));
      const tot = cnt[0] + cnt[1] + cnt[2] + cnt[3];
      if (tot) { let best = 0; for (let q = 1; q < 4; q++) if (cnt[q] >= cnt[best]) best = q; put(layers.level, o, LEVELS[best].color); }
      else if (crop) put(layers.level, o, [150, 150, 150], 110);
      if (fl) put(layers.flood, o, [37, 99, 235]); else if (crop) put(layers.flood, o, [210, 210, 210], 90);
    }
    // 100 m cells
    for (let cy = 0; cy < 50; cy++) for (let cx = 0; cx < 50; cx++) {
      let sp = 0, cp = 0, sq = 0, cq = 0, sdc = 0, cdc = 0, sda = 0, cda = 0, crop = 0, inside = 0, dmg = 0;
      for (let dy = 0; dy < 10; dy++) for (let dx = 0; dx < 10; dx++) {
        const i = (cy * 10 + dy) * n + cx * 10 + dx, k = b.cls[i];
        if (k === OUT) continue;
        inside++;
        if (b.ndPre[i] === b.ndPre[i]) { sp += b.ndPre[i]; cp++; }
        if (b.ndPost[i] === b.ndPost[i]) { sq += b.ndPost[i]; cq++; }
        if (k >= L0) { const d = b.ndPost[i] - b.ndPre[i]; sda += d; cda++; if (b.crop[i]) { sdc += d; cdc++; if (k > L0) dmg++; } }
        if (b.crop[i]) crop++;
      }
      if (!inside) continue;
      const o = (b.j * 50 + cy) * CW + b.i * 50 + cx;
      const q = (v) => Math.max(-127, Math.min(127, Math.round(v * 100)));
      if (cp) cells.pre[o] = q(sp / cp);
      if (cq) cells.post[o] = q(sq / cq);
      if (cdc >= 5) cells.d[o] = q(sdc / cdc); else if (cda) cells.d[o] = q(sda / cda);
      cells.crop[o] = Math.round((100 * crop) / 100);
      if (cdc) cells.dmg[o] = Math.round((100 * dmg) / cdc);
    }
  }
  return { W, H, layers, cells };
}

// base64 helpers shared by Node and browser
export function b64(u8) {
  const v = new Uint8Array(u8.buffer, u8.byteOffset, u8.byteLength);
  if (typeof Buffer !== 'undefined') return Buffer.from(v).toString('base64');
  let s = ''; for (let i = 0; i < v.length; i += 0x8000) s += String.fromCharCode.apply(null, v.subarray(i, i + 0x8000));
  return btoa(s);
}
export function unb64(s, T = Uint8Array) {
  const bin = typeof Buffer !== 'undefined' ? Buffer.from(s, 'base64') : Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const u8 = new Uint8Array(bin.length); u8.set(bin);
  return new T(u8.buffer);
}
export const packCells = (c) => ({ cw: c.cw, ch: c.ch, pre: b64(c.pre), post: b64(c.post), d: b64(c.d), crop: b64(c.crop), dmg: b64(c.dmg) });
export const unpackCells = (c) => (typeof c.pre !== 'string' ? c : { cw: c.cw, ch: c.ch, pre: unb64(c.pre, Int8Array), post: unb64(c.post, Int8Array), d: unb64(c.d, Int8Array), crop: unb64(c.crop), dmg: unb64(c.dmg) });

// Whole township: lattice, every box, stats, mosaic. onBox(done, total) reports progress.
export async function analyzeTown(town, geom, ev, cfg = DEFAULTS, { onBox, signal, parallel = 3, keep = false } = {}) {
  geom = mainBody(geom);
  const lat = lattice(bboxOf(geom), cfg);
  const boxes = new Array(lat.boxes.length);
  let next = 0, done = 0;
  const worker = async () => {
    while (next < lat.boxes.length) {
      const k = next++;
      try { boxes[k] = await analyzeBox(lat.boxes[k], geom, cfg, ev, signal); }
      catch (e) { if (signal?.aborted) throw e; boxes[k] = { i: lat.boxes[k].i, j: lat.boxes[k].j, error: String(e.message || e) }; }
      onBox?.(++done, lat.boxes.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, lat.boxes.length) }, worker));
  const stats = townStats(boxes);
  const m = mosaic(lat, boxes);
  const meta = boxes.filter((b) => !b.empty).map((b) => ({ i: b.i, j: b.j, townHa: b.townHa, cropHa: b.cropHa, ...(b.skipped ? { skipped: b.skipped } : {}), ...(b.error ? { error: b.error } : {}), ...(b.pre ? { pre: b.pre } : {}), ...(b.post ? { post: b.post } : {}) }));
  return { lat, stats, mosaic: m, boxes: meta, wc: boxes.find((b) => b.wc)?.wc, ...(keep ? { raw: boxes } : {}) };
}

// Pixel by pixel against the same dates a year earlier (same lattice): farmland damaged this time
// that was undamaged then is "new" damage; damaged both times is likely seasonal (harvest, ploughing).
export function compareYears(lat, now, before, scale = 2) {
  const bw = 500 / scale, W = lat.nx * bw, H = lat.ny * bw;
  const layer = new Uint8ClampedArray(W * H * 4);
  let both = 0, fresh = 0, seasonal = 0, px = 0;
  for (let k = 0; k < now.length; k++) {
    const a = now[k], b = before[k];
    if (!a?.cls || !b?.cls) continue;
    const pxHa = (a.grid.pixelM * a.grid.pixelM) / 10000;
    px = pxHa;
    const lv = new Int8Array(a.cls.length).fill(-1);
    for (let i = 0; i < a.cls.length; i++) {
      if (!a.crop[i] || a.cls[i] < L0 || b.cls[i] < L0) continue;
      both++;
      const dn = a.cls[i] > L0, db = b.cls[i] > L0;
      if (dn && !db) { fresh++; lv[i] = 2; } else if (dn && db) { seasonal++; lv[i] = 1; } else lv[i] = 0;
    }
    for (let y = 0; y < bw; y++) for (let x = 0; x < bw; x++) {
      const c = [0, 0, 0];
      let any = false;
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) { const v = lv[(y * scale + dy) * 500 + x * scale + dx]; if (v >= 0) { c[v]++; any = true; } }
      if (!any) continue;
      const o = (((a.j * bw + y) * W) + a.i * bw + x) * 4;
      const col = c[2] >= c[1] && c[2] >= c[0] ? [220, 38, 38, 255] : c[1] >= c[0] ? [150, 150, 150, 170] : [190, 227, 160, 200];
      layer[o] = col[0]; layer[o + 1] = col[1]; layer[o + 2] = col[2]; layer[o + 3] = col[3];
    }
  }
  const r = (v) => +(v * px).toFixed(1);
  return { layer, W, H, stats: both ? { bothHa: r(both), newHa: r(fresh), seasonalHa: r(seasonal), newPct: +((100 * fresh) / both).toFixed(1) } : null };
}
