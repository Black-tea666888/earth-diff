// Same-season image pairs, shared by the map (app.js) and the screening (tools/alerts.mjs).
// Picking the clearest scenes of each period on their own can compare October rice with December stubble, which reads
// as hundreds of hectares of new bare ground. So each later scene is matched with an earlier one taken within
// PAIR_DAYS of the same calendar date, and only matched scenes go into the two composites.
import * as core from './core.js';

const isLandsat = (it) => /landsat/i.test(it.collection || '');
const DAY = 864e5, YEAR = 365.25 * DAY;
export const PAIR_DAYS = 16, PAIRS = 5;

// How many whole years apart two [start, end] windows are, or 0 when pairing does not apply:
// different seasons, or windows so long that they already cover every season.
export function yearsApart([a0, a1], [b0, b1]) {
  const shift = Date.parse(b0) - Date.parse(a0), n = Math.round(shift / YEAR);
  const long = Math.max(Date.parse(a1) - Date.parse(a0), Date.parse(b1) - Date.parse(b0)) > 200 * DAY;
  return n >= 1 && !long && Math.abs(shift - n * YEAR) < 15 * DAY ? n : 0;
}

// a, b: [{ bad, t }] (cloudy share over the box, time in ms). Best matches first, each scene used once,
// at most two pairs from one month so the whole window is represented.
export function choosePairs(a, b, years) {
  const cand = [];
  for (const x of a) for (const y of b) {
    const gap = Math.abs(y.t - x.t - years * YEAR) / DAY;
    if (gap <= PAIR_DAYS) cand.push({ x, y, gap, cost: x.bad + y.bad + gap / 40 });
  }
  cand.sort((p, q) => p.cost - q.cost);
  const out = [], used = new Set(), months = new Map();
  for (const p of cand) {
    const mo = new Date(p.y.t).getUTCMonth();
    if (out.length >= PAIRS || used.has(p.x) || used.has(p.y) || (months.get(mo) || 0) >= 2) continue;
    used.add(p.x); used.add(p.y); months.set(mo, (months.get(mo) || 0) + 1); out.push(p);
  }
  return out;
}

// Returns [before, after] composites, or null when no same-season pair is clear enough.
export async function pairedComposites(grid, A, B, { signal, onStage } = {}) {
  const years = yearsApart(A, B);
  if (!years) return null;
  onStage?.('search');
  let seen = 0, all = 0; // clouds checked so far, both periods together
  const clear = async ([start, end]) => {
    const found = await core.searchScenes(grid, start, end, { signal });
    const list = [...found.filter((it) => !isLandsat(it)).slice(0, 30), ...found.filter(isLandsat).slice(0, 10)];
    all += list.length;
    const bad = await Promise.all(list.map((it) => core.localCloud(it, grid, signal).catch((e) => { if (signal?.aborted) throw e; return 1; })
      .then((v) => { onStage?.('check', ++seen, all); return v; })));
    return list.map((it, i) => ({ it, bad: bad[i], t: Date.parse(it.properties.datetime) })).filter((x) => x.bad < 0.4);
  };
  const [a, b] = await Promise.all([clear(A), clear(B)]);
  // Mixing 30 m Landsat with 10 m Sentinel-2 reads as change along every field and roof edge,
  // so Landsat only fills in when Sentinel-2 alone cannot give three pairs.
  const s2 = (l) => l.filter((x) => !isLandsat(x.it));
  let pairs = choosePairs(s2(a), s2(b), years);
  if (pairs.length < 3) { const mixed = choosePairs(a, b, years); if (mixed.length > pairs.length) pairs = mixed; }
  if (!pairs.length) return null;
  onStage?.('load', pairs.length);
  let done = 0;
  const got = (await Promise.all(pairs.map((p) => Promise.all([core.loadScene(p.x.it, grid, signal), core.loadScene(p.y.it, grid, signal)])
    .catch((e) => { if (signal?.aborted) throw e; return null; }).then((v) => { onStage?.('got', ++done, pairs.length); return v; })))).filter(Boolean);
  if (!got.length) return null;
  // Seasons match by construction, so the number of pairs is what decides reliability.
  return [0, 1].map((k) => ({ ...core.composite(got.map((g) => g[k]), grid), paired: true, reliable: got.length >= 3 }));
}
