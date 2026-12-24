// Ground heights for a box, from the Copernicus 30 m elevation model (surface heights: roofs and tree tops count).
// Runs in the browser for any place, and in Node to prepare every township (tools/heights.mjs).
import { gridBbox, parseNpy } from './core.js';

const PC = 'https://planetarycomputer.microsoft.com/api';
const COLLECTION = 'cop-dem-glo-30';
export const HEIGHT_N = 128; // samples per side: about 39 m apart in a 5 km box, close to the source's 30 m

export async function fetchHeights(grid, { signal, n = HEIGHT_N } = {}) {
  const bbox = gridBbox(grid);
  const s = await fetch(`${PC}/stac/v1/search`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal,
    body: JSON.stringify({ collections: [COLLECTION], bbox, limit: 4 }) });
  if (!s.ok) throw new Error(`STAC ${s.status}`);
  const items = (await s.json()).features;
  if (!items.length) throw new Error('no elevation here');
  const out = new Float32Array(n * n), got = new Uint8Array(n * n);
  // Tiles are 1° wide, so a box can lie across two or four of them.
  for (const it of items) {
    const q = new URLSearchParams({ collection: COLLECTION, item: it.id, assets: 'data' });
    const r = await fetch(`${PC}/data/v1/item/bbox/${bbox.map((v) => v.toFixed(6)).join(',')}/${n}x${n}.npy?${q}`, { signal });
    if (!r.ok) { if (items.length > 1) continue; throw new Error(`elevation ${r.status}`); }
    const { shape, data } = parseNpy(await r.arrayBuffer()), m = shape[0] > 1 ? data.subarray((shape[0] - 1) * n * n) : null;
    for (let i = 0; i < n * n; i++) if (!got[i] && (!m || m[i] > 0) && data[i] > -500 && data[i] < 9000) { out[i] = data[i]; got[i] = 1; }
  }
  if (!got.some(Boolean)) throw new Error('no elevation here');
  return { n, h: out };
}

// Stored as an ordinary PNG: red and green hold the height in quarter metres above -100 m.
export const packHeights = (h) => {
  const rgb = new Uint8Array(h.length * 3);
  h.forEach((v, i) => { const q = Math.max(0, Math.min(65535, Math.round((v + 100) * 4))); rgb[i * 3] = q >> 8; rgb[i * 3 + 1] = q & 255; });
  return rgb;
};
export const unpackHeights = (rgba) => {
  const h = new Float32Array(rgba.length / 4);
  for (let i = 0; i < h.length; i++) h[i] = ((rgba[i * 4] << 8) | rgba[i * 4 + 1]) / 4 - 100;
  return h;
};
