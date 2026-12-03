// Administrative-district statistics for the current comparison box.
// Boundaries: 鄉鎮市區界線 (內政部國土測繪中心), simplified in data/towns.geojson.
// Pixels are assigned to districts with a scanline even-odd fill, then the
// change classes are summed per district. Only the part of each district
// inside the box is counted.
import { CLASSES } from './core.js';

const DATA_URL = 'data/towns.geojson';
let townsPromise = null;

export function loadTowns() {
  townsPromise ??= fetch(DATA_URL)
    .then((r) => { if (!r.ok) throw new Error(`district data ${r.status}`); return r.json(); })
    .then(normalize)
    .catch((e) => { townsPromise = null; throw e; });
  return townsPromise;
}

function normalize(geo) {
  return geo.features.map((f) => {
    const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    const rings = [];
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const poly of polys) for (const ring of poly) {
      rings.push(ring);
      for (const [x, y] of ring) {
        if (x < w) w = x; if (x > e) e = x;
        if (y < s) s = y; if (y > n) n = y;
      }
    }
    return { name: f.properties['名稱'], code: f.properties['行政區域代碼'], rings, bbox: [w, s, e, n] };
  });
}

// For every pixel of the grid, the index of the district containing its centre (-1 = none).
// Row 0 is the north edge, matching core.makeGrid().
export function labelPixels(towns, grid) {
  const { w, h, north, south, west, east } = grid;
  const labels = new Int16Array(w * h).fill(-1);
  const dy = (north - south) / h, dx = (east - west) / w;
  towns.forEach((T, k) => {
    const [bw, bs, be, bn] = T.bbox;
    if (be < west || bw > east || bn < south || bs > north) return;
    const edges = [];
    for (const ring of T.rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        edges.push([ring[j][0], ring[j][1], ring[i][0], ring[i][1]]);
      }
    }
    const r0 = Math.max(0, Math.floor((north - bn) / dy));
    const r1 = Math.min(h - 1, Math.ceil((north - bs) / dy));
    for (let r = r0; r <= r1; r++) {
      const lat = north - (r + 0.5) * dy;
      const xs = [];
      for (const [x1, y1, x2, y2] of edges) {
        if ((y1 > lat) !== (y2 > lat)) xs.push(x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1));
      }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const c0 = Math.max(0, Math.ceil((xs[q] - west) / dx - 0.5));
        const c1 = Math.min(w - 1, Math.floor((xs[q + 1] - west) / dx - 0.5));
        for (let c = c0; c <= c1; c++) labels[r * w + c] = k;
      }
    }
  });
  return labels;
}

// Area per district inside the box, and per change class (hectares).
// Cloud- or shadow-covered pixels carry class 0, so they count as unchanged.
export function districtStats(towns, labels, change, grid) {
  const pxHa = (grid.pixelM * grid.pixelM) / 1e4;
  const per = new Map();
  for (let i = 0; i < labels.length; i++) {
    const k = labels[i];
    if (k < 0) continue;
    let s = per.get(k);
    if (!s) { s = { pixels: 0, counts: new Array(CLASSES.length).fill(0) }; per.set(k, s); }
    s.pixels++;
    s.counts[change.cls[i]]++;
  }
  return [...per.entries()].map(([k, s]) => {
    const ha = s.counts.map((c) => c * pxHa);
    const newBuilt = ha[1], lossVeg = ha[2], gainVeg = ha[3], water = ha[4] + ha[5];
    const changedHa = newBuilt + lossVeg + gainVeg + water;
    return {
      name: towns[k].name, code: towns[k].code,
      areaHa: s.pixels * pxHa, builtHa: newBuilt, lossVegHa: lossVeg, gainVegHa: gainVeg, waterHa: water,
      changedHa, changedPct: s.pixels ? (100 * changedHa) / (s.pixels * pxHa) : 0,
    };
  }).sort((a, b) => b.changedHa - a.changedHa || b.areaHa - a.areaHa);
}
