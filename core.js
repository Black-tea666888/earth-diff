// Earth Diff core: find Sentinel-2 scenes, fetch server-side crops from
// Microsoft Planetary Computer, and classify land-cover change.
// Pure ES module with no dependencies: runs in the browser and in Node.

// Message language for progress and error text. The web app sets this;
// Node tools keep the default (Chinese).
export const coreLang = { lang: 'zh' };
const tx = (zh, en) => (coreLang.lang === 'en' ? en : zh);

const PC = 'https://planetarycomputer.microsoft.com/api';
export const STAC_URL = `${PC}/stac/v1/search`;
const S2 = 'sentinel-2-l2a';
const LANDSAT = 'landsat-c2-l2'; // Landsat 8 and 9, 30 m, since 2013
const MAX_PX = 500; // cap output size so a crop stays ~1–3 MB

// Bands fetched per scene, in this order: blue, green, red, NIR, SWIR, quality.
const BANDS = {
  [S2]: ['B02', 'B03', 'B04', 'B08', 'B11', 'SCL'],
  [LANDSAT]: ['blue', 'green', 'red', 'nir08', 'swir16', 'qa_pixel'],
};
const isLandsat = (item) => item.collection === LANDSAT;
// Short sensor label for display: S2A / S2B / S2C / L8 / L9.
export function sensorOf(item) {
  const p = String(item.properties.platform || '').toLowerCase();
  if (p.startsWith('landsat-')) return `L${p.slice(8)}`;
  const m = /sentinel-2([abc])/.exec(p);
  return m ? `S2${m[1].toUpperCase()}` : (isLandsat(item) ? 'L' : 'S2');
}

// ---------- grid ----------
export function makeGrid(lat, lon, sizeKm) {
  const S = sizeKm * 1000;
  const n = Math.min(MAX_PX, Math.round(S / 10));
  const dLat = S / 111320;
  const dLon = S / (111320 * Math.cos((lat * Math.PI) / 180));
  return {
    lat, lon, sizeKm, w: n, h: n, pixelM: S / n,
    west: lon - dLon / 2, east: lon + dLon / 2,
    south: lat - dLat / 2, north: lat + dLat / 2,
  };
}
export const gridBbox = (g) => [g.west, g.south, g.east, g.north];

// ---------- STAC search ----------
// Sentinel-2 (10 m, since 2017) and Landsat 8/9 (30 m, since 2013) are both
// searched; Landsat fills cloudy years and reaches further back. A failed
// Landsat search never blocks Sentinel-2.
async function searchOne(collection, grid, start, end, { maxCloud, limit, signal }) {
  const [w, s, e, n] = gridBbox(grid);
  const query = { 'eo:cloud_cover': { lt: maxCloud } };
  if (collection === LANDSAT) query.platform = { in: ['landsat-8', 'landsat-9'] };
  const body = {
    collections: [collection],
    // the whole box must lie inside the scene's footprint
    intersects: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
    datetime: `${start}T00:00:00Z/${end}T23:59:59Z`,
    query,
    sortby: [{ field: 'eo:cloud_cover', direction: 'asc' }],
    limit,
  };
  const r = await fetch(STAC_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  if (!r.ok) throw new Error(tx(`衛星目錄搜尋失敗（${r.status}）`, `Satellite catalogue search failed (${r.status})`));
  const { features } = await r.json();
  for (const f of features) f.collection ??= collection;
  return features;
}
export async function searchScenes(grid, start, end, { maxCloud = 60, limit = 60, signal, landsat = true } = {}) {
  const opts = { maxCloud, limit, signal };
  const [s2, ls] = await Promise.all([
    searchOne(S2, grid, start, end, opts),
    landsat ? searchOne(LANDSAT, grid, start, end, opts).catch((e) => { if (signal?.aborted) throw e; return []; }) : [],
  ]);
  // Overlapping tiles give the same acquisition twice: keep one per sensor and date.
  const seen = new Set();
  return [...s2, ...ls]
    .sort((a, b) => a.properties['eo:cloud_cover'] - b.properties['eo:cloud_cover'])
    .filter((f) => {
      const key = `${f.collection}:${f.properties.datetime.slice(0, 10)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// ---------- crop fetching ----------
function cropUrl(item, grid, assets, size = grid.w) {
  const bbox = gridBbox(grid).map((v) => v.toFixed(6)).join(',');
  const q = new URLSearchParams({ collection: item.collection || S2, item: item.id });
  for (const a of assets) q.append('assets', a);
  return `${PC}/data/v1/item/bbox/${bbox}/${size}x${size}.npy?${q}`;
}

// Minimal .npy reader (v1/v2, little-endian, C order).
export function parseNpy(buf) {
  const u8 = new Uint8Array(buf);
  const major = u8[6];
  const dv = new DataView(buf);
  const hlen = major === 1 ? dv.getUint16(8, true) : dv.getUint32(8, true);
  const off = major === 1 ? 10 : 12;
  const header = new TextDecoder().decode(u8.subarray(off, off + hlen));
  const descr = /'descr':\s*'([^']+)'/.exec(header)[1];
  const shape = /'shape':\s*\(([^)]*)\)/.exec(header)[1].split(',').filter((s) => s.trim()).map(Number);
  const T = { '<u1': Uint8Array, '|u1': Uint8Array, '<u2': Uint16Array, '<i2': Int16Array,
    '<f4': Float32Array, '<f8': Float64Array, '<i4': Int32Array, '<u4': Uint32Array }[descr];
  if (!T) throw new Error(`unsupported npy dtype ${descr}`);
  const start = off + hlen;
  const count = shape.reduce((a, b) => a * b, 1);
  const data = new T(buf.slice(start, start + count * T.BYTES_PER_ELEMENT));
  return { shape, data };
}

export async function fetchCrop(item, grid, assets, size, signal) {
  const r = await fetch(cropUrl(item, grid, assets, size), { signal });
  if (!r.ok) throw new Error(tx(`影像裁切失敗（${r.status}）`, `Image crop failed (${r.status})`));
  const { shape, data } = parseNpy(await r.arrayBuffer());
  const plane = shape[1] * shape[2];
  return Array.from({ length: assets.length }, (_, b) => data.subarray(b * plane, (b + 1) * plane));
}

// SCL classes treated as unusable: no data, saturated, cloud shadow,
// cloud medium/high probability, thin cirrus.
const BAD_SCL = new Set([0, 1, 3, 8, 9, 10]);
// Landsat QA_PIXEL bits 0–4: fill, dilated cloud, cirrus, cloud, cloud shadow.
const BAD_QA = 0b11111;
const badPixel = (item, q) => (isLandsat(item) ? (q & BAD_QA) !== 0 : BAD_SCL.has(q));

// Cheap check on a 64×64 quality thumbnail: fraction of cloud / shadow / no data.
export async function localCloud(item, grid, signal) {
  const [qa] = await fetchCrop(item, grid, [BANDS[item.collection || S2][5]], 64, signal);
  let bad = 0;
  for (let i = 0; i < qa.length; i++) if (badPixel(item, qa[i])) bad++;
  return bad / qa.length;
}

// Sentinel-2: since processing baseline 04.00 (Jan 2022) L2A DNs carry a
// +1000 offset. Landsat Collection 2 L2: reflectance = DN × 0.0000275 − 0.2.
function toReflectance(dn, item) {
  const out = new Float32Array(dn.length);
  if (isLandsat(item)) {
    for (let i = 0; i < dn.length; i++) out[i] = dn[i] === 0 ? NaN : dn[i] * 0.0000275 - 0.2;
    return out;
  }
  const off = parseFloat(item.properties['s2:processing_baseline']) >= 4 ? 1000 : 0;
  for (let i = 0; i < dn.length; i++) out[i] = dn[i] === 0 ? NaN : (dn[i] - off) / 10000;
  return out;
}

export async function loadScene(item, grid, signal) {
  const bands = await fetchCrop(item, grid, BANDS[item.collection || S2], grid.w, signal);
  const [blue, green, red, nir, swir] = bands.slice(0, 5).map((b) => toReflectance(b, item));
  const qa = bands[5];
  const n = grid.w * grid.h;
  const clear = new Uint8Array(n);
  let nClear = 0;
  for (let i = 0; i < n; i++) {
    if (!badPixel(item, qa[i]) && red[i] === red[i]) { clear[i] = 1; nClear++; }
  }
  return {
    id: item.id,
    date: item.properties.datetime.slice(0, 10),
    sensor: sensorOf(item),
    tileCloud: item.properties['eo:cloud_cover'],
    clearFrac: nClear / n,
    blue, green, red, nir, swir, clear,
  };
}

// Pick up to `want` scenes that are clear over *this* box (tile-level cloud %
// can be misleading), load them, and merge them into one composite.
export async function buildComposite(items, grid, { tries = 30, want = 8, perQuarter = 2, onProgress, signal } = {}) {
  const cands = items.slice(0, tries);
  onProgress?.(tx(`檢查 ${cands.length} 張影像在這個範圍的雲量…`, `Checking cloud cover of ${cands.length} scenes over this area…`));
  const bads = await Promise.all(cands.map((it) =>
    localCloud(it, grid, signal).catch((e) => { if (signal?.aborted) throw e; return 1; })));
  // Clearest first, but spread across the period: at most `perQuarter`
  // scenes from any one calendar quarter, so every season is represented.
  const byQ = new Map();
  const chosen = [];
  cands
    .map((item, i) => ({ item, bad: bads[i] }))
    .filter((c) => c.bad < 0.5)
    // Prefer Sentinel-2's sharper 10 m pixels; Landsat fills the gaps.
    .sort((a, b) => (a.bad + (isLandsat(a.item) ? 0.12 : 0)) - (b.bad + (isLandsat(b.item) ? 0.12 : 0)))
    .forEach(({ item }) => {
      const d = item.properties.datetime;
      const q = `${d.slice(0, 4)}Q${Math.floor((+d.slice(5, 7) - 1) / 3)}`;
      if (chosen.length >= want || (byQ.get(q) || 0) >= perQuarter) return;
      byQ.set(q, (byQ.get(q) || 0) + 1);
      chosen.push(item);
    });
  if (!chosen.length) return null;
  onProgress?.(tx(`下載 ${chosen.length} 張影像…`, `Downloading ${chosen.length} scenes…`));
  // One failed download shouldn't sink the whole composite.
  const got = await Promise.allSettled(chosen.map((it) => loadScene(it, grid, signal)));
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  const scenes = got.filter((g) => g.status === 'fulfilled').map((g) => g.value);
  if (!scenes.length) throw got.find((g) => g.status === 'rejected').reason;
  return composite(scenes, grid);
}

// Greenest-pixel composite: for each pixel, keep the clear observation with
// the highest NDVI. A crop that was green at any point in the period counts
// as vegetated, so harvest cycles don't show up as change; buildings and
// bare ground are never green, so real change survives.
export function composite(scenes, grid) {
  const n = grid.w * grid.h;
  const out = { blue: new Float32Array(n).fill(NaN), green: new Float32Array(n).fill(NaN),
    red: new Float32Array(n).fill(NaN), nir: new Float32Array(n).fill(NaN),
    swir: new Float32Array(n).fill(NaN), clear: new Uint8Array(n) };
  // Pixels that are open water in most clear looks (sea, lakes) use the most
  // watery observation instead: over water the "greenest" look is glint,
  // algae or a cloud edge, which shows up as fake vegetation change.
  const seen = new Uint8Array(n), wet = new Uint8Array(n);
  for (const s of scenes) {
    for (let i = 0; i < n; i++) {
      if (!s.clear[i]) continue;
      seen[i]++;
      // Loose test so shallow reefs and seagrass (slightly green, dim NIR) count as water too.
      if (nd(s.green[i], s.nir[i]) > 0.1 && s.nir[i] < 0.15) wet[i]++;
    }
  }
  const best = new Float32Array(n).fill(-Infinity);
  let nClear = 0;
  for (const s of scenes) {
    for (let i = 0; i < n; i++) {
      if (!s.clear[i]) continue;
      const v = wet[i] * 2 > seen[i] ? nd(s.green[i], s.nir[i]) : nd(s.nir[i], s.red[i]);
      if (v > best[i]) {
        if (!out.clear[i]) { out.clear[i] = 1; nClear++; }
        best[i] = v;
        out.blue[i] = s.blue[i]; out.green[i] = s.green[i]; out.red[i] = s.red[i];
        out.nir[i] = s.nir[i]; out.swir[i] = s.swir[i];
      }
    }
  }
  // "2025-03-25 S2B": date plus the satellite that took it.
  const dates = scenes.map((s) => (s.sensor ? `${s.date} ${s.sensor}` : s.date)).sort();
  const quarters = new Set(dates.map((d) => Math.floor((+d.slice(5, 7) - 1) / 3))).size;
  // Fewer than 4 looks or fewer than 3 seasons: crop cycles may read as change.
  const wetMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) wetMask[i] = wet[i] * 2 > seen[i] ? 1 : 0;
  return { ...out, wet: wetMask, dates, quarters, reliable: dates.length >= 4 && quarters >= 3, clearFrac: nClear / n };
}

// Share of comparable (clear) pixels that are clearly vegetated (NDVI > 0.4).
// Open water never counts: over dark sea both bands are near zero, so noise alone can push NDVI past 0.4.
export function greenCover(comp) {
  let clear = 0, green = 0;
  for (let i = 0; i < comp.clear.length; i++) {
    if (!comp.clear[i]) continue;
    clear++;
    if (comp.wet?.[i] || nd(comp.green[i], comp.nir[i]) >= 0) continue;
    if (nd(comp.nir[i], comp.red[i]) > 0.4) green++;
  }
  return clear ? green / clear : NaN;
}

// ---------- change detection ----------
export const CLASSES = [
  null,
  { key: 'built', label: '新開發／裸露地', en: 'New construction / bare soil', color: [239, 68, 68] },
  { key: 'vegloss', label: '植被減少', en: 'Vegetation loss', color: [250, 204, 21] },
  { key: 'veggain', label: '植被增加', en: 'Vegetation gain', color: [34, 197, 94] },
  { key: 'watergain', label: '新增水體', en: 'New water', color: [59, 130, 246] },
  { key: 'waterloss', label: '水體消失（填平或被覆蓋，例如光電板）', en: 'Water loss', color: [217, 70, 239] },
];

const nd = (a, b) => (a - b) / (a + b);

export function detectChange(A, B, grid, { thr = 0.25 } = {}) {
  const n = grid.w * grid.h;
  const cls = new Uint8Array(n);
  let compared = 0;
  for (let i = 0; i < n; i++) {
    if (!A.clear[i] || !B.clear[i]) continue;
    compared++;
    const v0 = nd(A.nir[i], A.red[i]), v1 = nd(B.nir[i], B.red[i]);       // NDVI
    const w0 = nd(A.green[i], A.nir[i]), w1 = nd(B.green[i], B.nir[i]);   // NDWI
    const b0 = nd(A.swir[i], A.nir[i]), b1 = nd(B.swir[i], B.nir[i]);     // NDBI
    const dv = v1 - v0;
    // Building / terrain shadows are dark and give noisy indices: skip them.
    const dark0 = A.red[i] + A.green[i] + A.blue[i] < 0.09 && A.nir[i] < 0.12;
    const dark1 = B.red[i] + B.green[i] + B.blue[i] < 0.09 && B.nir[i] < 0.12;
    const water0 = w0 > 0.2 && A.nir[i] < 0.1, water1 = w1 > 0.2 && B.nir[i] < 0.1;
    if (water1 && w0 < 0 && !dark0) cls[i] = 4;
    else if (water0 && w1 < 0 && !dark1) cls[i] = 5;
    else if (dark0 || dark1) continue;
    // Water most of the year in either period (sea, reefs, lakes): only the
    // water classes above apply, never vegetation or construction.
    else if (A.wet?.[i] || B.wet?.[i]) continue;
    else if (v0 > 0.4 && dv < -thr && v1 < 0.3) cls[i] = b1 - b0 > 0.1 ? 1 : 2;
    else if (v1 > 0.4 && dv > thr) cls[i] = 3;
  }
  denoise(cls, grid.w, grid.h);
  const pxHa = (grid.pixelM * grid.pixelM) / 10000;
  const counts = CLASSES.map(() => 0);
  for (let i = 0; i < n; i++) counts[cls[i]]++;
  return {
    cls,
    comparedFrac: compared / n,
    areaHa: counts.map((c) => c * pxHa),
    changedFrac: compared ? (n - counts[0]) / compared : 0,
  };
}

// Drop isolated pixels: keep a change pixel only if >=3 of its 8 neighbours
// share its class. Removes speckle from slight misregistration.
function denoise(cls, w, h) {
  const src = cls.slice();
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const i = r * w + c, k = src[i];
      if (!k) continue;
      let same = 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (rr >= 0 && rr < h && cc >= 0 && cc < w && src[rr * w + cc] === k) same++;
      }
      if (same < 3) cls[i] = 0;
    }
  }
}

// ---------- rendering to RGBA ----------
// True colour with a fixed 0–0.25 reflectance stretch and mild gamma, so the
// two dates are directly comparable (no per-image auto-contrast).
export function rgbaTrueColor(scene, grid) {
  const n = grid.w * grid.h, out = new Uint8ClampedArray(n * 4);
  const s = (v) => (v === v ? 255 * Math.pow(Math.max(0, Math.min(1, v / 0.25)), 1 / 1.6) : 0);
  for (let i = 0; i < n; i++) {
    const ok = scene.red[i] === scene.red[i];
    out[i * 4] = s(scene.red[i]); out[i * 4 + 1] = s(scene.green[i]); out[i * 4 + 2] = s(scene.blue[i]);
    out[i * 4 + 3] = ok ? 255 : 0;
  }
  return out;
}

export function rgbaChange(change, grid, alpha = 200) {
  const n = grid.w * grid.h, out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const k = change.cls[i];
    if (!k) continue;
    const [r, g, b] = CLASSES[k].color;
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = alpha;
  }
  return out;
}
