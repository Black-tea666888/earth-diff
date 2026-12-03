// Preset places, shared by the web app and tools/precompute.mjs.
// Results for each preset are precomputed into cache/<id>/ so the page
// shows something the moment it opens.
export const PRESETS = [
  { id: 'taoyuan', name: '桃園機場第三跑道', en: 'Taoyuan Airport third runway', sub: '2018 → 2025 工程', enSub: '2018 → 2025 construction', lat: 25.075, lon: 121.24, size: 5, mode: 'year', a: 2018, b: 2025 },
  { id: 'taroko', name: '太魯閣 0403 地震', en: 'Taroko 0403 earthquake', sub: '2024 震前 → 震後崩塌', enSub: '2024 before → after landslides', lat: 24.16, lon: 121.6, size: 3,
    mode: 'range', a: ['2024-01-01', '2024-03-31'], b: ['2024-05-01', '2024-08-31'] },
  { id: 'qigu', name: '台南七股光電', en: 'Qigu solar farm, Tainan', sub: '2018 → 2025 漁塭變化', enSub: '2018 → 2025 fish ponds converted', lat: 23.16, lon: 120.11, size: 3, mode: 'year', a: 2018, b: 2025 },
  { id: 'shuinan', name: '台中水湳', en: 'Shuinan, Taichung', sub: '2018 → 2025 機場變公園', enSub: '2018 → 2025 airport becomes park', lat: 24.177, lon: 120.648, size: 3, mode: 'year', a: 2018, b: 2025 },
];

// Date ranges a preset compares.
export function presetPeriods(p) {
  if (p.mode === 'year') return { A: [`${p.a}-01-01`, `${p.a}-12-31`], B: [`${p.b}-01-01`, `${p.b}-12-31`] };
  return { A: p.a, B: p.b };
}

// Years shown in the time-lapse (at most 10).
export function lapseYearsFor(a, b) {
  if (b - a > 9) a = b - 9;
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

// The URL hash a preset produces, so shared preset links load the cache too.
export function presetHash(p) {
  const parts = [p.lat.toFixed(4), p.lon.toFixed(4), p.size, p.mode];
  if (p.mode === 'year') parts.push(p.a, p.b); else parts.push(...p.a, ...p.b);
  return parts.join(',');
}
