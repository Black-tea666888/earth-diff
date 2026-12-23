// Preset places, shared by the web app and tools/precompute.mjs.
// Results for each preset are precomputed into cache/<id>/ so the page
// shows something the moment it opens.
// cat: build（開發建設）, energy（能源）, disaster（災害）, water（水資源）
export const CATS = [
  { id: 'all', name: '全部', en: 'All' },
  { id: 'build', name: '開發建設', en: 'Construction' },
  { id: 'energy', name: '能源', en: 'Energy' },
  { id: 'disaster', name: '災害', en: 'Disasters' },
  { id: 'water', name: '水資源', en: 'Water' },
  { id: 'islands', name: '離島', en: 'Islands' },
];

export const PRESETS = [
  { id: 'taoyuan', cat: 'build', name: '桃園機場第三跑道', en: 'Taoyuan Airport third runway', sub: '2018 → 2025 工程', enSub: '2018 → 2025 construction', lat: 25.075, lon: 121.24, size: 5, mode: 'year', a: 2018, b: 2025 },
  { id: 'taroko', cat: 'disaster', name: '太魯閣 0403 地震', en: 'Taroko 0403 earthquake', sub: '2024 震前 → 震後崩塌', enSub: '2024 before → after landslides', lat: 24.16, lon: 121.6, size: 3,
    mode: 'range', a: ['2024-01-01', '2024-03-31'], b: ['2024-05-01', '2024-08-31'] },
  { id: 'qigu', cat: 'energy', name: '台南七股光電', en: 'Qigu solar farm, Tainan', sub: '2018 → 2025 漁塭變化', enSub: '2018 → 2025 fish ponds converted', lat: 23.16, lon: 120.11, size: 3, mode: 'year', a: 2018, b: 2025 },
  { id: 'shuinan', cat: 'build', name: '台中水湳', en: 'Shuinan, Taichung', sub: '2018 → 2025 機場變公園', enSub: '2018 → 2025 airport becomes park', lat: 24.177, lon: 120.648, size: 3, mode: 'year', a: 2018, b: 2025 },
  { id: 'tsmc-kh', cat: 'build', name: '台積電高雄廠', en: 'TSMC Kaohsiung fab', sub: '2020 → 2025 煉油廠變晶圓廠', enSub: '2020 → 2025 refinery to chip fab', lat: 22.708, lon: 120.312, size: 3, mode: 'year', a: 2020, b: 2025 },
  { id: 'tsmc-bs', cat: 'build', name: '台積電寶山 2 奈米廠', en: 'TSMC Baoshan 2 nm fab', sub: '2020 → 2025 山坡整地建廠', enSub: '2020 → 2025 hillside cleared for a fab', lat: 24.764, lon: 121.01, size: 3, mode: 'year', a: 2020, b: 2025 },
  { id: 'tsmc-tn', cat: 'build', name: '南科台積電 18 廠', en: 'TSMC Fab 18, Tainan', sub: '2017 → 2023 5 奈米、3 奈米廠', enSub: '2017 → 2023 5 nm and 3 nm fabs', lat: 23.115, lon: 120.275, size: 5, mode: 'year', a: 2017, b: 2023 },
  { id: 'chiayi-sp', cat: 'build', name: '嘉義科學園區', en: 'Chiayi Science Park', sub: '2022 → 2025 台積電先進封裝', enSub: '2022 → 2025 TSMC advanced packaging', lat: 23.465, lon: 120.31, size: 5, mode: 'year', a: 2022, b: 2025 },
  { id: 'tsmc-tc', cat: 'build', name: '中科台積電 1.4 奈米廠', en: 'TSMC 1.4 nm fab, Taichung', sub: '2020 → 2026 高爾夫球場變工地', enSub: '2020 → 2026 golf course to fab site', lat: 24.212, lon: 120.603, size: 5, mode: 'year', a: 2020, b: 2026 },
  { id: 'hsinchu-sp', cat: 'build', name: '新竹科學園區', en: 'Hsinchu Science Park', sub: '2018 → 2025 園區本區', enSub: '2018 → 2025 the original park', lat: 24.779, lon: 121.008, size: 3, mode: 'year', a: 2018, b: 2025 },
  { id: 'zhunan-sp', cat: 'build', name: '竹南科學園區', en: 'Zhunan Science Park', sub: '2019 → 2025 台積電先進封測六廠', enSub: '2019 → 2025 TSMC Advanced Backend Fab 6', lat: 24.708, lon: 120.905, size: 3, mode: 'year', a: 2019, b: 2025 },
  { id: 'longtan-sp', cat: 'build', name: '龍潭科學園區', en: 'Longtan Science Park', sub: '2018 → 2025 桃園龍潭', enSub: '2018 → 2025 Longtan, Taoyuan', lat: 24.886, lon: 121.186, size: 3, mode: 'year', a: 2018, b: 2025 },
  { id: 'qiaotou', cat: 'build', name: '高雄橋頭科學園區', en: 'Qiaotou Science Park, Kaohsiung', sub: '2021 → 2025 農地變園區', enSub: '2021 → 2025 farmland to science park', lat: 22.765, lon: 120.325, size: 5, mode: 'year', a: 2021, b: 2025 },
  { id: 'shalun', cat: 'build', name: '台南沙崙', en: 'Shalun, Tainan', sub: '2018 → 2025 高鐵站周邊開發', enSub: '2018 → 2025 HSR station area develops', lat: 22.925, lon: 120.29, size: 3, mode: 'year', a: 2018, b: 2025 },
  { id: 'sunmoon', cat: 'water', name: '日月潭 2021 大旱', en: 'Sun Moon Lake, 2021 drought', sub: '2020 秋 → 2021 春 湖底露出', enSub: 'autumn 2020 → spring 2021 lakebed exposed', lat: 23.86, lon: 120.915, size: 5,
    mode: 'range', a: ['2020-10-01', '2020-12-31'], b: ['2021-04-01', '2021-05-25'] },
  { id: 'zengwen', cat: 'water', name: '曾文水庫 2021 大旱', en: 'Zengwen Reservoir, 2021 drought', sub: '2020 秋 → 2021 春 水位下降', enSub: 'autumn 2020 → spring 2021 water drops', lat: 23.24, lon: 120.55, size: 5,
    mode: 'range', a: ['2020-10-01', '2020-12-31'], b: ['2021-04-01', '2021-05-25'] },
  { id: 'guishan', cat: 'islands', name: '龜山島', en: 'Guishan Island', sub: '2018 → 2025 外海火山島', enSub: '2018 → 2025 offshore volcanic island', lat: 24.842, lon: 121.951, size: 3, mode: 'year', a: 2018, b: 2025 },
  { id: 'dongsha', cat: 'islands', name: '東沙島', en: 'Dongsha Island', sub: '2018 → 2025 南海環礁', enSub: '2018 → 2025 South China Sea atoll', lat: 20.705, lon: 116.72, size: 5, mode: 'year', a: 2018, b: 2025 },
  { id: 'taiping', cat: 'islands', name: '太平島', en: 'Taiping Island', sub: '2018 → 2025 南沙群島', enSub: '2018 → 2025 Spratly Islands', lat: 10.377, lon: 114.365, size: 3, mode: 'year', a: 2018, b: 2025 },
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
