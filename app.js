import * as core from './core.js';
import { pairedComposites } from './pairs.js';
import { PRESETS, CATS, lapseYearsFor, presetHash } from './presets.js';
import { buildPalette, indexFrame, encodeGif } from './gif.js';
import { t, lang, setLang, applyStatic } from './i18n.js';
import { loadTowns, labelPixels, districtStats } from './districts.js';
import { account, standalone } from './account.js';
import { createWayback } from './wayback.js';

const $ = (id) => document.getElementById(id);
const THIS_YEAR = new Date().getFullYear();
// A whole-year picture needs at least one full quarter: with only a few winter weeks, bare fields would read as lost green cover.
// So a new year can be picked from 1 April; until then "recent changes" covers it. (Also avoids a backwards range on 1 January, before UTC has changed year.)
const LAST_YEAR = new Date().getMonth() >= 3 ? THIS_YEAR : THIS_YEAR - 1;
const FIRST_YEAR = 2013; // Landsat 8 from 2013; Sentinel-2 L2A over Taiwan from 2017


// ---------- state ----------
const state = { lat: 24.177, lon: 120.648, size: 3, mode: 'year', hidden: new Set(), last: null, ctrl: null, place: null };

// ---------- map ----------
// Touch screens: a tap never changes the zoom; only two fingers do.
const TOUCH = matchMedia('(pointer: coarse)').matches;
const map = L.map('map', { zoomControl: false, attributionControl: true, doubleClickZoom: !TOUCH }).setView([23.7, 120.95], 8);
// Phones: one finger scrolls the page; two fingers move and zoom the map (Leaflet's two-finger touch zoom).
if (TOUCH) map.dragging.disable();
map.attributionControl.setPrefix('<a href="https://leafletjs.com/">Leaflet</a>');
// On phones the credits take one line so they do not cover the map; a tap shows them all (they are also in the footer).
map.attributionControl.getContainer().addEventListener('click', (e) => { if (!e.target.closest('a')) e.currentTarget.classList.toggle('open'); });
// Required notices for the satellite-derived layers, shown with the map.
map.attributionControl.addAttribution(`Contains modified Copernicus Sentinel data 2017–${new Date().getFullYear()}, Landsat: USGS`);
L.control.zoom({ position: 'topright' }).addTo(map); // keeps the bottom edge free for the time-machine bar
// Zoomed out: a dark canvas so the township colours read like an instrument
// display. Zoomed in: satellite imagery with place names.
// Day and night follow the system setting; colours come from the CSS tokens.
const isNight = () => !(window.EDTheme ? window.EDTheme.isLight() : matchMedia('(prefers-color-scheme: light)').matches);
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
// Esri gray canvases: keyless, served by the same host as the satellite imagery.
const GRAY_ATTR = 'Esri, HERE, Garmin, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const darkBase = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 16, attribution: GRAY_ATTR });
const lightBase = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 16, attribution: GRAY_ATTR });
const satBase = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: 'Esri, Maxar, Earthstar Geographics, and the GIS User Community' });
const placeNames = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, opacity: 0.85 });
function syncBase() {
  const sat = map.getZoom() >= 11;
  const night = isNight();
  for (const [layer, want] of [[satBase, sat], [placeNames, sat], [darkBase, !sat && night], [lightBase, !sat && !night]]) {
    if (want && !map.hasLayer(layer)) layer.addTo(map);
    if (!want && map.hasLayer(layer)) map.removeLayer(layer);
  }
}
map.on('zoomend', syncBase);
syncBase();

// Faint latitude/longitude grid every half degree, shown zoomed out.
const graticule = L.layerGroup();
// (Removed: a boxed grid around Taiwan read as a rendering glitch.)
const syncGrid = () => { const z = map.getZoom() <= 10; if (z && !map.hasLayer(graticule)) graticule.addTo(map); if (!z && map.hasLayer(graticule)) map.removeLayer(graticule); };
map.on('zoomend', syncGrid);
syncGrid();
addEventListener('ed-theme', () => {
  syncBase();
  graticule.eachLayer((l) => l.setStyle({ color: cssVar('--scan') }));
  if (typeof restyle === 'function') restyle();
  markers.forEach((m) => m?.setStyle({ color: cssVar('--map-dot-line'), fillColor: cssVar('--map-dot') }));
});
const box = L.rectangle([[0, 0], [0, 0]], { color: '#ffffff', weight: 2, fill: false, dashArray: '6 4' }).addTo(map);
let overlay = null;
const wayback = createWayback(map, {
  t,
  onToggle: (on) => {
    if (on && map.getZoom() < 15) map.setView(state.last ? box.getBounds().getCenter() : map.getCenter(), 16);
    // Let the sharp imagery show through the change colours.
    overlay?.setOpacity(on ? 0.3 : 0.85);
    mosaic.layer.eachLayer((l) => l.setOpacity && l.setOpacity(on ? 0.3 : 0.8));
    document.querySelector('.map-pane').classList.toggle('hires', on);
  },
});

function drawBox(fit) {
  const g = core.makeGrid(state.lat, state.lon, state.size);
  box.setBounds([[g.south, g.west], [g.north, g.east]]);
  $('coords').textContent = t(
    `中心 ${state.lat.toFixed(4)}°N, ${state.lon.toFixed(4)}°E，範圍 ${state.size} × ${state.size} 公里`,
    `Center ${state.lat.toFixed(4)}°N, ${state.lon.toFixed(4)}°E · ${state.size} × ${state.size} km`);
  if (fit) map.fitBounds(box.getBounds(), { padding: [40, 40], maxZoom: 15 });
}
function moveBoxTo(latlng) {
  stopTour();
  state.lat = latlng.lat; state.lon = latlng.lng; state.place = null; $('town').value = ''; clearTownLine();
  clearPreset(); drawBox(false); clearOverlay();
  status(t('框已移動，按「開始比對」計算這裡的變化（約 20–60 秒）。', 'Box moved. Press “Run comparison” to compute this spot (about 20–60 s).'));
  showPane('custom');
}
// A ripple at the tap, so the press is seen even when it lands on the sea or a box.
function ripple(containerPoint) {
  const r = L.DomUtil.create('div', 'map-ripple', map.getContainer());
  r.style.left = `${containerPoint.x}px`; r.style.top = `${containerPoint.y}px`;
  r.addEventListener('animationend', () => r.remove());
}
map.on('click', (e) => {
  ripple(e.containerPoint);
  map.getZoom() >= 12 ? deepClick(e.latlng) : moveBoxTo(e.latlng);
});
// Cursor position readout (mouse only).
const readout = L.DomUtil.create('div', 'readout', map.getContainer());
readout.hidden = true;
map.on('mousemove', (e) => {
  if (TOUCH) return; // phones fire a mousemove on every tap
  readout.hidden = false;
  const here = typeof whatIsHere === 'function' ? whatIsHere(e.latlng) : '';
  readout.textContent = `${here ? `${here}    ` : ''}${e.latlng.lat.toFixed(4)}°N  ${e.latlng.lng.toFixed(4)}°E  z${map.getZoom()}`;
});
map.on('mouseout', () => { readout.hidden = true; });

function clearOverlay() { if (overlay) { map.removeLayer(overlay); overlay = null; } }

// ---------- form ----------
function fillYearOptions() {
  for (const id of ['yA', 'yB']) {
    const sel = $(id), keep = sel.value;
    sel.innerHTML = '';
    for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) {
      sel.add(new Option(y === THIS_YEAR ? `${y}${t('（至今）', ' (now)')}` : String(y), y));
    }
    if (keep) sel.value = keep;
  }
}
function fillYears() {
  fillYearOptions();
  $('yA').value = 2018; $('yB').value = THIS_YEAR - 1;
  quickDates(120);
}
// The last n days and the same days a year earlier.
function quickDates(n) {
  const iso = (back, years = 0) => { const d = new Date(Date.now() - back * 864e5); d.setUTCFullYear(d.getUTCFullYear() - years); return d.toISOString().slice(0, 10); };
  $('aS').value = iso(n, 1); $('aE').value = iso(0, 1); $('bS').value = iso(n); $('bE').value = iso(0);
  markQuick();
}
function markQuick() {
  const day = 864e5, [as, ae, bs, be] = ['aS', 'aE', 'bS', 'bE'].map((id) => Date.parse($(id).value));
  const n = Math.round((be - bs) / day), same = Math.abs(be - ae - 365 * day) <= day && Math.abs(bs - as - 365 * day) <= day && Date.now() - be < 2 * day;
  document.querySelectorAll('#quick button').forEach((b) => b.setAttribute('aria-pressed', String(same && +b.dataset.days === n)));
}

function setMode(mode) {
  state.mode = mode;
  document.querySelector(`input[name=mode][value=${mode}]`).checked = true;
  for (const el of document.querySelectorAll('.when')) el.hidden = el.dataset.mode !== mode;
  markQuick();
  $('modeNote').textContent = mode === 'year'
    ? t('整年比較會排除農作物收割、休耕造成的季節變化，適合看開發和土地利用。',
        'Comparing full years filters out seasonal change such as harvests and fallow fields, so it suits development and land-use change.')
      + (LAST_YEAR < THIS_YEAR ? t(`${THIS_YEAR} 年從 4 月起可選。`, ` ${THIS_YEAR} can be picked from April.`) : '')
    : t('適合看地震、颱風這類事件。兩段選同一個季節，影像會依日期配對，避免把收割當成變化。',
        'Suits events such as earthquakes and typhoons. With the same season in both periods, images are matched by date so harvests are not read as change.');
}
function setSize(size) {
  state.size = size;
  document.querySelector(`input[name=size][value="${size}"]`).checked = true;
}

document.querySelectorAll('#quick button').forEach((b) => b.addEventListener('click', () => { clearPreset(); quickDates(+b.dataset.days); }));
['aS', 'aE', 'bS', 'bE'].forEach((id) => $(id).addEventListener('change', markQuick));
document.querySelectorAll('input[name=mode]').forEach((r) => r.addEventListener('change', () => { clearPreset(); setMode(r.value); }));
document.querySelectorAll('input[name=size]').forEach((r) => r.addEventListener('change', () => {
  clearPreset(); setSize(+r.value); drawBox(true); clearOverlay();
}));

function periods() {
  if (state.mode === 'year') {
    const a = +$('yA').value, b = +$('yB').value;
    const today = new Date().toISOString().slice(0, 10);
    const end = (y) => (y === THIS_YEAR ? today : `${y}-12-31`);
    return { A: [`${a}-01-01`, end(a)], B: [`${b}-01-01`, end(b)], labA: String(a), labB: String(b) };
  }
  return { A: [$('aS').value, $('aE').value], B: [$('bS').value, $('bE').value],
    labA: t(`${$('aS').value} 起`, `from ${$('aS').value}`), labB: t(`${$('bS').value} 起`, `from ${$('bS').value}`) };
}

// ---------- presets ----------
let catNow = 'all';
const markers = [];
function renderPresets() {
  const wrap = $('presets');
  PRESETS.forEach((p, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'preset'; b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => { markOpened(); applyPreset(i, true); });
    wrap.append(b);
    // Every place is also a dot on the map, except far islands that would float at the edge of the overview.
    if (p.lat < 21.8 || p.lon < 118) { markers.push(null); return; }
    const m = L.circleMarker([p.lat, p.lon], { radius: 6, color: cssVar('--map-dot-line'), weight: 2, fillColor: cssVar('--map-dot'), fillOpacity: 0.95, className: 'preset-dot' })
      .on('click', (e) => { L.DomEvent.stopPropagation(e); markOpened(); applyPreset(i, true, !TOUCH); })
      .addTo(map);
    markers.push(m);
  });
  const cats = $('cats');
  CATS.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'cat'; b.dataset.cat = c.id;
    b.addEventListener('click', () => setCat(c.id));
    cats.append(b);
  });
  refreshPresets();
  setCat('all');
}
function setCat(id) {
  catNow = id;
  document.querySelectorAll('.cat').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cat === id)));
  document.querySelectorAll('.preset').forEach((b, i) => { b.hidden = id !== 'all' && PRESETS[i].cat !== id; });
  $('presets').scrollLeft = 0;
}
function refreshPresets() {
  document.querySelectorAll('.preset').forEach((b, i) => {
    const p = PRESETS[i];
    b.innerHTML = `<img src="cache/${p.id}/thumb.png" alt="" loading="lazy" width="160" height="160" onerror="this.style.visibility='hidden'">`
      + `<b>${t(p.name, p.en)}</b><small>${t(p.sub, p.enSub)}</small>`;
  });
  document.querySelectorAll('.cat').forEach((b) => {
    const c = CATS.find((x) => x.id === b.dataset.cat);
    const n = c.id === 'all' ? PRESETS.length : PRESETS.filter((p) => p.cat === c.id).length;
    b.textContent = `${t(c.name, c.en)} ${n}`;
  });
  markers.forEach((m, i) => m?.unbindTooltip().bindTooltip(t(PRESETS[i].name, PRESETS[i].en), { direction: 'top', offset: [0, -6] }));
}
function clearPreset() { document.querySelectorAll('.preset').forEach((b) => b.setAttribute('aria-pressed', 'false')); }
function applyPreset(i, run, fit = true) {
  const p = PRESETS[i];
  clearPreset();
  stopTour();
  const card = document.querySelectorAll('.preset')[i];
  if (card.hidden) setCat('all');
  card.setAttribute('aria-pressed', 'true');
  const wrap = $('presets'); // horizontal scroll only: never jump the page
  if (card.offsetLeft < wrap.scrollLeft || card.offsetLeft + card.offsetWidth > wrap.scrollLeft + wrap.clientWidth) {
    wrap.scrollLeft = card.offsetLeft - 4;
  }
  state.lat = p.lat; state.lon = p.lon; state.place = t(p.name, p.en); setSize(p.size); setMode(p.mode);
  clearTownLine(); $('town').value = '';
  if (p.mode === 'year') { $('yA').value = p.a; $('yB').value = p.b; }
  else { [$('aS').value, $('aE').value] = p.a; [$('bS').value, $('bE').value] = p.b; }
  drawBox(fit); clearOverlay();
  if (run) showCached(i);
}

// ---------- precomputed preset results (cache/<id>/) ----------
function loadRgba(url, grid) {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = grid.w; c.height = grid.h;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      ok(x.getImageData(0, 0, grid.w, grid.h).data);
    };
    img.onerror = () => fail(new Error(t(`無法載入 ${url}`, `Could not load ${url}`)));
    img.src = url;
  });
}

async function showCached(i) {
  setOverview(false);
  setJob(null);
  const p = PRESETS[i], base = `cache/${p.id}/`;
  state.ctrl?.abort();
  lapse.ctrl?.abort(); stopLapse(); $('lapse').hidden = true;
  try {
    const r = await fetch(`${base}meta.json`);
    if (!r.ok) throw new Error('no cache');
    const meta = await r.json();
    const grid = core.makeGrid(p.lat, p.lon, p.size);
    const [rgbaA, rgbaB, cls] = await Promise.all([
      loadRgba(`${base}a.png`, grid), loadRgba(`${base}b.png`, grid),
      fetch(`${base}cls.bin`).then((x) => x.arrayBuffer()).then((b) => new Uint8Array(b)),
    ]);
    const P = periods();
    state.last = { rgbaA, rgbaB, datesA: meta.datesA, datesB: meta.datesB, grid, P,
      change: { cls, areaHa: meta.areaHa, comparedFrac: meta.comparedFrac },
      cache: { base, frames: meta.frames } };
    state.hidden.clear();
    render();
    const cachedMsg = () => t(`這是預先算好的結果（影像 ${imageSpan(meta)}，${meta.computed} 計算）。按「開始比對」會重新下載衛星影像計算。`,
      `Precomputed result (imagery ${imageSpan(meta)}, computed ${meta.computed}). “Run comparison” will download the imagery again and recompute.`);
    status(cachedMsg(), false, cachedMsg);
  } catch (e) {
    console.warn('cache miss', e);
    start();
  }
}

// ---------- townships (every 鄉鎮市區 in Taiwan) ----------
// Each township has a precomputed 5 km comparison (2018 → 2025) at its centre
// in cache/towns/<code>/ once the "Precompute townships" workflow has run.
const TOWN_SIZE = 5;
let TOWN_A = 2018, TOWN_B = 2025; // replaced by the region's stats (_y) once loaded
// First and last acquisition date in each period, e.g. "2018-01-01 → 2018-12-02 · 2025-02-18 → 2025-12-30".
function imageSpan(meta) {
  const ends = (d) => (d?.length ? `${d[0].slice(0, 10)} → ${d[d.length - 1].slice(0, 10)}` : '—');
  return `${ends(meta.datesA)} · ${ends(meta.datesB)}`;
}
// How many clear images each period was built from: the basis for how far to trust the result.
function imageCount(meta) {
  const n = (d) => d?.length ?? 0;
  return t(`清晰影像 ${n(meta.datesA)} 張 / ${n(meta.datesB)} 張`, `${n(meta.datesA)} / ${n(meta.datesB)} clear images`);
}
let TOWNS = [], TOWN_STATS = {};
// Regions share one pipeline; each has its own index, stats and image cache.
const REGIONS = {
  tw: { cache: 'cache/towns', index: 'data/towns-index.json', stats: 'data/town-stats.json', islands: true, unitZh: '鄉鎮市區', unitEn: 'townships',
    bounds: [[21.85, 118.15], [26.4, 122.05]], zh: '全台', en: 'Taiwan', allZh: '全台（選縣市）', allEn: 'All of Taiwan',
    scopeZh: '全台灣', scopeEn: 'All of Taiwan', legendZh: '全台縣市・鄉鎮市區', legendEn: 'Taiwan by county and township' },
  hk: { cache: 'cache/hk', index: 'data/hk-index.json', stats: 'data/hk-stats.json', islands: false, unitZh: '地區', unitEn: 'districts',
    bounds: [[22.15, 113.8], [22.58, 114.45]], zh: '全香港', en: 'Hong Kong', allZh: '全香港（選地區）', allEn: 'All of Hong Kong',
    scopeZh: '全香港', scopeEn: 'All of Hong Kong', legendZh: '香港地區', legendEn: 'Hong Kong districts' },
};
let loadFailed = false; // the last region could not be loaded
let REGION = null; // null until the visitor picks Taiwan or Hong Kong
const RG = () => REGIONS[REGION] || REGIONS.tw;
const cacheBase = () => RG().cache;
const REGION_DATA = {};
async function loadRegion(code) {
  if (!REGION_DATA[code]) {
    const R = REGIONS[code];
    const [towns, stats] = await Promise.all([
      fetch(R.index).then((r) => r.json()),
      fetch(R.stats).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
    ]);
    // Regions without township outlines get a 5 km box as their bounds.
    for (const tw of towns) {
      if (tw.b) continue;
      const dy = 2.5 / 111, dx = 2.5 / (111 * Math.cos((tw.lat * Math.PI) / 180));
      tw.b = [tw.lon - dx, tw.lat - dy, tw.lon + dx, tw.lat + dy];
    }
    REGION_DATA[code] = { towns, stats };
  }
  loadFailed = false;
  TOWNS = REGION_DATA[code].towns; TOWN_STATS = REGION_DATA[code].stats;
  [TOWN_A, TOWN_B] = TOWN_STATS._y || [2018, 2025];
}
// A cut-off or mistyped link opens the normal map instead of a half-open place.
if (location.hash.length > 1 && location.hash !== '#compare' && (!/^#-?\d{1,2}(\.\d+)?,-?\d{1,3}(\.\d+)?,\d+,(year(,\d{4}){2}|range(,\d{4}-\d\d-\d\d){4})$/.test(location.hash) || Math.abs(parseFloat(location.hash.slice(1))) > 84 || Math.abs(+location.hash.split(',')[1]) > 180)) history.replaceState(history.state, '', location.pathname + location.search);
// Nothing is loaded up front: a shared link to a township still opens Taiwan.
const townsReady = (location.hash.length > 1 ? loadRegion('tw').then(() => { REGION = 'tw'; }) : Promise.resolve())
  .then(fillCounties).catch((e) => console.warn('towns', e));
const townHash = (tw) => [tw.lat.toFixed(4), tw.lon.toFixed(4), TOWN_SIZE, 'year', TOWN_A, TOWN_B].join(',');
// Hong Kong district names stand alone (no "香港" prefix); Taiwan names keep their county.
const countyLabel = (k) => t(k, COUNTY_EN[k] || k);
const townName = (tw) => (counties().length === 1 ? t(tw.n, tw.en || tw.n)
  : t(`${tw.k}${tw.n}`, `${tw.en || tw.n}, ${COUNTY_EN[tw.k] || tw.k}`));
window.EDCounty = (k) => countyLabel(k); // names for the search box
const counties = () => [...new Set(TOWNS.map((x) => x.k))];

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let job = null; // the comparison shown under the map (setJob)

// ---------- panel tabs: explore / this place / compare anywhere ----------
function showPane(id) {
  document.querySelectorAll('.ptabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.pane === id)));
  document.querySelectorAll('.pane').forEach((p) => { p.hidden = p.dataset.pane !== id; });
  $('paneEmpty').hidden = !!state.last || !!job;
  moveTabInk();
  updateSky();
}
// A bar under the tabs that slides to the chosen one.
function moveTabInk() {
  const nav = document.querySelector('.ptabs'); if (!nav) return;
  let ink = nav.querySelector('.ptab-ink');
  if (!ink) { ink = document.createElement('span'); ink.className = 'ptab-ink'; ink.setAttribute('aria-hidden', 'true'); nav.append(ink); }
  const on = nav.querySelector('[aria-selected="true"]'); if (!on) return;
  ink.style.transform = `translateX(${on.offsetLeft}px)`; ink.style.width = `${on.offsetWidth}px`;
}
addEventListener('resize', moveTabInk);
requestAnimationFrame(moveTabInk);
document.querySelectorAll('.ptabs [role=tab]').forEach((b) => b.addEventListener('click', () => showPane(b.dataset.pane)));
// Feature cards (nav.js): on the home panel, and in the menu of wide screens. "Compare anywhere" opens its panel here.
const wantCompare = location.hash === '#compare';
if (wantCompare) history.replaceState(history.state, '', location.pathname + location.search);
function openCompare() {
  showPane('custom');
  if (matchMedia('(max-width: 860px)').matches) document.querySelector('.panel').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' });
}
addEventListener('load', () => {
  if (wantCompare) openCompare();
  if (!window.EDCards) return;
  const fill = [window.EDCards($('featCards'), ['hazard', 'weekly', 'rank', 'agri', 'custom', 'alerts']), window.EDCards($('toolsPop'), ['find', 'hazard', 'weekly', 'rank', 'agri', 'town', 'alerts', 'verify', 'hk'])];
  (window.requestIdleCallback || setTimeout)(() => fill.forEach((f) => f()));
});
document.addEventListener('click', (e) => {
  if (e.metaKey || e.ctrlKey || !e.target.closest?.('[data-f=custom]')) return;
  e.preventDefault(); document.documentElement.classList.remove('ed-open'); openCompare();
});

// ---------- county / township panel + colour-coded township map ----------
const METRICS = [
  { id: 'built', i: 0, zh: '新開發／裸露地', en: 'New construction', color: [220, 38, 38] },
  { id: 'veggain', i: 2, zh: '植被增加', en: 'Vegetation gain', color: [22, 163, 74] },
  { id: 'vegloss', i: 1, zh: '植被減少', en: 'Vegetation loss', color: [202, 138, 4] },
  { id: 'waterloss', i: 4, zh: '水體消失（含光電板）', en: 'Water loss (incl. solar)', color: [192, 38, 211] },
  { id: 'watergain', i: 3, zh: '新增水體', en: 'New water', color: [37, 99, 235] },
  { id: 'green', zh: '綠覆率變化', en: 'Green-cover change' },
];
const metricNow = () => METRICS.find((m) => m.id === $('metric').value) || METRICS[0];
const stat = (tw) => TOWN_STATS[tw.c];
const reliable = (tw) => !!stat(tw) && stat(tw).r !== false;
function value(tw, m = metricNow()) {
  const st = stat(tw);
  if (!st) return null;
  return m.id === 'green' ? (st.g[1] - st.g[0]) * 100 : st.h[m.i];
}
const fmtVal = (v, m = metricNow()) => (v == null ? '–'
  : m.id === 'green' ? `${v > 0 ? '+' : ''}${v.toFixed(1)}${t(' 個百分點', ' pt')}`
  : `${v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(1)}${t(' 公頃', ' ha')}`);
const townByCode = (c) => TOWNS.find((x) => String(x.c) === String(c));

const COUNTY_EN = {
  '香港': 'Hong Kong',
  '臺北市': 'Taipei City', '台北市': 'Taipei City', '新北市': 'New Taipei City', '桃園市': 'Taoyuan City',
  '臺中市': 'Taichung City', '台中市': 'Taichung City', '臺南市': 'Tainan City', '台南市': 'Tainan City',
  '高雄市': 'Kaohsiung City', '基隆市': 'Keelung City', '新竹市': 'Hsinchu City', '新竹縣': 'Hsinchu County',
  '苗栗縣': 'Miaoli County', '彰化縣': 'Changhua County', '南投縣': 'Nantou County', '雲林縣': 'Yunlin County',
  '嘉義市': 'Chiayi City', '嘉義縣': 'Chiayi County', '屏東縣': 'Pingtung County', '宜蘭縣': 'Yilan County',
  '花蓮縣': 'Hualien County', '臺東縣': 'Taitung County', '台東縣': 'Taitung County', '澎湖縣': 'Penghu County',
  '金門縣': 'Kinmen County', '連江縣': 'Lienchiang County',
};
function fillRegion() {
  const tab = document.querySelector('[role="tab"][data-pane="explore"]');
  tab.textContent = REGION === 'hk' ? t('探索香港', 'Explore Hong Kong') : REGION === 'tw' ? t('探索全台', 'Explore Taiwan') : t('選擇地區', 'Choose a region');
  const sel = $('region'), keep = REGION || '';
  sel.innerHTML = '';
  sel.add(new Option(t('請先選地區', 'Choose a region first'), ''));
  sel.add(new Option(t('台灣', 'Taiwan'), 'tw'));
  sel.add(new Option(t('香港', 'Hong Kong'), 'hk'));
  sel.value = keep;
  $('regionLegend').textContent = REGION ? t(RG().legendZh, RG().legendEn) : t('地區', 'Region');
  if (!REGION) $('heroScope').textContent = loadFailed ? t('資料讀取失敗。檢查網路後，再選一次地區。', 'Could not load the data. Check your connection, then pick the region again.') : t('先選台灣或香港', 'Choose Taiwan or Hong Kong first');
}
function fillCounties() {
  fillRegion();
  const sel = $('county'), keep = sel.value;
  sel.innerHTML = '';
  sel.add(new Option(REGION ? t(RG().allZh, RG().allEn) : t('請先選地區', 'Choose a region first'), ''));
  sel.disabled = !REGION;
  $('metric').disabled = !REGION;
  $('feats').hidden = $('ask').hidden = REGION === 'hk'; // both are about Taiwan
  $('tourBtn').disabled = !REGION;
  $('randomBtn').disabled = !REGION;
  // Hide the tour controls until a region is chosen (no empty buttons on the gate).
  if (!REGION) stopTour();
  $('tourBtn').parentElement.style.display = REGION ? '' : 'none';
  for (const k of counties()) sel.add(new Option(t(k, COUNTY_EN[k] || k), k));
  sel.value = keep;
  const ms = $('metric'), mk = ms.value || 'built';
  ms.innerHTML = '';
  for (const m of METRICS) ms.add(new Option(t(m.zh, m.en), m.id));
  ms.value = mk;
  fillTowns();
  renderIslands();
  renderArea();
}
function fillTowns() {
  const sel = $('town'), keep = sel.value;
  // A region with a single county (Hong Kong) skips the county menu: the district menu lists everything.
  const single = REGION && counties().length === 1;
  const k = single ? counties()[0] : $('county').value;
  const cw = $('county').closest('.csel') || $('county');
  cw.style.display = single ? 'none' : '';
  sel.closest('.towns')?.classList.toggle('single', !!single);
  sel.innerHTML = '';
  sel.add(new Option(k ? t(`選擇${RG().unitZh === '地區' ? '地區' : '鄉鎮市區'}`, single ? 'Choose a district' : 'Choose a township') : t('先選縣市', 'Pick a county first'), ''));
  for (const tw of TOWNS.filter((x) => x.k === k)) sel.add(new Option(t(tw.n, tw.en || tw.n), tw.c));
  sel.disabled = !k;
  sel.value = keep;
}
function countyBounds(k) {
  const b = TOWNS.filter((x) => x.k === k).map((x) => x.b);
  return L.latLngBounds([[Math.min(...b.map((x) => x[1])), Math.min(...b.map((x) => x[0]))],
    [Math.max(...b.map((x) => x[3])), Math.max(...b.map((x) => x[2]))]]);
}
// Keep fitted areas clear of the headline card on wide screens.
function fitPad() {
  const hero = $('hero');
  const wide = getComputedStyle(hero).position === 'absolute';
  return wide ? { paddingTopLeft: [hero.offsetWidth + 28, 20], paddingBottomRight: [20, 20] } : { padding: [16, 16] };
}
// Whole of Taiwan including Kinmen and Matsu.
const TAIWAN = L.latLngBounds([[21.85, 118.15], [26.4, 122.05]]);
const ALL_BOUNDS = L.latLngBounds([[21.85, 113.8], [26.4, 122.05]]);
const regionBounds = () => (REGION ? L.latLngBounds(RG().bounds) : ALL_BOUNDS);
// Outlying islands, for quick jumps. Dongsha and Taiping are not in the
// township boundary data, so they open as featured places instead.
const ISLANDS = [
  { zh: '金門', en: 'Kinmen', b: [[24.15, 118.13], [24.54, 118.52]], county: '金門縣' },
  { zh: '馬祖', en: 'Matsu', b: [[25.93, 119.9], [26.4, 120.52]], county: '連江縣' },
  { zh: '澎湖', en: 'Penghu', b: [[23.18, 119.3], [23.82, 119.74]], county: '澎湖縣' },
  { zh: '綠島', en: 'Green Island', town: '綠島鄉' },
  { zh: '蘭嶼', en: 'Orchid Island', town: '蘭嶼鄉' },
  { zh: '小琉球', en: 'Xiaoliuqiu', town: '琉球鄉' },
  { zh: '烏坵', en: 'Wuqiu', town: '烏坵鄉' },
  { zh: '龜山島', en: 'Guishan Island', preset: 'guishan' },
  { zh: '東沙島', en: 'Dongsha Island', preset: 'dongsha' },
  { zh: '太平島', en: 'Taiping Island', preset: 'taiping' },
];
function renderIslands() {
  const wrap = $('islands');
  wrap.parentElement.style.display = !REGION || !RG().islands ? 'none' : '';
  wrap.innerHTML = '';
  if (!REGION || !RG().islands) return;
  // One menu instead of a row of chips; picking an island jumps to it, then the menu resets.
  const sel = document.createElement('select');
  sel.id = 'islandSel';
  sel.setAttribute('aria-label', t('離島', 'Outlying islands'));
  sel.append(new Option(t('選擇離島', 'Choose an island'), ''));
  for (const [i, isl] of ISLANDS.entries()) sel.append(new Option(t(isl.zh, isl.en), String(i)));
  sel.addEventListener('change', () => {
    const isl = ISLANDS[Number(sel.value)];
    sel.value = '';
    if (!isl) return;
    stopTour();
    if (isl.preset) { const i = PRESETS.findIndex((p) => p.id === isl.preset); if (i >= 0) { markOpened(); applyPreset(i, true); } return; }
    if (isl.town) { const tw = TOWNS.find((x) => x.n === isl.town); if (tw) openTown(tw, true); return; }
    $('county').value = isl.county; $('town').value = ''; fillTowns(); renderArea(); restyle(); unhoverTown();
    const bb = L.latLngBounds(isl.b);
    reducedMotion() ? map.fitBounds(bb) : map.flyToBounds(bb, { duration: 1.2 });
  });
  wrap.append(sel);
}
$('county').addEventListener('change', () => {
  stopTour();
  $('town').value = ''; fillTowns(); renderArea(); restyle(); unhoverTown();
  const k = $('county').value;
  const b = k ? countyBounds(k) : regionBounds();
  reducedMotion() ? map.fitBounds(b, fitPad()) : map.flyToBounds(b, { ...fitPad(), duration: 1.1 });
});
$('town').addEventListener('change', () => {
  stopTour();
  const tw = townByCode($('town').value);
  if (tw) openTown(tw, true);
});
$('metric').addEventListener('change', () => { stopTour(); setJob(null); heroShown = 0; renderArea(); restyle(); });

// Summary of Taiwan or one county, plus its townships ranked by the chosen metric.
// Numbers in a card roll up from zero when they first appear or change.
function countUp(root, format) {
  root.querySelectorAll('[data-count]').forEach((el) => {
    const to = +el.dataset.count;
    if (reducedMotion() || !to) return;
    const t0 = performance.now(), ms = 900;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / ms), e = 1 - (1 - p) ** 3;
      el.textContent = format(to * e);
      if (p < 1 && el.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
function renderArea() {
  if (!TOWNS.length) return;
  const m = metricNow(), k = $('county').value;
  const list = TOWNS.filter((tw) => !k || tw.k === k);
  const ok = list.filter(reliable);
  const sum = (i) => ok.reduce((a, tw) => a + stat(tw).h[i], 0);
  const avg = (j) => ok.reduce((a, tw) => a + stat(tw).g[j], 0) / (ok.length || 1);
  const ha = (v) => `${Math.round(v).toLocaleString()}${t(' 公頃', ' ha')}`;
  let rankLine = '';
  if (k) {
    const totals = counties().map((c) => ({ c, v: TOWNS.filter((x) => x.k === c && reliable(x))
      .reduce((a, x) => a + (m.id === 'green' ? stat(x).g[1] - stat(x).g[0] : stat(x).h[m.i]), 0)
      / (m.id === 'green' ? Math.max(1, TOWNS.filter((x) => x.k === c && reliable(x)).length) : 1) }))
      .sort((a, b) => b.v - a.v);
    const r = totals.findIndex((x) => x.c === k) + 1;
    rankLine = `<p class="rank-line">${t(`「${m.zh}」${m.id === 'green' ? '平均' : '合計'}${RG().zh}第 ${r} 名（共 ${totals.length} 個縣市）`,
      `#${r} of ${totals.length} counties for ${m.en.toLowerCase()}`)}</p>`;
  }
  $('areaCard').innerHTML = ok.length ? `<h3 aria-level="2">${esc(k ? countyLabel(k) : t(RG().scopeZh, RG().scopeEn))}</h3>
    <p class="note">${t(`${list.length} 個${RG().unitZh}，比較 ${TOWN_A} 和 ${TOWN_B} 年（各${RG().unitZh}周邊 5 × 5 公里）`,
      `${list.length} townships, ${TOWN_A} vs ${TOWN_B} (5 × 5 km around each township office)`)}</p>
    <dl class="figs">
      <div class="fig-built"><dt>${t('新開發', 'New construction')}</dt><dd><span data-count="${Math.round(sum(0))}">${ha(sum(0))}</span></dd></div>
      <div class="fig-green"><dt>${t('植被增加', 'Vegetation gain')}</dt><dd><span data-count="${Math.round(sum(2))}">${ha(sum(2))}</span></dd></div>
      <div class="fig-water"><dt>${t('水體消失', 'Water loss')}</dt><dd><span data-count="${Math.round(sum(4))}">${ha(sum(4))}</span></dd></div>
      <div class="fig-cover"><dt>${t('平均綠覆率', 'Avg. green cover')}</dt><dd>${(avg(0) * 100).toFixed(1)}% → ${(avg(1) * 100).toFixed(1)}%</dd></div>
    </dl>${rankLine}` : `<p class="note">${t('資料載入中…', 'Loading…')}</p>`;

  countUp($('areaCard'), ha);
  const rows = ok.map((tw) => ({ tw, v: value(tw, m) })).sort((a, b) => b.v - a.v);
  const shown = k ? rows : rows.slice(0, 20);
  const max = Math.max(...shown.map((r) => Math.abs(r.v)), 0.01);
  const col = (v) => (m.id === 'green' ? (v >= 0 ? 'rgb(22,163,74)' : 'rgb(180,83,9)') : `rgb(${m.color.join(',')})`);
  const ul = $('townList');
  ul.innerHTML = `<li class="list-h">${k ? t(`各鄉鎮市區（依「${m.zh}」排序）`, `Townships by ${m.en.toLowerCase()}`)
    : t(`${RG().zh}前 ${shown.length} 名：${m.zh}`, `Top ${shown.length} in ${RG().en}: ${m.en.toLowerCase()}`)}</li>`;
  shown.forEach(({ tw, v }, idx) => {
    const li = document.createElement('li');
    li.style.setProperty('--d', `${Math.min(idx, 20) * 28}ms`);
    li.innerHTML = `<button type="button" data-c="${tw.c}"><span class="rk${idx < 3 ? ` top top${idx + 1}` : ''}">${idx + 1}</span><span class="nm">${esc(k ? t(tw.n, tw.en || tw.n) : townName(tw))}</span>`
      + `<span class="tbar"><i style="width:${(100 * Math.abs(v)) / max}%;background:${col(v)}"></i></span>`
      + `<span class="val">${fmtVal(v, m)}</span></button>`;
    const btn = li.querySelector('button');
    btn.addEventListener('click', () => openTown(tw, true));
    btn.addEventListener('mouseenter', () => hoverTown(tw.c, true));
    btn.addEventListener('mouseleave', () => unhoverTown());
    ul.append(li);
  });
  const weak = list.length - ok.length;
  const notes = [];
  if (weak) notes.push(t(`${weak} 區因無雲影像太少不列入。`, `${weak} townships with too few clear images are left out.`));
  if (m.id !== 'built') notes.push(t('植被和水體容易受潮汐、海藻、農作物輪作影響，參考就好；「新開發」最可靠。',
    'Vegetation and water are easily skewed by tides, algae and crop rotation; “New construction” is the most reliable.'));
  if (notes.length) ul.insertAdjacentHTML('beforeend', `<li class="note">${notes.join(' ')}</li>`);
  renderHero();
}

// Colour-coded map of every township; hover (desktop) shows its figures, click opens it.
let choro = null;
const layerByCode = new Map();
let breaks = [];
function computeBreaks() {
  const m = metricNow(), k = $('county').value;
  const vals = TOWNS.filter((tw) => reliable(tw) && (!k || tw.k === k)).map((tw) => Math.abs(value(tw, m))).sort((a, b) => a - b);
  const q = (p) => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))] || 0;
  breaks = [q(0.2), q(0.4), q(0.6), q(0.8), q(0.95)];
}
function fillColor(v) {
  const m = metricNow();
  if (v == null) return '#2a3b46';
  const step = breaks.filter((b) => Math.abs(v) >= b).length; // 0..5
  const base = m.id === 'green' ? (v >= 0 ? [22, 163, 74] : [180, 83, 9]) : m.color;
  // From the dark ground (low) to the full data colour (high).
  const f = step === 0 ? 0.1 : 0.22 + step * 0.156, bg = cssVar('--map-low').split(',').map(Number);
  const mix = (c, b) => Math.round(b + (c - b) * f);
  return `rgb(${mix(base[0], bg[0])},${mix(base[1], bg[1])},${mix(base[2], bg[2])})`;
}
function zoomOpacity() {
  const z = map.getZoom();
  return z <= 9 ? 0.9 : z === 10 ? 0.72 : z === 11 ? 0.3 : 0;
}
function styleFor(f) {
  const tw = townByCode(f.properties.c), k = $('county').value;
  const other = k && tw && tw.k !== k;
  return { color: cssVar('--map-line'), weight: 0.7, opacity: other ? 0.3 : 0.9,
    fillColor: fillColor(tw && reliable(tw) ? value(tw) : null),
    fillOpacity: zoomOpacity() * (other ? 0.35 : 1), bubblingMouseEvents: false };
}
function restyle() { paintSky(); if (choro) { computeBreaks(); choro.setStyle(styleFor); renderLegend(); } }
map.on('zoomend', () => choro && choro.setStyle(styleFor));

const hoverCard = L.control({ position: 'topright' });
hoverCard.onAdd = () => { const d = L.DomUtil.create('div', 'hover-card'); d.hidden = true; return d; };
hoverCard.addTo(map);
// On phones the bottom-right corner is where southern Taiwan is, so the key goes top-left (empty sea there).
const legend = L.control({ position: matchMedia('(max-width: 860px)').matches ? 'topleft' : 'bottomright' });
legend.onAdd = () => L.DomUtil.create('div', 'choro-legend');
legend.addTo(map);
function renderLegend() {
  const el = legend.getContainer(), m = metricNow();
  const sw = (v) => `<i style="background:${fillColor(v)}"></i>`;
  const lab = (v) => (m.id === 'green' ? v.toFixed(1) : Math.round(v));
  el.innerHTML = `<b>${t(m.zh, m.en)}</b><div class="ramp">${[0, 1, 2, 3, 4, 5].map((i) => sw(i ? breaks[i - 1] : 0)).join('')}</div>`
    + `<div class="ramp-l"><span>${t('少', 'less')}</span><span>${lab(breaks[4] || 0)}${m.id === 'green' ? '' : t(' 公頃+', ' ha+')}</span></div>`;
  el.hidden = map.getZoom() >= 12;
}
map.on('zoomend', () => { if (choro) renderLegend(); });

let hovered = null;
function hoverTown(c, fromList = false) {
  const tw = townByCode(c), layer = layerByCode.get(String(c));
  if (!tw) return;
  unhoverTown();
  if (layer) { hovered = layer; layer.setStyle({ weight: 2.5, color: cssVar('--scan'), opacity: 1 }); layer.bringToFront(); }
  const st = stat(tw), card = hoverCard.getContainer(), m = metricNow();
  const ok = reliable(tw);
  const rank = ok ? TOWNS.filter(reliable).sort((a, b) => value(b, m) - value(a, m)).indexOf(tw) + 1 : 0;
  card.innerHTML = `<img src="${cacheBase()}/${tw.c}/thumb.jpg" alt="" width="64" height="64">
    <div><b>${esc(townName(tw))}</b>
    <span>${t(m.zh, m.en)}：${ok ? fmtVal(value(tw, m), m) : t('影像不足', 'too few images')}${rank ? t(`（${RG().zh}第 ${rank}）`, ` (#${rank})`) : ''}</span>
    ${st ? `<span>${t('綠覆率', 'Green cover')} ${(st.g[0] * 100).toFixed(0)}% → ${(st.g[1] * 100).toFixed(0)}%</span>` : ''}
    <small>${fromList ? '' : t('點一下看衛星影像', 'Click to see the imagery')}</small></div>`;
  card.hidden = false;
}
function unhoverTown() {
  if (hovered && choro) choro.resetStyle(hovered);
  hovered = null;
  hoverCard.getContainer().hidden = true;
}

// Taiwan uses real township outlines; Hong Kong draws each district's 5 km box.
function regionGeo() {
  if (REGION === 'tw') return fetch('data/towns-lite.geojson').then((r) => r.json());
  // Real district outlines (MIT-licensed, from Hong Kong government boundaries); a box per district if they fail to load.
  return fetch('data/hk-districts.geojson').then((r) => (r.ok ? r.json() : Promise.reject(new Error('hk outlines'))))
    .catch(() => boxesGeo());
}
function boxesGeo() {
  const h = 2.5 / 111;
  const features = TOWNS.map((tw) => {
    const w = 2.5 / (111 * Math.cos((tw.lat * Math.PI) / 180));
    const ring = [[tw.lon - w, tw.lat - h], [tw.lon + w, tw.lat - h], [tw.lon + w, tw.lat + h], [tw.lon - w, tw.lat + h], [tw.lon - w, tw.lat - h]];
    return { type: 'Feature', properties: { c: tw.c }, geometry: { type: 'Polygon', coordinates: [ring] } };
  });
  return Promise.resolve({ type: 'FeatureCollection', features });
}
async function initChoro() {
  try {
    const geo = await regionGeo();
    computeBreaks();
    choro = L.geoJSON(geo, {
      renderer: L.canvas({ padding: 0.3, tolerance: 2 }),
      style: styleFor,
      onEachFeature: (f, layer) => {
        layerByCode.set(String(f.properties.c), layer);
        layer.on('mouseover', () => { if (map.getZoom() < 12) hoverTown(f.properties.c); });
        layer.on('mouseout', unhoverTown);
        layer.on('click', (e) => {
          // Zoomed in close, a click opens the township box under it, or moves the box.
          if (map.getZoom() >= 12) { deepClick(e.latlng); return; }
          const tw = townByCode(f.properties.c);
          if (tw) { unhoverTown(); openTown(tw, true, { fly: !TOUCH }); }
        });
      },
    }).addTo(map);
    renderLegend();
    if (job) { $('job').replaceChildren(); drawJob(); } // the place name comes from this layer
  } catch (e) { console.warn('township map', e); }
}

// Outline of the chosen township, so it's clear which part of it the box covers.
let townLine = null;
function clearTownLine() { if (townLine) { map.removeLayer(townLine); townLine = null; } }
async function drawTownLine(tw) {
  clearTownLine();
  try {
    const all = await loadTowns();
    const T = all.find((x) => String(x.code) === String(tw.c));
    if (!T || state.place !== townName(tw)) return; // user moved on meanwhile
    townLine = L.polygon(T.rings.map((r) => r.map(([x, y]) => [y, x])),
      { color: '#facc15', weight: 2.5, fill: false, dashArray: '3 5', interactive: false }).addTo(map);
    if (!flying) map.fitBounds(townLine.getBounds().extend(box.getBounds()), { padding: [24, 24], maxZoom: 14 });
  } catch (e) { console.warn('boundary', e); }
}

let flying = false;
// A scan line sweeps across the comparison box, like a satellite pass.
function scanBox() {
  if (reducedMotion()) return;
  const b = box.getBounds(), nw = map.latLngToContainerPoint(b.getNorthWest()), se = map.latLngToContainerPoint(b.getSouthEast());
  const el = document.createElement('div');
  el.className = 'scan';
  Object.assign(el.style, { left: `${nw.x}px`, top: `${nw.y}px`, width: `${se.x - nw.x}px`, height: `${se.y - nw.y}px` });
  map.getContainer().append(el);
  setTimeout(() => el.remove(), 1500);
}
// Opening a place adds one step to the browser history, so the phone's Back button returns to the overview instead of leaving the site.
// Places opened by a link from another page do not: there, Back should go back to that page.
function markOpened() {
  if (!history.state?.opened) history.pushState({ opened: true }, '', location.href);
}
window.addEventListener('popstate', (e) => {
  if (e.state?.opened || !$('splash').hidden || !REGION) return;
  state.ctrl?.abort(); lapse.ctrl?.abort(); stopLapse(); stopTour(); hidePeek();
  setJob(null);
  state.last = null; $('result').hidden = true; $('lapse').hidden = true;
  clearOverlay(); clearTownLine(); clearPreset();
  $('town').value = ''; $('county').value = '';
  fillTowns(); renderArea(); restyle(); overview = true; showPane('explore'); updateMosaic();
  const b = regionBounds();
  reducedMotion() ? map.fitBounds(b, fitPad()) : map.flyToBounds(b, { ...fitPad(), duration: 0.9 });
});

function openTown(tw, fromUser = false, { fly = true } = {}) {
  if (fromUser) markOpened();
  setOverview(false);
  if (!fromUser) hidePeek();
  state.lat = tw.lat; state.lon = tw.lon; state.place = townName(tw);
  clearPreset(); setSize(TOWN_SIZE); setMode('year');
  $('yA').value = TOWN_A; $('yB').value = TOWN_B;
  $('county').value = tw.k; fillTowns(); $('town').value = String(tw.c);
  drawBox(false); clearOverlay();
  // Fly there: the simplified outline is already on the map, so no waiting.
  const lite = layerByCode.get(String(tw.c));
  const target = lite ? lite.getBounds().extend(box.getBounds()) : box.getBounds();
  if (!fly) scanBox();
  else if (reducedMotion()) map.fitBounds(target, { padding: [24, 24], maxZoom: 14 });
  else { flying = true; map.flyToBounds(target, { padding: [24, 24], maxZoom: 14, duration: 1.3 }); map.once('moveend', () => { flying = false; }); }
  if (fly) { drawTownLine(tw); map.once('moveend', () => scanBox()); } else clearTownLine();
  renderArea(); restyle();
  showTown(tw).then(() => {
    if (fromUser && !fly && !tour.on) showPeek(tw);
    if (fromUser && fly && !tour.on) $('result').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    if (tour.on && !tour.paused) sweepSwipe();
  });
}

async function showTown(tw) {
  setJob(null);
  const base = `${cacheBase()}/${tw.c}/`;
  state.ctrl?.abort();
  lapse.ctrl?.abort(); stopLapse(); $('lapse').hidden = true;
  try {
    const r = await fetch(`${base}meta.json`);
    if (!r.ok) throw new Error('no cache');
    const meta = await r.json();
    const grid = core.makeGrid(tw.lat, tw.lon, TOWN_SIZE);
    const [rgbaA, rgbaB, clsPx] = await Promise.all([
      loadRgba(`${base}a.jpg`, grid), loadRgba(`${base}b.jpg`, grid), loadRgba(`${base}cls.png`, grid)]);
    const cls = new Uint8Array(grid.w * grid.h);
    for (let i = 0; i < cls.length; i++) cls[i] = Math.min(5, Math.round(clsPx[i * 4] / 40));
    const P = periods();
    state.last = { rgbaA, rgbaB, datesA: meta.datesA, datesB: meta.datesB, grid, P,
      change: { cls, areaHa: meta.areaHa, comparedFrac: meta.comparedFrac }, town: tw };
    state.hidden.clear();
    render();
    updateMosaic();
    const msg = () => t(`${townName(tw)}中心 5 × 5 公里，預先算好的結果（影像 ${imageSpan(meta)}，${imageCount(meta)}，${meta.computed} 計算）。框可以拖到別處：點地圖移動，再按「開始比對」。`,
      `${townName(tw)}: the 5 × 5 km box at its centre, precomputed (imagery ${imageSpan(meta)}, computed ${meta.computed}). Click the map to move the box, then “Run comparison”.`);
    const full = () => msg() + (meta.reliable === false ? ' ' + weakNote() : '');
    status(full(), meta.reliable === false, full);
  } catch (e) {
    console.warn('town cache miss', e);
    start();
  }
}

const weakNote = () => t('注意：其中一年可用的無雲影像太少（少於 4 張或不到 3 個季節），農田的季節變化可能被誤判成變化。可以改用「自訂日期」選同一季比較。',
  'Note: one of the years had too few clear images (under 4, or under 3 seasons), so crop cycles may show up as change. Try “Custom dates” within the same season.');

// Figures for the open township: each change type with its rank in Taiwan and in its county.
function renderTownInfo() {
  const el = $('townInfo'), tw = state.last?.town;
  if (!tw || !stat(tw) || !TOWNS.length) { el.hidden = true; return; }
  const st = stat(tw), ok = reliable(tw);
  const peers = TOWNS.filter(reliable), county = peers.filter((x) => x.k === tw.k);
  const rankIn = (arr, m) => arr.slice().sort((a, b) => value(b, m) - value(a, m)).indexOf(tw) + 1;
  const short = (m) => { const v = value(tw, m); return m.id === 'green' ? `${v > 0 ? '+' : ''}${v.toFixed(1)}%` : fmtVal(v, m); };
  const rk = (arr, m) => (ok ? `<b>${rankIn(arr, m)}</b><small>${t('／', '/')}${arr.length}</small>` : '–');
  const rows = METRICS.map((m) => `<tr><th>${t(m.zh.replace('（含光電板）', ''), m.en.replace(' (incl. solar)', ''))}</th>`
    + `<td>${short(m)}</td><td>${rk(peers, m)}</td><td>${rk(county, m)}</td></tr>`).join('');
  const cAvg = county.reduce((a, x) => a + stat(x).g[1], 0) / (county.length || 1);
  const fig = `<p class="note">${t(`綠覆率 ${TOWN_A} 年 ${(st.g[0] * 100).toFixed(1)}% → ${TOWN_B} 年 ${(st.g[1] * 100).toFixed(1)}%，${tw.k}平均 ${(cAvg * 100).toFixed(1)}%。`,
      `Green cover ${(st.g[0] * 100).toFixed(1)}% in ${TOWN_A} → ${(st.g[1] * 100).toFixed(1)}% in ${TOWN_B}; ${countyLabel(tw.k)} average ${(cAvg * 100).toFixed(1)}%.`)}
      ${ok ? '' : t('這一區無雲影像太少，不列入排名。', 'Too few clear images here, so it is not ranked.')}</p>
    <table class="tbl info-tbl"><thead><tr><th>${t('變化', 'Change')}</th><th>${t('面積', 'Area')}</th><th>${t(RG().zh + '排名', 'Rank in ' + RG().en)}</th><th>${t(`${tw.k}內`, `In ${countyLabel(tw.k)}`)}</th></tr></thead><tbody>${rows}</tbody></table>${tw.k !== '香港' ? `<p class="note"><a href="town.html?c=${tw.c}">${t('完整報告：全台排名、附近鄉鎮、互相比較', 'Full report: rankings, neighbours, compare')}</a></p>` : ''}`;
  const TABS = [['fig', t('數據', 'Figures')], ['wiki', t('地方簡介', 'About')], ['clim', t('雨量氣溫', 'Climate')], ['src', t('資料來源', 'Sources')]];
  state.tab ??= 'fig';
  el.hidden = false;
  el.innerHTML = `<h3 class="ti-title">${esc(townName(tw))}</h3>
    <div class="tabs" role="tablist">${TABS.map(([id, label]) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${state.tab === id}">${label}</button>`).join('')}</div>
    <div class="tabpanel" data-panel="fig" role="tabpanel">${fig}</div>
    <div class="tabpanel" data-panel="wiki" role="tabpanel"></div>
    <div class="tabpanel" data-panel="clim" role="tabpanel"></div>
    <div class="tabpanel" data-panel="src" role="tabpanel">${sourcesHtml()}</div>`;
  const show = (id) => {
    state.tab = id;
    el.querySelectorAll('[role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)));
    el.querySelectorAll('.tabpanel').forEach((p) => { p.hidden = p.dataset.panel !== id; });
    const p = el.querySelector(`[data-panel="${id}"]`);
    if (id === 'wiki' && !p.dataset.done) { p.dataset.done = 1; fillWiki(tw, p); }
    if (id === 'clim' && !p.dataset.done) { p.dataset.done = 1; fillClimate(tw, p); }
  };
  el.querySelectorAll('[role=tab]').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
  show(state.tab);
}


// ---------- change mosaic: every precomputed township box in view ----------
// Zoomed in, the change layer follows the map: wherever you pan, the boxes
// in view load and can be hovered and clicked. No area is singled out.
const mosaic = { layer: L.layerGroup().addTo(map), shown: new Map(), data: new Map(), on: true };
const townGridOf = (tw) => core.makeGrid(tw.lat, tw.lon, TOWN_SIZE);
const gridBounds = (g) => L.latLngBounds([[g.south, g.west], [g.north, g.east]]);
const settled = new Map(); // code -> resolved data, for synchronous hover lookups
// One turn at a time, each in a quiet moment between frames.
let lastTurn = Promise.resolve();
const turn = () => (lastTurn = lastTurn.then(() => new Promise((ok) => (window.requestIdleCallback ? requestIdleCallback(ok, { timeout: 250 }) : setTimeout(ok, 16)))));
function townCls(tw) {
  if (mosaic.data.has(tw.c)) return mosaic.data.get(tw.c);
  const job = (async () => {
    const grid = townGridOf(tw);
    const img = new Image();
    img.src = `${cacheBase()}/${tw.c}/cls.png`;
    await img.decode();
    await turn(); // the pictures download together, but are worked through one at a time so the map keeps moving
    const c = document.createElement('canvas');
    c.width = grid.w; c.height = grid.h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    const px = x.getImageData(0, 0, grid.w, grid.h).data;
    const cls = new Uint8Array(grid.w * grid.h);
    for (let i = 0; i < cls.length; i++) cls[i] = Math.min(5, Math.round(px[i * 4] / 40));
    x.putImageData(new ImageData(core.rgbaChange({ cls }, grid, 215), grid.w, grid.h), 0, 0);
    const blob = await new Promise((ok) => c.toBlob(ok)); // encoded off the main thread, unlike toDataURL
    const d = { grid, cls, url: URL.createObjectURL(blob) };
    settled.set(tw.c, d);
    return d;
  })();
  mosaic.data.set(tw.c, job);
  job.catch(() => mosaic.data.delete(tw.c));
  return job;
}
function updateMosaic() {
  if (flying) { map.once('moveend', () => setTimeout(updateMosaic)); return; } // wait until the camera has landed
  const off = !mosaic.on || map.getZoom() < 11 || !TOWNS.length;
  const view = map.getBounds().pad(0.25);
  const cur = state.last?.town?.c; // the open result already draws its own layer
  const mid = map.getCenter();
  // A comparison of other dates must not have these multi-year colours showing through its box.
  const own = job ? core.makeGrid(state.lat, state.lon, state.size) : state.last && !state.last.town ? state.last.grid : null;
  const box = own && gridBounds(own);
  const want = off ? [] : TOWNS.filter((tw) => tw.c !== cur && TOWN_STATS[tw.c] && !(box && box.intersects(gridBounds(townGridOf(tw)))) && view.intersects(gridBounds(townGridOf(tw))))
    .sort((a, b) => mid.distanceTo([a.lat, a.lon]) - mid.distanceTo([b.lat, b.lon])).slice(0, 40); // nearest first
  const keep = new Set(want.map((tw) => tw.c));
  for (const [c, layers] of mosaic.shown) {
    if (!keep.has(c)) { layers.forEach((l) => mosaic.layer.removeLayer(l)); mosaic.shown.delete(c); }
  }
  for (const tw of want) {
    if (mosaic.shown.has(tw.c)) continue;
    mosaic.shown.set(tw.c, []);
    townCls(tw).then((d) => {
      const slot = mosaic.shown.get(tw.c);
      if (!slot || slot.length) return;
      const b = gridBounds(d.grid);
      slot.push(
        L.imageOverlay(d.url, b, { opacity: wayback.on ? 0.3 : 0.8, interactive: false }),
        L.rectangle(b, { color: '#7cc4ff', weight: 1, opacity: 0.45, dashArray: '4 4', fill: false, interactive: false }),
      );
      slot.forEach((l) => mosaic.layer.addLayer(l));
    }).catch(() => {});
  }
}
map.on('moveend zoomend', updateMosaic);

// Which precomputed box (or the current result) is under a point.
function boxAt(latlng) {
  if (state.last && gridBounds(state.last.grid).contains(latlng)) {
    return { grid: state.last.grid, cls: state.last.change.cls, tw: state.last.town || null, current: true };
  }
  for (const c of mosaic.shown.keys()) {
    const tw = townByCode(c);
    if (!tw) continue;
    const g = townGridOf(tw);
    if (gridBounds(g).contains(latlng)) return { grid: g, tw, cls: settled.get(c)?.cls };
  }
  return null;
}
function classAt(grid, cls, latlng) {
  const gx = Math.floor(((latlng.lng - grid.west) / (grid.east - grid.west)) * grid.w);
  const gy = Math.floor(((grid.north - latlng.lat) / (grid.north - grid.south)) * grid.h);
  return gx >= 0 && gy >= 0 && gx < grid.w && gy < grid.h ? cls[gy * grid.w + gx] : 0;
}
function whatIsHere(latlng) {
  if (map.getZoom() < 11) return '';
  const hit = boxAt(latlng);
  if (!hit) return t('這裡還沒算過：點一下，再按「開始比對」', 'Not computed here: click, then “Run comparison”');
  if (!hit.cls) return hit.tw ? townName(hit.tw) : '';
  const c = core.CLASSES[classAt(hit.grid, hit.cls, latlng)];
  const what = c ? t(c.label, c.en) : t('沒有明顯變化', 'No clear change');
  return hit.tw ? `${what}  ${townName(hit.tw)}` : what;
}
function deepClick(latlng) {
  stopTour();
  const hit = boxAt(latlng);
  if (hit?.current) return;
  if (hit?.tw) { openTown(hit.tw, true, { fly: false }); return; }
  moveBoxTo(latlng);
}

// Change-layer on/off switch.
const mosaicCtrl = L.control({ position: 'bottomleft' });
mosaicCtrl.onAdd = () => {
  const d = L.DomUtil.create('div', 'wb-ctrl leaflet-bar');
  d.innerHTML = '<button type="button" aria-pressed="true"></button>';
  L.DomEvent.disableClickPropagation(d);
  d.querySelector('button').addEventListener('click', (e) => {
    mosaic.on = !mosaic.on;
    e.currentTarget.setAttribute('aria-pressed', String(mosaic.on));
    labelMosaic(); updateMosaic();
  });
  return d;
};
mosaicCtrl.addTo(map);
function labelMosaic() {
  const b = mosaicCtrl.getContainer().querySelector('button');
  b.classList.add('switch');
  b.innerHTML = `<span class="sw-track" aria-hidden="true"><i></i></span><span>${t('變化圖層', 'Change layer')}</span>`;
  b.setAttribute('aria-label', mosaic.on ? t('變化圖層：開', 'Change layer: on') : t('變化圖層：關', 'Change layer: off'));
  b.title = t('拉近地圖時，顯示畫面內所有鄉鎮已算好的變化', 'When zoomed in, show the computed change of every township box in view');
}
labelMosaic();

// Official debris-flow potential streams (農業部), off by default, loaded on first use.
const debris = { on: false, layer: null, loading: null };
const DEBRIS_RISK = { 高: '#dc2626', 中: '#ea8a00', 低: '#d4b106', 持續觀察: '#8a96a3' };
const DEBRIS_RISK_EN = { 高: 'High', 中: 'Medium', 低: 'Low' };
async function toggleDebris(btn) {
  debris.on = !debris.on;
  btn.setAttribute('aria-pressed', String(debris.on));
  labelDebris();
  if (!debris.on) { debris.layer?.remove(); return; }
  if (!debris.layer) {
    debris.loading ??= fetch('data/debris-streams.geojson').then((r) => r.json());
    try {
      const geo = await debris.loading;
      const renderer = L.canvas({ padding: 0.3 });
      debris.layer = L.geoJSON(geo, {
        renderer,
        style: (f) => ({ color: DEBRIS_RISK[f.properties.r] || '#8a96a3', weight: f.properties.r === '高' ? 3 : 2, opacity: 0.95 }),
        onEachFeature: (f, l) => {
          const p = f.properties;
          // Built when opened, so it follows the language chosen at that moment.
          l.bindPopup(() => {
            const tw = TOWNS.find((x) => x.k === p.k && x.n === p.t);
            const homes = t(p.h, p.h === '無' ? 'none' : String(p.h).replace('戶以上', '+').replace('戶', ''));
            const risk = p.r === '持續觀察' ? t(p.r, 'Watch') : t(`${p.r}風險`, `${DEBRIS_RISK_EN[p.r] || p.r} risk`);
            return `<b>${esc(p.n && p.n !== '-' ? p.n : t('未命名野溪', 'Unnamed stream'))}</b>${t('（', ' (')}${esc(risk)}${t('）', ')')}<br>${esc(tw ? t(p.k + p.t + p.v, `${p.v}, ${townName(tw)}`) : p.k + p.t + p.v)}<br>${t('保全住戶', 'Households')} ${esc(homes)}${p.m ? `・${esc(p.m)}` : ''}<br><a href="hazard.html">${t('土石流與坡地頁', 'Debris-flow page')}</a>`;
          });
        },
      });
    } catch { debris.on = false; btn.setAttribute('aria-pressed', 'false'); labelDebris(); status(t('土石流資料讀取失敗。', 'Could not load debris-flow data.'), true); return; }
  }
  if (debris.on) debris.layer.addTo(map);
}
const debrisCtrl = L.control({ position: 'bottomleft' });
debrisCtrl.onAdd = () => {
  const d = L.DomUtil.create('div', 'wb-ctrl leaflet-bar');
  d.innerHTML = '<button type="button" aria-pressed="false" class="switch"></button>';
  L.DomEvent.disableClickPropagation(d);
  d.querySelector('button').addEventListener('click', (e) => toggleDebris(e.currentTarget));
  return d;
};
debrisCtrl.addTo(map);
function labelDebris() {
  const b = debrisCtrl.getContainer().querySelector('button');
  b.innerHTML = `<span class="sw-track" aria-hidden="true"><i></i></span><span>${t('土石流潛勢溪流', 'Debris-flow streams')}</span>`;
  b.title = t('農業部公告的 1,745 條土石流潛勢溪流，顏色代表風險等級', 'Official debris-flow potential streams, coloured by risk');
}
labelDebris();

// The township under the map centre, shown in the headline as you pan.
function pip(latlng, rings) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.lat > latlng.lat) !== (b.lat > latlng.lat)
        && latlng.lng < ((b.lng - a.lng) * (latlng.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside;
    }
  }
  return inside;
}
function townAt(latlng) {
  for (const [c, layer] of layerByCode) {
    const bb = layer.getBounds();
    if (!bb.isValid() || !bb.contains(latlng)) continue;
    const ll = layer.getLatLngs();
    const polys = Array.isArray(ll[0][0]) ? ll : [ll]; // MultiPolygon vs Polygon
    if (polys.some((rings) => pip(latlng, rings))) return townByCode(c);
  }
  return null;
}
function renderHere() {
  const el = $('heroHere');
  if (flying || tour.on || map.getZoom() < 10) { el.hidden = true; return; }
  const tw = townAt(map.getCenter());
  if (!tw) { el.hidden = true; return; }
  const m = metricNow();
  el.hidden = false;
  el.innerHTML = `${t('地圖中心', 'Map centre')}${t('：', ': ')}<b>${esc(townName(tw))}</b>${t('，', ', ')}${t(m.zh, m.en)} ${reliable(tw) ? fmtVal(value(tw, m), m) : t('影像不足', 'too few images')}
    <button type="button" class="hero-link">${t('打開這一區', 'Open it')}</button>`;
  el.querySelector('button').addEventListener('click', () => openTown(tw, true, { fly: map.getZoom() < 12 }));
}
map.on('moveend', renderHere);

// ---------- headline over the map, guided tour, random pick ----------
const HERO_SAY = {
  built: ['公頃從植被變成建地或裸露地', 'ha turned from vegetation into buildings or bare ground'],
  veggain: ['公頃重新長出植被', 'ha grew new vegetation'],
  vegloss: ['公頃植被消失，但沒有變成建地', 'ha lost vegetation without being built on'],
  waterloss: ['公頃水面消失：填平、乾涸或蓋上光電板', 'ha of water disappeared: filled, dried up or covered by solar panels'],
  watergain: ['公頃出現新的水面', 'ha of new water appeared'],
  green: ['個百分點：平均綠覆率的變化', 'points: change in average green cover'],
};
let heroShown = 0, heroAnim = 0;
function heroColor(m, v) {
  if (m.id === 'green') return v >= 0 ? '#4ade80' : '#fb923c';
  const c = { built: '#f87171', veggain: '#4ade80', vegloss: '#facc15', waterloss: '#e879f9', watergain: '#60a5fa' };
  return c[m.id];
}
function renderHero() {
  if (!TOWNS.length) return;
  const m = metricNow(), k = $('county').value;
  const ok = TOWNS.filter((tw) => reliable(tw) && (!k || tw.k === k));
  const v = m.id === 'green' ? ok.reduce((a, tw) => a + value(tw, m), 0) / (ok.length || 1) : ok.reduce((a, tw) => a + value(tw, m), 0);
  $('heroScope').textContent = t(`${k || RG().scopeZh}，${TOWN_A} → ${TOWN_B}`, `${k ? countyLabel(k) : RG().en}, ${TOWN_A} → ${TOWN_B}`);
  const [zh, en] = HERO_SAY[m.id];
  $('heroUnit').textContent = '';
  $('heroNum').style.color = heroColor(m, v);
  const fmt = (x) => (m.id === 'green' ? `${x > 0 ? '+' : ''}${x.toFixed(1)}` : Math.round(x).toLocaleString());
  // Count up from the previous figure: the one orchestrated motion on the page.
  cancelAnimationFrame(heroAnim);
  const from = heroShown, t0 = performance.now(), dur = reducedMotion() ? 0 : 900;
  const tick = (now) => {
    const p = dur ? Math.min(1, (now - t0) / dur) : 1, e = 1 - (1 - p) ** 3;
    $('heroNum').textContent = fmt(from + (v - from) * e);
    if (p < 1) heroAnim = requestAnimationFrame(tick); else heroShown = v;
  };
  heroAnim = requestAnimationFrame(tick);
  let say = t(zh, en);
  if (tour.on) {
    const tw = tour.list[tour.i];
    say = t(`導覽第 ${tour.i + 1}／${tour.list.length} 站：${townName(tw)}，${fmtVal(value(tw, m), m)}`,
      `Tour stop ${tour.i + 1} of ${tour.list.length}: ${townName(tw)}, ${fmtVal(value(tw, m), m)}`);
  } else {
    say += t(`。統計 ${ok.length} 個${RG().unitZh}周邊 5 × 5 公里。`, `, across ${ok.length} ${RG().unitEn} (5 × 5 km around each centre).`);
  }
  $('heroSay').textContent = say;
  const n = $('tourCount').value;
  $('tourBtn').textContent = tour.on ? t('停止導覽', 'Stop tour') : t(`播放${k ? k : RG().zh}變化最多的 ${n} 個地方`, `Tour the ${n} biggest changes${k ? ` in ${countyLabel(k)}` : ''}`);
  $('randomBtn').textContent = t('隨機看一區', 'Surprise me');
}

// Guided tour, played like a video: play/pause, previous/next, a progress bar for the
// current stop, and the user chooses how many stops and how long each one stays.
const tour = { on: false, paused: false, i: 0, list: [], timer: 0, left: 0, at: 0, dwell: 7000, prog: 0 };
function tourList() {
  const k = $('county').value, m = metricNow();
  return TOWNS.filter((tw) => reliable(tw) && (!k || tw.k === k)).sort((a, b) => value(b, m) - value(a, m)).slice(0, +$('tourCount').value);
}
function startTour() {
  setJob(null);
  tour.list = tourList();
  if (!tour.list.length) return;
  tour.on = true; tour.paused = false; tour.i = 0; tour.dwell = +$('tourDwell').value;
  tour.prog = setInterval(updateTourBar, 100);
  tourStep();
}
function tourStep() {
  if (!tour.on) return;
  if (tour.i >= tour.list.length) { stopTour(); return; }
  openTown(tour.list[tour.i], false);
  renderHero();
  tour.left = tour.dwell;
  if (!tour.paused) scheduleStop();
  updateTourBar();
}
function scheduleStop() {
  clearTimeout(tour.timer);
  tour.at = Date.now();
  tour.timer = setTimeout(() => { tour.i++; tourStep(); }, tour.left);
}
function pauseTour() {
  if (!tour.on || tour.paused) return;
  tour.paused = true;
  clearTimeout(tour.timer);
  tour.left -= Date.now() - tour.at; // keep the time left in this stop
  updateTourBar(); renderHero();
}
function resumeTour() {
  if (!tour.on || !tour.paused) return;
  tour.paused = false;
  scheduleStop();
  if (tour.list[tour.i] && state.last) sweepSwipe();
  updateTourBar(); renderHero();
}
function jumpTour(d) {
  if (!tour.on) return;
  clearTimeout(tour.timer);
  tour.i = Math.max(0, Math.min(tour.list.length - 1, tour.i + d));
  tourStep();
}
function stopTour() {
  if (!tour.on) return;
  tour.on = false; tour.paused = false; clearTimeout(tour.timer); clearInterval(tour.prog);
  renderHero(); updateTourBar();
}
// Progress of the current stop, 0 to 1.
function tourFraction() {
  if (!tour.on) return 0;
  const left = tour.paused ? tour.left : tour.left - (Date.now() - tour.at);
  return Math.min(1, Math.max(0, 1 - left / tour.dwell));
}
function updateTourBar() {
  const on = tour.on;
  $('tourFill').style.width = `${on ? tourFraction() * 100 : 0}%`;
  $('tourPlay').textContent = on && !tour.paused ? '❚❚' : '▶';
  $('tourPlay').classList.toggle('is-playing', on && !tour.paused);
  document.getElementById('tourBar')?.classList.toggle('is-touring', on);
  $('tourPlay').setAttribute('aria-label', on && !tour.paused ? t('暫停', 'Pause') : t('播放', 'Play'));
  $('tourPrev').disabled = !on || tour.i === 0;
  $('tourNext').disabled = !on || tour.i >= tour.list.length - 1;
  $('tourCountLbl').textContent = t('站數', 'Stops');
  $('tourDwellLbl').textContent = t('每站秒數', 'Seconds per stop');
  $('tourBar').classList.toggle('on', on);
}
$('tourBtn').addEventListener('click', () => (tour.on ? stopTour() : startTour()));
$('tourPlay').addEventListener('click', () => {
  if (!tour.on) startTour(); else if (tour.paused) resumeTour(); else pauseTour();
});
$('tourPrev').addEventListener('click', () => jumpTour(-1));
$('tourNext').addEventListener('click', () => jumpTour(1));
$('tourDwell').addEventListener('change', (e) => { tour.dwell = +e.target.value; });
$('tourCount').addEventListener('change', () => {
  if (tour.on) { tour.list = tourList(); if (tour.i >= tour.list.length) { clearTimeout(tour.timer); tour.i = tour.list.length - 1; tourStep(); return; } updateTourBar(); }
  renderHero();
});
// Space pauses or resumes the tour, unless the user is typing or using a control.
document.addEventListener('keydown', (e) => {
  if (!tour.on || e.code !== 'Space' || e.target.closest('input, select, textarea, button, a')) return;
  e.preventDefault();
  tour.paused ? resumeTour() : pauseTour();
});
$('randomBtn').addEventListener('click', () => {
  stopTour();
  const k = $('county').value, m = metricNow();
  const pool = TOWNS.filter((tw) => reliable(tw) && (!k || tw.k === k)).sort((a, b) => value(b, m) - value(a, m));
  const top = pool.slice(0, Math.max(3, Math.ceil(pool.length * 0.4)));
  if (top.length) openTown(top[Math.floor(Math.random() * top.length)], true);
});

// ---------- township info tabs: figures, Wikipedia, climate, sources ----------
const wikiCache = new Map(), climCache = new Map();
async function wikiFor(tw) {
  if (wikiCache.has(tw.c)) return wikiCache.get(tw.c);
  const job = (async () => {
    for (const title of [`${tw.k}${tw.n}`, `${tw.n} (${tw.k})`, tw.n]) {
      const r = await fetch(`https://zh.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, { headers: { 'Accept-Language': 'zh-TW' } });
      if (!r.ok) continue;
      const d = await r.json();
      if (d.type === 'standard' && d.extract) return d;
    }
    return null;
  })();
  wikiCache.set(tw.c, job);
  return job;
}
async function climateFor(tw) {
  if (climCache.has(tw.c)) return climCache.get(tw.c);
  const job = (async () => {
    const u = `https://archive-api.open-meteo.com/v1/archive?latitude=${tw.lat}&longitude=${tw.lon}`
      + `&start_date=${TOWN_A}-01-01&end_date=${TOWN_B}-12-31&daily=precipitation_sum,temperature_2m_mean&timezone=Asia%2FTaipei`;
    const d = await (await fetch(u)).json();
    const years = {};
    d.daily.time.forEach((day, i) => {
      const y = day.slice(0, 4);
      years[y] ??= { rain: 0, temp: 0, n: 0 };
      years[y].rain += d.daily.precipitation_sum[i] || 0;
      if (d.daily.temperature_2m_mean[i] != null) { years[y].temp += d.daily.temperature_2m_mean[i]; years[y].n++; }
    });
    return Object.entries(years).map(([y, v]) => ({ y: +y, rain: v.rain, temp: v.n ? v.temp / v.n : NaN }));
  })();
  climCache.set(tw.c, job);
  job.catch(() => climCache.delete(tw.c));
  return job;
}
function fillWiki(tw, el) {
  el.innerHTML = `<p class="note">${t('載入維基百科…', 'Loading Wikipedia…')}</p>`;
  wikiFor(tw).then((d) => {
    if (state.last?.town !== tw) return;
    el.innerHTML = d
      ? `<div class="wiki">
          <div><h4>${esc(d.title)}</h4><p>${esc(d.extract)}</p>
          <a href="${esc(d.content_urls?.desktop?.page || '#')}" target="_blank" rel="noopener">${t('在維基百科閱讀全文', 'Read on Wikipedia')}</a></div></div>
          <p class="note">${t('文字來自維基百科，依 <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hant" target="_blank" rel="noopener">CC BY-SA 4.0</a> 授權。', 'Text from Wikipedia under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>.')}</p>`
      : `<p class="note">${t('維基百科沒有找到這一區的條目。', 'No Wikipedia article found for this township.')}</p>`;
  }).catch(() => { el.innerHTML = `<p class="note err">${t('維基百科暫時無法連線，稍後再試。', 'Wikipedia is unreachable right now. Try again later.')}</p>`; });
}
function fillClimate(tw, el) {
  el.innerHTML = `<p class="note">${t('載入氣候資料…', 'Loading climate data…')}</p>`;
  climateFor(tw).then((rows) => {
    if (state.last?.town !== tw) return;
    const max = Math.max(...rows.map((r) => r.rain));
    const dry = rows.reduce((a, b) => (b.rain < a.rain ? b : a));
    el.innerHTML = `<p class="note">${t(`公所附近每年的雨量和平均氣溫。最乾的一年是 ${dry.y} 年（${Math.round(dry.rain).toLocaleString()} 毫米）；雨少的年份植被和水體變化通常比較大。`,
      `Yearly rainfall and mean temperature near the township office. The driest year was ${dry.y} (${Math.round(dry.rain).toLocaleString()} mm); dry years usually show larger vegetation and water changes.`)}</p>
      <ul class="clim">${rows.map((r) => `<li class="${r.y === TOWN_A || r.y === TOWN_B ? 'cmp' : ''}"><span>${r.y}</span>
        <span class="tbar"><i style="width:${(100 * r.rain) / max}%"></i></span>
        <span class="val">${Math.round(r.rain).toLocaleString()}${t(' 毫米', ' mm')}</span><span class="val">${r.temp.toFixed(1)}°C</span></li>`).join('')}</ul>
      <p class="note">${t('粗體是比對的兩年。', 'Bold rows are the two compared years.')} <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a>${t('（CC BY 4.0，源自 Copernicus ERA5）', ' (CC BY 4.0, from Copernicus ERA5)')}</p>`;
  }).catch(() => { el.innerHTML = `<p class="note err">${t('氣候資料暫時無法連線，稍後再試。', 'Climate data is unreachable right now. Try again later.')}</p>`; });
}
function sourcesHtml() {
  const li = (name, what, url) => `<li><a href="${url}" target="_blank" rel="noopener">${name}</a><span>${what}</span></li>`;
  return `<ul class="sources">
    ${li('Sentinel-2 L2A (Copernicus / ESA)', t('10 公尺衛星影像，經 Microsoft Planetary Computer 取得', '10 m satellite imagery, via Microsoft Planetary Computer'), 'https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a')}
    ${li('Landsat 8 / 9 (USGS / NASA)', t('30 公尺衛星影像，2013 年起，補足多雲的年份', '30 m satellite imagery since 2013, filling cloudy years'), 'https://planetarycomputer.microsoft.com/dataset/landsat-c2-l2')}
    ${li('Esri World Imagery Wayback', t('2014 年起的歷史高解析影像（高解析時光機）', 'Archived high-resolution imagery since 2014 (hi-res time machine)'), 'https://livingatlas.arcgis.com/wayback/')}
    ${li(t('鄉鎮市區界線（內政部國土測繪中心）', 'Township boundaries (NLSC, Ministry of the Interior)'), t('368 個鄉鎮市區的範圍', 'Boundaries of the 368 townships'), 'https://data.gov.tw/dataset/7441')}
    ${li('OpenStreetMap Nominatim', t('鄉鎮公所位置與地名搜尋', 'Township office locations and place search'), 'https://nominatim.openstreetmap.org/')}
    ${li(t('維基百科', 'Wikipedia'), t('地方簡介（CC BY-SA 4.0）', 'Place summaries (CC BY-SA 4.0)'), 'https://zh.wikipedia.org/')}
    ${li('NASA Blue Marble / Black Marble', t('開場地球的日夜影像', 'Day and night Earth imagery on the opening globe'), 'https://visibleearth.nasa.gov/collection/1484/blue-marble')}
    ${li('Open-Meteo', t('歷年雨量與氣溫（ERA5，CC BY 4.0）', 'Yearly rainfall and temperature (ERA5, CC BY 4.0)'), 'https://open-meteo.com/')}
  </ul><p class="note">${t('變化分類由本站以 NDVI、NDWI、NDBI 自動判讀，不是官方資料。', 'Change classes are derived automatically from NDVI, NDWI and NDBI by this site; they are not official data.')}</p>`;
}

// ---------- search ----------
async function search() {
  const q = $('q').value.trim();
  if (!q) return;
  status(t(`搜尋「${q}」…`, `Searching for “${q}”…`));
  try {
    const u = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=tw&accept-language=zh-TW&q=${encodeURIComponent(q)}`;
    const [hit] = await (await fetch(u)).json();
    if (!hit) { status(t(`找不到「${q}」，換個寫法，或直接在地圖上點選。`, `No match for “${q}”. Try another spelling, or click the map.`), true); return; }
    state.lat = +hit.lat; state.lon = +hit.lon;
    clearPreset(); drawBox(true); clearOverlay();
    const short = hit.display_name.split(',').slice(0, 3).join(t('、', ', '));
    state.place = q; $('town').value = ''; clearTownLine();
    status(t(`已移到 ${short}。`, `Moved to ${short}.`));
  } catch {
    status(t('地點搜尋暫時無法使用，請直接在地圖上點選。', 'Place search is unavailable right now. Click the map instead.'), true);
  }
}
$('qbtn').addEventListener('click', search);
$('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });

// ---------- run ----------
// `redo` (optional) rebuilds the message when the language changes.
function status(msg, err = false, redo = null) {
  state.statusRedo = redo;
  for (const id of ['status', 'formStatus']) { $(id).textContent = msg; $(id).classList.toggle('err', err); }
}

$('form').addEventListener('submit', (e) => { e.preventDefault(); markOpened(); start(); });
$('stop').addEventListener('click', () => state.ctrl?.abort());

// Recently computed comparisons are kept on this device, so opening a place again does not download everything twice.
// Pressing "Run comparison" always computes afresh.
const KEEP = 12, RESULT_VERSION = 1; // raise the version when the detection rules in core.js or pairs.js change
const resultKey = (P) => [RESULT_VERSION, state.lat.toFixed(4), state.lon.toFixed(4), state.size, ...P.A, ...P.B].join(',');
const results = {
  store(mode) {
    this.db ??= new Promise((ok, fail) => {
      const r = indexedDB.open('earth-diff', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('results', { keyPath: 'key' }).createIndex('at', 'at');
      r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
    });
    return this.db.then((db) => db.transaction('results', mode).objectStore('results'));
  },
  ask: (r) => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); }),
  async get(key) {
    try {
      const x = await this.ask((await this.store('readonly')).get(key));
      // A period that had only just ended may have gained images since: use it for 3 days.
      const settled = x && x.at - Date.parse(x.last.P.B[1]) > 30 * 864e5;
      return x && (settled || Date.now() - x.at < 3 * 864e5) ? x : null;
    } catch { return null; } // private browsing or storage blocked: just compute
  },
  async put(key, last, weak) {
    try {
      await this.ask((await this.store('readwrite')).put({ key, at: Date.now(), last, weak }));
      const s = await this.store('readwrite'), old = await this.ask(s.index('at').getAllKeys());
      old.slice(0, Math.max(0, old.length - KEEP)).forEach((k) => s.delete(k));
    } catch { /* full or blocked: nothing is lost but speed */ }
  },
};

// The block under the map shows how a comparison is going, then what it found, instead of the island-wide figure.
function setJob(next) {
  const was = job?.state;
  job = next && { ...(next.fresh ? {} : job), ...next };
  $('hero').classList.toggle('has-job', !!job);
  $('job').hidden = !job;
  if (job) drawJob();
  if (was !== job?.state) updateMosaic();
}
function jobPlace() {
  const tw = TOWNS.length ? townAt(L.latLng(state.lat, state.lon)) : null;
  return tw ? townName(tw) : state.place || `${state.lat.toFixed(3)}°N, ${state.lon.toFixed(3)}°E`;
}
function drawJob() {
  const el = $('job'), P = job.P;
  const head = `<p class="hero-scope">${esc(jobPlace())}${t('，', ', ')}${esc(P.labA)} → ${esc(P.labB)}</p>`;
  const btn = (id, label, ghost) => `<button type="button" class="hero-btn${ghost ? ' ghost' : ''}" data-job="${id}">${label}</button>`;
  if (job.state === 'run') {
    // Only the bar and the words change while it runs, so the button never moves under a finger.
    if (!el.querySelector('.job-bar')) {
      el.innerHTML = `${head}<p class="job-say"></p><div class="job-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="${t('比對進度', 'Progress')}"><i></i></div><div class="hero-actions">${btn('stop', t('停止', 'Stop'), true)}</div>`;
    }
    el.querySelector('.job-say').textContent = job.say;
    el.querySelector('.job-bar').setAttribute('aria-valuenow', Math.round(job.pct));
    el.querySelector('.job-bar i').style.width = `${job.pct}%`;
    return;
  }
  if (job.state === 'done') {
    const area = state.last?.change.areaHa || [], k = [1, 2, 3, 4, 5].reduce((m, i) => ((area[i] || 0) > (area[m] || 0) ? i : m), 1), v = area[k] || 0;
    const m = METRICS.find((x) => x.i === k - 1);
    el.innerHTML = `${head}<p class="hero-fig"><span class="hero-num" style="color:${heroColor(m)}">${v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString()}</span></p>
      <p class="hero-say">${v < 0.05 ? t('公頃：這個範圍沒有找到明顯變化。', 'ha: no clear change found in this area.') : `${t(HERO_SAY[m.id][0], HERO_SAY[m.id][1])}${t('，是這裡最大的變化。', ', the largest change here.')}`}</p>
      <div class="hero-actions">${btn('see', t('看前後對照', 'See before and after'))}${btn('close', REGION === 'hk' ? t('回到香港', 'Back to Hong Kong') : t('回到全台', 'Back to all'), true)}</div>`;
    return;
  }
  el.innerHTML = `${head}<p class="job-say">${esc(job.say)}</p><div class="hero-actions">${btn('retry', t('再試一次', 'Try again'))}${btn('close', t('關閉', 'Close'), true)}</div>`;
}
$('job').addEventListener('click', (e) => {
  const a = e.target.closest('[data-job]')?.dataset.job;
  if (a === 'stop') state.ctrl?.abort();
  if (a === 'retry') start();
  if (a === 'close') { setJob(null); setOverview(true); if (REGION) { const b = regionBounds(); if (state.last) reducedMotion() ? map.fitBounds(b, fitPad()) : map.flyToBounds(b, { ...fitPad(), duration: 1.1 }); } }
  if (a === 'see') { showPane('result'); $('result').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }); }
});

// Browser network errors are in English and say nothing useful ("Failed to fetch").
function plainError(err) {
  if (!navigator.onLine) return t('目前沒有網路。連上後再試一次。', 'You are offline. Connect and try again.');
  if (err instanceof TypeError || /fetch|network|load failed|\b[45]\d\d\b/i.test(err.message || '')) {
    return t('連不上衛星影像資料庫。可能是網路不穩或對方正在忙，等一下再試。', 'Could not reach the satellite image archive. The connection may be unstable or the archive busy. Try again shortly.');
  }
  return err.message || t('發生錯誤，請再試一次。', 'Something went wrong. Please try again.');
}

async function start({ reuse = false } = {}) {
  const P = periods();
  if (P.A[0] > P.A[1] || P.B[0] > P.B[1]) { status(t('開始日期要早於結束日期。', 'The start date must be before the end date.'), true); return; }
  if (P.A[1] >= P.B[0]) { status(t('「之前」的時段要早於「之後」。', 'The “before” period must end before the “after” period starts.'), true); return; }
  showPane('result');
  setOverview(false);
  state.ctrl?.abort();
  lapse.ctrl?.abort(); stopLapse(); $('lapse').hidden = true;
  const ctrl = new AbortController();
  state.ctrl = ctrl;
  const grid = core.makeGrid(state.lat, state.lon, state.size), key = resultKey(P);
  if (reuse) {
    const x = await results.get(key);
    if (state.ctrl !== ctrl) return; // another place was opened meanwhile
    if (x) {
      state.last = x.last;
      state.hidden.clear();
      render();
      setJob({ fresh: true, state: 'done', P });
      const day = new Date(x.at).toLocaleDateString(lang === 'en' ? 'en-GB' : 'zh-TW');
      const msg = () => t(`這是 ${day} 在這台裝置算過的結果。按「開始比對」會重新計算。`, `Computed on this device on ${day}. “Run comparison” computes it again.`) + (x.weak ? ' ' + weakNote() : '');
      status(msg(), x.weak, msg);
      return;
    }
  }
  $('run').disabled = true; $('stop').hidden = false;
  let last = 0;
  try { last = +localStorage.getItem('earth-diff-secs') || 0; } catch { /* storage blocked */ }
  setJob({ fresh: true, state: 'run', P, pct: 3, say: '' });
  $('job').replaceChildren();
  const tell = (pct, msg) => {
    if (state.ctrl !== ctrl || !job) return;
    status(msg);
    setJob({ pct: Math.max(job?.pct || 0, pct), say: msg + (last ? t(`（上次花了 ${last} 秒）`, ` (last one took ${last} s)`) : '') });
  };
  const prog = { A: 0, B: 0 };
  const side = (k) => (k === 'A' ? t('之前', 'Before') : t('之後', 'After'));
  const both = (msg) => tell((prog.A + prog.B) / 2, msg);
  const t0 = performance.now();
  try {
    const one = async (k, [s, e]) => {
      prog[k] = 8; both(t('搜尋衛星影像…', 'Searching for satellite images…'));
      const items = await core.searchScenes(grid, s, e, { signal: ctrl.signal });
      if (!items.length) throw new Error(`${side(k)}${t('的時段沒有可用影像，試著把時段拉長。', ' period has no usable imagery. Try a longer period.')}`);
      const comp = await core.buildComposite(items, grid, {
        signal: ctrl.signal, onProgress: (m) => { prog[k] = prog[k] < 20 ? 20 : 45; both(`${side(k)}${t('：', ': ')}${m}`); } });
      if (!comp) throw new Error(`${side(k)}${t('的時段雲太多，試著換一段時間。', ' period is too cloudy. Try another time.')}`);
      prog[k] = 98; both(t(`${side(k)}的影像完成，等另一段…`, `${side(k)} images ready, waiting for the other period…`));
      return comp;
    };
    // Same season in different years: compare images matched by date, exactly as the weekly screening does.
    const pair = await pairedComposites(grid, P.A, P.B, { signal: ctrl.signal, onStage: (s, n, all) => {
      if (s === 'search') tell(5, t('尋找兩年日期相近的影像…', 'Looking for images taken on similar dates in both years…'));
      if (s === 'check') tell(10 + 45 * (n / all), t(`檢查雲量 ${n}／${all} 張…`, `Checking clouds, ${n} of ${all} images…`));
      if (s === 'load') tell(58, t(`下載 ${n} 組同季節影像…`, `Downloading ${n} same-season image pairs…`));
      if (s === 'got') tell(58 + 40 * (n / all), t(`下載同季節影像 ${n}／${all} 組…`, `Downloading same-season pairs, ${n} of ${all}…`));
    } });
    const [A, B] = pair || await Promise.all([one('A', P.A), one('B', P.B)]);
    if (state.ctrl !== ctrl || !job) return;
    const change = core.detectChange(A, B, grid);
    state.last = { rgbaA: core.rgbaTrueColor(A, grid), rgbaB: core.rgbaTrueColor(B, grid),
      datesA: A.dates, datesB: B.dates, change, grid, P, paired: !!pair };
    state.hidden.clear();
    render();
    account.addHistory(currentEntry());
    const secs = Math.round((performance.now() - t0) / 1000);
    const weak = !A.reliable || !B.reliable;
    setJob({ state: 'done' });
    status(t(`完成，花了 ${secs} 秒。`, `Done in ${secs} s.`) + (weak ? ' ' + weakNote() : ''), weak);
    results.put(key, state.last, weak);
    try { localStorage.setItem('earth-diff-secs', String(Math.max(1, secs))); } catch { /* storage blocked */ }
  } catch (err) {
    if (state.ctrl !== ctrl || !job) return; // stopped because another place was opened
    const msg = ctrl.signal.aborted ? t('已停止。', 'Stopped.') : plainError(err);
    if (!ctrl.signal.aborted) console.error(err);
    status(msg, !ctrl.signal.aborted);
    setJob({ state: 'fail', say: msg });
    $('paneEmpty').hidden = true; // the message says what happened; "nothing open yet" would contradict it
  } finally {
    if (state.ctrl === ctrl) { $('run').disabled = false; $('stop').hidden = true; }
  }
}

// ---------- 3D overview: the region as columns (skyline.js), shown until a place is opened ----------
const sky = { on: null, region: null, busy: false, want: false };
try { sky.off = localStorage.getItem('earth-diff-map-3d') === 'flat'; } catch { sky.off = false; }
let overview = true; // false while a place is open
function setOverview(v) { overview = v; updateSky(); }
function skyBox() { const m = $('map'), w = $('skyWrap'); w.style.top = `${m.offsetTop}px`; w.style.height = `${m.offsetHeight}px`; }
async function updateSky() {
  const custom = document.querySelector('.ptabs [data-pane=custom]')?.getAttribute('aria-selected') === 'true';
  const can = !!REGION && overview && !custom && !tour.on && !sky.broken;
  sky.want = can && !sky.off && $('splash').hidden;
  $('skyOn').hidden = !(can && sky.off);
  const wrap = $('skyWrap');
  if (!sky.want) { wrap.classList.remove('in'); if (!wrap.hidden) setTimeout(() => { if (!sky.want) wrap.hidden = true; }, reducedMotion() ? 0 : 450); return; }
  wrap.hidden = false; skyBox();
  if (sky.busy) return;
  sky.busy = true;
  try {
    if (!sky.on || sky.region !== REGION) {
      const region = REGION, [{ createSkyline }, shapes] = await Promise.all([import('./skyline.js?v=20261228C'), fetch(`data/shapes-${region}.json`).then((x) => x.json())]);
      await townsReady;
      sky.on?.dispose(); sky.region = region;
      const by = new Map(TOWNS.map((tw) => [String(tw.c), tw]));
      sky.by = by;
      sky.on = createSkyline($('sky'), { shapes, en: lang === 'en', keepOut: [128, 104], name: (c) => (by.has(c) ? townName(by.get(c)) : ''),
        aria: t('各鄉鎮變化量', 'Change by township'),
        onPick: (c) => { const tw = by.get(String(c)); if (!tw) return; sky.on.select(c); sky.on.focus([c]); setTimeout(() => { sky.on?.select(null); openTown(tw, true); }, reducedMotion() ? 0 : 520); } });
    }
    requestAnimationFrame(() => wrap.classList.add('in'));
    paintSky();
  } catch (e) { console.warn('3D map', e); sky.broken = true; wrap.hidden = true; $('skyOn').hidden = true; }
  sky.busy = false;
  if (sky.region !== REGION) updateSky();
}
function paintSky() {
  if (!sky.on || sky.region !== REGION || !sky.want) return;
  const m = metricNow(), k = $('county').value, hex = (c) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
  $('skyChips').innerHTML = `<button type="button" class="chip-now" aria-expanded="${$('skyChips').classList.contains('open')}"><span>${t('顯示', 'Showing')}：</span>${esc(t(m.zh, m.en))}</button>`.replace('：</span>', lang === 'en' ? ': </span>' : '：</span>') + METRICS.map((x) => `<button type="button" data-m="${x.id}" aria-pressed="${x === m}">${esc(t(x.zh, x.en))}</button>`).join('');
  sky.on.paint({ value: (c) => { const tw = sky.by.get(c); return tw && reliable(tw) ? value(tw, m) : null; }, fmt: (v) => fmtVal(v, m), ...(m.id === 'green' ? { color: '#22c55e', neg: '#f97316', diverging: true } : { color: hex(m.color) }), only: k ? (c) => sky.by.get(c)?.k === k : null });
  sky.on.focus(k ? TOWNS.filter((tw) => tw.k === k).map((tw) => tw.c) : null);
}
const setFlat = (v) => { sky.off = v; try { localStorage.setItem('earth-diff-map-3d', v ? 'flat' : '3d'); } catch { /* storage blocked */ } updateSky(); };
$('skyFlat').addEventListener('click', () => setFlat(true));
$('skyOn').addEventListener('click', () => setFlat(false));
const openChips = (on) => { $('skyChips').classList.toggle('open', on); $('skyChips').querySelector('.chip-now')?.setAttribute('aria-expanded', String(on)); };
$('skyWrap').addEventListener('pointerdown', (e) => { if (!e.target.closest('#skyChips')) openChips(false); });
// The figure card covers part of a wide map: it folds to the search row, by its button or as soon as the map is moved.
const foldHero = (on) => { $('hero').classList.toggle('fold', on); const b = $('heroFold'); b.setAttribute('aria-expanded', String(!on)); const s = b.querySelector('span'); s.dataset.zh = on ? '看說明和導覽' : '收起'; s.dataset.en = on ? 'Show figures and tour' : 'Hide'; s.textContent = t(s.dataset.zh, s.dataset.en); };
let heroHand = false;
try { if (localStorage.getItem('earth-diff-hero') === 'fold') foldHero(true); } catch { /* storage blocked */ }
$('heroFold').addEventListener('click', () => { heroHand = true; const on = !$('hero').classList.contains('fold'); foldHero(on); try { localStorage.setItem('earth-diff-hero', on ? 'fold' : ''); } catch { /* storage blocked */ } });
document.querySelector('.map-pane').addEventListener('pointerdown', (e) => {
  if (heroHand || $('hero').classList.contains('fold') || !e.target.closest('#map, #sky canvas')) return;
  const from = [e.clientX, e.clientY], end = () => { removeEventListener('pointermove', move); }, move = (m) => { if (Math.hypot(m.clientX - from[0], m.clientY - from[1]) < 12) return; end(); foldHero(true); $('heroFold').classList.add('ping'); };
  addEventListener('pointermove', move); addEventListener('pointerup', end, { once: true });
}, true);
$('skyChips').addEventListener('click', (e) => { if (e.target.closest('.chip-now')) { openChips(!$('skyChips').classList.contains('open')); return; } const b = e.target.closest('[data-m]'); if (!b) return; openChips(false); const at = $('skyChips').scrollLeft; $('metric').value = b.dataset.m; $('metric').dispatchEvent(new Event('change', { bubbles: true })); $('skyChips').scrollLeft = at; [...$('skyChips').querySelectorAll('[aria-pressed=true], .chip-now')].find((x) => x.offsetParent)?.focus({ preventScroll: true }); });
new ResizeObserver(() => { if (!$('skyWrap').hidden) skyBox(); }).observe($('map'));

// ---------- 3D ground view (terrain.js, loaded only when asked for) ----------
let ground = null;
async function groundData() {
  const { rgbaA, rgbaB, change, grid, P, town } = state.last;
  const pic = (rgba, sharp = true) => {
    const c = document.createElement('canvas'); c.width = grid.w; c.height = grid.h;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(sharp ? sharpened(rgba, grid.w, grid.h) : rgba), grid.w, grid.h), 0, 0);
    return c;
  };
  const T3 = await import('./terrain.js?v=8');
  // Townships have their heights prepared; anywhere else they are fetched for the box on screen.
  const heights = town ? await T3.loadHeights(`${cacheBase()}/${town.c}/dem.png`) : await (await import('./heights.js?v=1')).fetchHeights(grid);
  return { heights, a: pic(rgbaA), b: pic(rgbaB), marks: pic(core.rgbaChange(change, grid, 235), false), sizeKm: grid.sizeKm, name: town ? townName(town) : '', labels: [P.labA, P.labB] };
}
let flatResult = false; // the visitor's choice for results, shared with the township report
try { flatResult = localStorage.getItem('earth-diff-ground') === 'flat'; } catch { /* storage blocked */ }
const keepFlat = (v) => { flatResult = v; try { localStorage.setItem('earth-diff-ground', v ? 'flat' : '3d'); } catch { /* storage blocked */ } };
$('view3d').addEventListener('click', () => { keepFlat(false); openGround(false); });
async function openGround(auto) {
  const btn = $('view3d'), flat = [$('compare'), btn, document.querySelector('.zoom-hint'), document.querySelector('.toggles')];
  btn.disabled = true;
  try {
    const { mountStage } = await import('./terrain.js?v=8');
    const home = document.createElement('div'), hide = (on) => flat.forEach((x) => { x.style.display = on ? 'none' : ''; });
    $('compare').before(home); hide(true);
    ground = mountStage(home, { en: lang === 'en', auto, load: groundData, onClose: (user) => { if (user) keepFlat(true); ground = null; hide(false); home.remove(); if (user) btn.focus({ preventScroll: true }); } });
    if (!auto) home.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  } catch (e) { console.warn('3D view', e); status(t('立體地形載入失敗，請再試一次。', 'The 3D view could not load. Please try again.'), true); }
  btn.disabled = false;
}

// ---------- render ----------
function paint(canvas, rgba, grid) {
  canvas.width = grid.w; canvas.height = grid.h;
  canvas.getContext('2d').putImageData(new ImageData(rgba, grid.w, grid.h), 0, 0);
}
// Unsharp mask for display: c + k·(c − 3×3 blur). Makes 10 m edges (roads,
// buildings, field borders) easier to read without changing the analysis.
function sharpened(rgba, w, h, k = 0.7) {
  if (!$('sharpen').checked) return rgba;
  const out = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!rgba[i + 3] || x === 0 || y === 0 || x === w - 1 || y === h - 1) { out.set(rgba.subarray(i, i + 4), i); continue; }
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += rgba[i + (dy * w + dx) * 4 + c];
        out[i + c] = rgba[i + c] + k * (rgba[i + c] - s / 9);
      }
      out[i + 3] = rgba[i + 3];
    }
  }
  return out;
}

function changeRgba() {
  const { change, grid } = state.last;
  const rgba = core.rgbaChange(change, grid, 235);
  const solo = state.solo;
  if (state.hidden.size || solo != null) {
    for (let i = 0; i < change.cls.length; i++) {
      const c = change.cls[i];
      if (solo != null ? c !== solo : state.hidden.has(c)) rgba[i * 4 + 3] = 0;
    }
  }
  return rgba;
}

function render() {
  const { rgbaA, rgbaB, datesA, datesB, change, grid, P } = state.last;
  $('result').hidden = false;
  $('districts').hidden = true; state.distRows = null;
  paint($('cA'), sharpened(rgbaA, grid.w, grid.h), grid);
  paint($('cB'), sharpened(rgbaB, grid.w, grid.h), grid);
  resetView();
  // New result: sweep the divider across once so the change reveals itself.
  if (state.swept !== state.last) showPane('result');
  if (state.swept !== state.last && !reducedMotion()) {
    state.swept = state.last;
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / 1100), e = 1 - (1 - p) ** 3;
      setSwipe(100 - 50 * e);
      if (p < 1) requestAnimationFrame(step);
    };
    setSwipe(100); requestAnimationFrame(step);
  }
  repaintChange();
  $('labA').textContent = `${t('之前', 'Before')} ${P.labA}`;
  $('labB').textContent = `${t('之後', 'After')} ${P.labB}`;
  if (ground) ground.reload(); else if (!flatResult && !tour.on) openGround(true); // the 3D view follows the place
  // Which place, then what was compared.
  const where = state.last.town ? townName(state.last.town) : state.last.cache ? state.place : jobPlace();
  $('rTitle').textContent = t(`${where}，${P.labA} 對比 ${P.labB}`, `${where}, ${P.labA} vs ${P.labB}`);

  // Change breakdown: one stacked bar of how the changed area splits, then a tile per kind of change.
  const ul = $('legend');
  ul.innerHTML = '';
  const kinds = core.CLASSES.map((c, k) => (c ? { c, k, ha: change.areaHa[k], col: `rgb(${c.color.join(',')})` } : null)).filter(Boolean);
  const sumHa = kinds.reduce((a, x) => a + x.ha, 0) || 0.01;
  const boxHa = (grid.w * grid.h * grid.pixelM ** 2) / 1e4;
  const head = document.createElement('li');
  head.className = 'mix-head';
  head.innerHTML = `<div class="mix-total"><b>${fmtHa(sumHa)}</b><span>${t(`有變化，佔範圍 ${(100 * sumHa / boxHa).toFixed(1)}%`, `changed, ${(100 * sumHa / boxHa).toFixed(1)}% of the box`)}</span></div>
    <div class="mix-bar" aria-hidden="true">${kinds.map((x) => `<i data-k="${x.k}" style="flex-grow:${Math.max(x.ha, sumHa * 0.004)};background:${x.col}"></i>`).join('')}</div>`;
  ul.append(head);
  const solo = (k) => { state.solo = k; repaintChange(); };
  kinds.forEach(({ c, k, ha, col }) => {
    const li = document.createElement('li');
    li.className = 'mix-tile' + (state.hidden.has(k) ? ' off' : '');
    li.style.setProperty('--c', col);
    const full = t(c.label, c.en), short = full.split(/[（(]/)[0].trim(), note = full.slice(short.length).replace(/^[（(]|[）)]$/g, '');
    li.innerHTML = `<button type="button" aria-pressed="${!state.hidden.has(k)}" title="${esc(full)} · ${ground ? t('點一下只亮這一種', 'Click to light up only this') : t('點一下隱藏或顯示', 'Click to hide or show')}">
      <span class="nm">${esc(short)}</span>${note ? `<small>${esc(note)}</small>` : ''}
      <b class="ha" data-count="${ha}">${fmtHa(ha)}</b>
      <span class="share">${(100 * ha / sumHa).toFixed(0)}%</span></button>`;
    const btn = li.querySelector('button');
    btn.addEventListener('click', () => {
      if (ground?.view) { // in 3D a tile lights up its own kind of change; the same tile again puts everything back
        const on = !li.classList.contains('solo'), c2 = document.createElement('canvas'), draw = (keep) => {
          const px = core.rgbaChange(change, grid, 235); if (keep != null) for (let i = 0; i < change.cls.length; i++) if (change.cls[i] !== keep) px[i * 4 + 3] = 0;
          paint(c2, px, grid); return c2;
        };
        ul.querySelectorAll('.mix-tile').forEach((x) => { x.classList.toggle('solo', on && x === li); x.querySelector('button').setAttribute('aria-pressed', String(!on || x === li)); });
        ul.classList.toggle('soloing', on);
        draw(on ? k : null); ground.only(on ? c2 : null, c2, short);
        if (on) ground.el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
        return;
      }
      const off = !state.hidden.has(k);
      off ? state.hidden.add(k) : state.hidden.delete(k);
      li.classList.toggle('off', off);
      ul.querySelector(`.mix-bar i[data-k="${k}"]`)?.classList.toggle('off', off);
      btn.setAttribute('aria-pressed', String(!off));
      repaintChange();
    });
    if (!TOUCH) {
      btn.addEventListener('mouseenter', () => { if (ground) return; solo(k); ul.classList.add('soloing'); li.classList.add('solo'); });
      btn.addEventListener('mouseleave', () => { if (ground) return; solo(null); ul.classList.remove('soloing'); li.classList.remove('solo'); });
    }
    ul.append(li);
  });
  countUp(ul, fmtHa);

  const totalHa = (grid.w * grid.h * grid.pixelM ** 2) / 1e4;
  const changedHa = change.areaHa.slice(1).reduce((a, b) => a + b, 0);
  const pct = (100 * changedHa) / totalHa;
  const list = (arr) => arr.join(t('、', ', '));
  const uncompared = Math.round(100 * (1 - change.comparedFrac));
  $('summary').textContent = t(
    `範圍 ${fmtHa(totalHa)} 中，約 ${fmtHa(changedHa)}（${pct.toFixed(1)}%）有明顯變化。`,
    `Of the ${fmtHa(totalHa)} area, about ${fmtHa(changedHa)} (${pct.toFixed(1)}%) shows clear change.`)
    + (change.comparedFrac < 0.95 ? t(
      `有 ${uncompared}% 的面積因雲或陰影無法比較。`,
      ` ${uncompared}% of the area could not be compared because of cloud or shadow.`) : '')
    + t('1 公頃 ＝ 100 × 100 公尺。', ' 1 hectare = 100 × 100 m.');
  const mix = (arr) => {
    const s2 = arr.filter((d) => / S2/.test(d)).length, ls = arr.filter((d) => / L\d/.test(d)).length;
    return ls ? t(`（Sentinel-2 ${s2} 張、Landsat ${ls} 張）`, ` (Sentinel-2: ${s2}, Landsat: ${ls})`) : '';
  };
  $('datesUsed').textContent = t(
    `之前${mix(datesA)}：${list(datesA)}。之後${mix(datesB)}：${list(datesB)}。S2 是 Sentinel-2（10 公尺），L8／L9 是 Landsat 8／9（30 公尺）。${state.last.paired ? '前後影像依日期逐張配對（相差 16 天內），避免把季節差異當成變化。' : ''}`,
    `Before${mix(datesA)}: ${list(datesA)}. After${mix(datesB)}: ${list(datesB)}. S2 is Sentinel-2 (10 m); L8/L9 is Landsat 8/9 (30 m).${state.last.paired ? ' Before and after images are matched by calendar date (within 16 days), so seasonal differences are not read as change.' : ''}`);
  updateSaveBtn();
  renderTownInfo();
}

function repaintChange() {
  const { grid } = state.last;
  const rgba = changeRgba();
  paint($('cC'), rgba, grid);
  $('cC').hidden = !$('showChg').checked;
  clearOverlay();
  if ($('showChg').checked) {
    overlay = L.imageOverlay($('cC').toDataURL(), [[grid.south, grid.west], [grid.north, grid.east]], { opacity: wayback.on ? 0.3 : 0.85 }).addTo(map);
  }
}
$('sharpen').addEventListener('change', () => {
  if (!state.last) return;
  const { rgbaA, rgbaB, grid } = state.last;
  paint($('cA'), sharpened(rgbaA, grid.w, grid.h), grid);
  paint($('cB'), sharpened(rgbaB, grid.w, grid.h), grid);
  if (!$('lapse').hidden && lapse.frames[lapse.idx]) showFrame(lapse.idx);
});
$('hiresBtn').addEventListener('click', () => {
  if (!state.last) return;
  map.setView(box.getBounds().getCenter(), 16);
  if (!wayback.on) wayback.enable();
  $('map').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('showChg').addEventListener('change', () => state.last && repaintChange());

const fmtHa = (ha) => {
  const unit = t('公頃', ' ha');
  return ha >= 100 ? `${Math.round(ha).toLocaleString()}${unit}` : `${ha.toFixed(1)}${unit}`;
};

// ---------- swipe, zoom and pan of the before/after view ----------
const view = { s: 1, x: 0, y: 0, pct: 50 }; // scale, translate (px), divider (% of the frame)
// In full screen the image is a square that fits the screen and is centred, so the whole
// 5 × 5 km box is visible and can still be panned and zoomed. stage = where the image sits.
let stage = { w: 0, h: 0, ox: 0, oy: 0 };
function applyView() {
  const box = $('compare'), W = box.clientWidth, H = box.clientHeight;
  const fs = document.fullscreenElement === box;
  const SW = fs ? Math.min(W, H) : W, SH = fs ? Math.min(W, H) : H;
  stage = { w: SW, h: SH, ox: (W - SW) / 2, oy: (H - SH) / 2 };
  const el = $('stage');
  el.style.width = fs ? `${SW}px` : ''; el.style.height = fs ? `${SH}px` : '';
  view.s = Math.min(12, Math.max(1, view.s));
  view.x = Math.min(0, Math.max(SW - SW * view.s, view.x));
  view.y = Math.min(0, Math.max(SH - SH * view.s, view.y));
  el.style.transform = `translate(${stage.ox + view.x}px, ${stage.oy + view.y}px) scale(${view.s})`;
  // The divider stays where it is on screen; convert to the zoomed image's coordinates.
  const inner = ((view.pct / 100) * SW - view.x) / (SW * view.s) * 100;
  $('afterWrap').style.clipPath = `inset(0 0 0 ${Math.min(100, Math.max(0, inner))}%)`;
  $('handle').style.left = `${stage.ox + (view.pct / 100) * SW}px`;
  // Past 3× show real 10 m pixels instead of a blur.
  $('compare').classList.toggle('pixels', view.s >= 3);
  $('zFit').hidden = view.s === 1;
}
function setSwipe(pct) { view.pct = pct; applyView(); }
// During a tour stop the divider sweeps slowly across the image, so the before and after
// both show and the change is easy to see without touching anything.
let sweepTok = 0;
function sweepSwipe() {
  if (reducedMotion()) return;
  const tok = ++sweepTok, period = 3200, t0 = performance.now();
  // Keep the divider moving back and forth for the whole stop, so the before and after keep showing the change.
  const base = () => (wayback.on ? 0.3 : 0.85);
  const step = (now) => {
    if (tok !== sweepTok || !tour.on || tour.paused) { if (overlay) overlay.setOpacity(base()); return; }
    const k = ((now - t0) % period) / period, tri = k < 0.5 ? k * 2 : (1 - k) * 2;
    setSwipe(10 + 80 * (0.5 - 0.5 * Math.cos(Math.PI * tri)));
    // The change marks breathe on the map, so the spots that changed stand out during a stop.
    if (overlay) overlay.setOpacity(0.5 + 0.4 * (0.5 - 0.5 * Math.cos(Math.PI * tri)));
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function zoomAt(f, cx, cy) {
  const s0 = view.s, s1 = Math.min(12, Math.max(1, s0 * f));
  cx -= stage.ox; cy -= stage.oy; // from the box to the image's own corner
  view.x = cx - ((cx - view.x) * s1) / s0;
  view.y = cy - ((cy - view.y) * s1) / s0;
  view.s = s1; applyView();
}
function resetView() { view.s = 1; view.x = 0; view.y = 0; applyView(); }
$('swipe').addEventListener('input', (e) => setSwipe(+e.target.value));
{
  const box = $('compare');
  const pts = new Map();
  let mode = null, last = null, pinch0 = null;
  const local = (e) => { const r = box.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width }; };
  box.addEventListener('wheel', (e) => {
    if (!state.last) return;
    e.preventDefault();
    const p = local(e);
    zoomAt(e.deltaY < 0 ? 1.25 : 0.8, p.x, p.y);
  }, { passive: false });
  box.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.zoom-btns')) return;
    box.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, local(e));
    const p = local(e);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), s: view.s, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      mode = 'pinch'; return;
    }
    const nearLine = Math.abs(p.x - (stage.ox + (view.pct / 100) * stage.w)) < 28;
    mode = nearLine || view.s === 1 ? 'swipe' : 'pan';
    if (mode === 'swipe') setSwipe(Math.min(100, Math.max(0, (100 * (p.x - stage.ox)) / stage.w)));
    last = p;
  });
  // Hover (mouse): what is at this spot?
  box.addEventListener('pointermove', (e) => {
    const tip = $('pxTip');
    if (pts.size || e.pointerType !== 'mouse' || !state.last || e.target.closest('.zoom-btns')) { tip.hidden = true; return; }
    const p = local(e), { grid, change } = state.last;
    const gx = Math.floor(((p.x - stage.ox - view.x) / (stage.w * view.s)) * grid.w);
    const gy = Math.floor(((p.y - stage.oy - view.y) / (stage.h * view.s)) * grid.h);
    if (gx < 0 || gy < 0 || gx >= grid.w || gy >= grid.h) { tip.hidden = true; return; }
    const k = change.cls[gy * grid.w + gx], c = core.CLASSES[k];
    const lat = grid.north - (gy + 0.5) * (grid.north - grid.south) / grid.h;
    const lon = grid.west + (gx + 0.5) * (grid.east - grid.west) / grid.w;
    tip.innerHTML = (c ? `<i style="background:rgb(${c.color.join(',')})"></i>${esc(t(c.label, c.en))}` : t('沒有明顯變化', 'No clear change'))
      + `<small>${lat.toFixed(5)}, ${lon.toFixed(5)}</small>`;
    tip.style.left = `${Math.min(p.x + 14, box.clientWidth - 190)}px`;
    tip.style.top = `${Math.min(p.y + 14, box.clientHeight - 54)}px`;
    tip.hidden = false;
  });
  box.addEventListener('pointerleave', () => { $('pxTip').hidden = true; });
  box.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const p = local(e);
    pts.set(e.pointerId, p);
    if (mode === 'pinch' && pts.size === 2) {
      const [a, b] = [...pts.values()];
      const f = (pinch0.s * Math.hypot(a.x - b.x, a.y - b.y)) / pinch0.d / view.s;
      zoomAt(f, pinch0.cx, pinch0.cy);
    } else if (mode === 'swipe') {
      setSwipe(Math.min(100, Math.max(0, (100 * (p.x - stage.ox)) / stage.w)));
    } else if (mode === 'pan') {
      view.x += p.x - last.x; view.y += p.y - last.y; applyView();
    }
    last = p;
  });
  const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2 && mode === 'pinch') mode = null; if (!pts.size) mode = null; };
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  box.addEventListener('dblclick', (e) => { const p = local(e); view.s > 1 ? resetView() : zoomAt(3, p.x, p.y); });
  const mid = () => [box.clientWidth / 2, box.clientHeight / 2];
  $('zIn').addEventListener('click', () => zoomAt(1.6, ...mid()));
  $('zOut').addEventListener('click', () => zoomAt(1 / 1.6, ...mid()));
  $('zFit').addEventListener('click', resetView);
  $('zFull').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else (box.requestFullscreen || box.webkitRequestFullscreen)?.call(box);
  });
  document.addEventListener('fullscreenchange', () => setTimeout(applyView, 50));
  window.addEventListener('resize', () => { map.invalidateSize({ pan: false }); applyView(); });
  // Once the page has settled, re-measure the map so the first view is not based on a stale size.
  window.addEventListener('load', () => map.invalidateSize({ pan: false }));
  // Returning with the back button can restore a stale map; reload for a clean view.
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  // iPhone Safari can still pan the page sideways by a few pixels, which shifts the header and cuts off the edges.
  // The page has no sideways scroll, so pull any sideways offset back to zero.
  window.addEventListener('scroll', () => { if (window.scrollX) window.scrollTo(0, window.scrollY); }, { passive: true });
}

// ---------- share / download ----------
function writeHash(P) {
  const parts = [state.lat.toFixed(4), state.lon.toFixed(4), state.size, state.mode];
  if (state.mode === 'year') parts.push($('yA').value, $('yB').value); else parts.push(...P.A, ...P.B);
  history.replaceState(history.state, '', `#${parts.join(',')}`);
}
function readHash() {
  const p = location.hash.slice(1).split(',');
  if (p.length < 6) return false;
  const [lat, lon, size, mode, ...rest] = p;
  if (!(+lat) || !(+lon) || Math.abs(+lat) > 84 || Math.abs(+lon) > 180 || !['year', 'range'].includes(mode)) return false;
  if (mode === 'year' ? !rest.slice(0, 2).every((y) => [...$('yA').options, ...$('yB').options].some((o) => +o.value === Math.min(+y, LAST_YEAR))) : rest.length < 4 || !rest.slice(0, 4).every((d) => /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(new Date(d)))) return false; // a broken link opens the normal map
  state.lat = +lat; state.lon = +lon;
  setSize([2, 3, 5].includes(+size) ? +size : 3); setMode(mode);
  if (mode === 'year') { $('yA').value = Math.min(+rest[0], LAST_YEAR); $('yB').value = Math.min(+rest[1], LAST_YEAR); }
  else [$('aS').value, $('aE').value, $('bS').value, $('bE').value] = rest;
  return true;
}
$('share').addEventListener('click', async () => {
  // The address only carries a place when someone asks to share it, so a normal visit always opens the default view.
  if (state.last?.P) writeHash(state.last.P);
  try { await navigator.clipboard.writeText(location.href); status(t('已複製分享連結。', 'Share link copied.')); }
  catch { status(t(`複製失敗，請手動複製網址：${location.href}`, `Copy failed. Please copy the address manually: ${location.href}`), true); }
});
$('dl').addEventListener('click', () => {
  const { grid, P } = state.last;
  const pad = 16, head = 34, foot = 26, W = grid.w * 2 + pad * 3, H = grid.h + head + pad + foot;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#fbfcfa'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#18282c'; x.font = '600 15px "Noto Sans TC", sans-serif';
  x.fillText(`${t('之前', 'Before')} ${P.labA}`, pad, 24);
  x.fillText(t(`之後 ${P.labB}（標出變化）`, `After ${P.labB} (changes marked)`), grid.w + pad * 2, 24);
  x.drawImage($('cA'), pad, head);
  x.drawImage($('cB'), grid.w + pad * 2, head);
  if ($('showChg').checked) x.drawImage($('cC'), grid.w + pad * 2, head);
  // Source notices travel with the image (Copernicus requires it for modified data).
  x.fillStyle = '#4f6266'; x.font = '12px "Noto Sans TC", sans-serif';
  x.fillText(`Contains modified Copernicus Sentinel data 2017–${new Date().getFullYear()} · Landsat: USGS · Earth Diff (black-tea666888.github.io/earth-diff)`, pad, H - 12);
  const a = document.createElement('a');
  a.download = `earth-diff_${state.lat.toFixed(3)}_${state.lon.toFixed(3)}_${P.labA}_${P.labB}.png`.replace(/\s/g, '');
  a.href = c.toDataURL('image/png');
  a.click();
});

// ---------- year-by-year time-lapse ----------
const lapse = { ctrl: null, frames: [], idx: 0, timer: null, grid: null };

function lapseTitle(years) {
  return t(`逐年變化 ${years[0]}–${years[years.length - 1]}`, `Year by year, ${years[0]}–${years[years.length - 1]}`);
}

function lapseYears() {
  const P = state.last.P;
  let a, b;
  if (state.mode === 'year') { a = +$('yA').value; b = +$('yB').value; }
  else { a = +P.A[0].slice(0, 4); b = +P.B[0].slice(0, 4); }
  if (b > LAST_YEAR) { b = LAST_YEAR; a = Math.min(a, b - 1); } // same rule as the year menus
  return lapseYearsFor(a, b);
}

async function startLapse() {
  stopLapse();
  lapse.ctrl?.abort();
  const ctrl = new AbortController();
  lapse.ctrl = ctrl;
  const grid = state.last.grid;
  lapse.grid = grid; lapse.frames = []; lapse.idx = 0;
  const years = lapseYears();
  $('lapse').hidden = false;
  $('lapseTitle').textContent = lapseTitle(years);
  $('play').disabled = true; $('yr').disabled = true; $('gifBtn').disabled = true;
  $('cL').getContext('2d').clearRect(0, 0, $('cL').width, $('cL').height);
  $('labL').textContent = '';
  renderChart();
  $('lapse').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  const cached = state.last.cache?.frames;
  if (cached?.length >= 2) {
    try {
      for (const f of cached) {
        const rgba = await loadRgba(`${state.last.cache.base}lapse/${f.year}.png`, grid);
        if (ctrl.signal.aborted) return;
        lapse.frames.push({ ...f, rgba });
        onFramesChanged();
      }
      $('lapseStatus').textContent = t(`完成，共 ${lapse.frames.length} 年（預先算好的結果）。`, `Done: ${lapse.frames.length} years (precomputed).`);
      $('lapseStatus').classList.remove('err');
      return;
    } catch (e) { console.warn('lapse cache miss', e); lapse.frames = []; }
  }
  const today = new Date().toISOString().slice(0, 10);
  let done = 0;
  const say = () => { $('lapseStatus').textContent = t(`下載中：${done} ／ ${years.length} 年完成`, `Downloading: ${done} of ${years.length} years done`); $('lapseStatus').classList.remove('err'); };
  say();
  const queue = [...years];
  const worker = async () => {
    while (queue.length && !ctrl.signal.aborted) {
      const y = queue.shift();
      try {
        const items = await core.searchScenes(grid, `${y}-01-01`, y === THIS_YEAR ? today : `${y}-12-31`, { signal: ctrl.signal });
        const comp = items.length && await core.buildComposite(items, grid, { tries: 10, want: 4, perQuarter: 1, signal: ctrl.signal });
        if (comp) {
          lapse.frames.push({ year: y, rgba: core.rgbaTrueColor(comp, grid), green: core.greenCover(comp), n: comp.dates.length });
          lapse.frames.sort((p, q) => p.year - q.year);
        }
      } catch (e) { if (ctrl.signal.aborted) return; console.warn(y, e); }
      done++;
      if (ctrl.signal.aborted) return;
      say();
      onFramesChanged();
    }
  };
  await Promise.all([worker(), worker()]);
  if (ctrl.signal.aborted) return;
  const missing = years.length - lapse.frames.length;
  $('lapseStatus').textContent = lapse.frames.length < 2
    ? t('可用的年份不到兩年，換個地點或拉長年份範圍。', 'Fewer than two usable years. Try another place or a wider year range.')
    : t(`完成，共 ${lapse.frames.length} 年。${missing ? `有 ${missing} 年雲太多，已略過。` : ''}`,
        `Done: ${lapse.frames.length} years.${missing ? ` ${missing} skipped because of cloud.` : ''}`);
  $('lapseStatus').classList.toggle('err', lapse.frames.length < 2);
}

function onFramesChanged() {
  const n = lapse.frames.length;
  $('yr').max = String(Math.max(0, n - 1));
  $('yr').disabled = n < 2; $('play').disabled = n < 2; $('gifBtn').disabled = n < 2;
  if (!lapse.timer) showFrame(Math.min(lapse.idx, n - 1));
  renderChart();
  renderTable();
}

function showFrame(i) {
  const f = lapse.frames[i];
  if (!f) return;
  lapse.idx = i;
  paint($('cL'), sharpened(f.rgba, lapse.grid.w, lapse.grid.h), lapse.grid);
  $('labL').textContent = f.year;
  $('yr').value = String(i);
  $('yr').setAttribute('aria-valuetext', t(`${f.year} 年`, `${f.year}`));
  document.querySelectorAll('.chart .pt').forEach((p) => p.classList.toggle('cur', +p.dataset.i === i));
}

function stopLapse() {
  clearInterval(lapse.timer); lapse.timer = null;
  $('play').textContent = t('播放', 'Play');
}
$('play').addEventListener('click', () => {
  if (lapse.timer) { stopLapse(); return; }
  if (lapse.idx >= lapse.frames.length - 1) showFrame(0);
  $('play').textContent = t('暫停', 'Pause');
  lapse.timer = setInterval(() => {
    if (lapse.idx >= lapse.frames.length - 1) { stopLapse(); return; }
    showFrame(lapse.idx + 1);
  }, 900);
});
$('yr').addEventListener('input', (e) => { stopLapse(); showFrame(+e.target.value); });
$('lapseBtn').addEventListener('click', startLapse);

// ---------- district statistics ----------
function renderDistricts() {
  const el = $('distTable'), rows = state.distRows;
  $('distNote').textContent = t(
    '面積只計算框內的部分。未比較的像素（雲、陰影）算作未變化，所以變化比例可能偏低。',
    'Only the part of each district inside the box is counted. Pixels that could not be compared (cloud, shadow) count as unchanged, so percentages may be low.');
  if (!rows) { el.innerHTML = ''; return; }
  if (!rows.length) {
    el.innerHTML = `<p class="note">${t('這個範圍不在行政區資料內。', 'This area is outside the district data.')}</p>`;
    return;
  }
  const f = (ha) => (ha < 0.05 ? '–' : ha.toFixed(1));
  el.innerHTML = `<table class="tbl"><thead><tr>
      <th>${t('行政區', 'District')}</th><th>${t('框內面積', 'Area in box')}</th>
      <th>${t('新開發', 'New build')}</th><th>${t('植被減少', 'Veg. loss')}</th>
      <th>${t('植被增加', 'Veg. gain')}</th><th>${t('水體變化', 'Water')}</th><th>${t('變化率', 'Chg. %')}</th>
    </tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(((tw) => (tw ? townName(tw) : r.name))(TOWNS.find((x) => x.k + x.n === r.name)))}</td><td>${f(r.areaHa)}</td><td>${f(r.builtHa)}</td><td>${f(r.lossVegHa)}</td>
      <td>${f(r.gainVegHa)}</td><td>${f(r.waterHa)}</td><td>${r.changedPct.toFixed(1)}%</td></tr>`).join('')}
    </tbody></table>
    <p class="note">${t('單位：公頃', 'Units: hectares')}</p>`;
}

$('distBtn').addEventListener('click', async () => {
  if (!state.last) return;
  const box = $('districts');
  box.hidden = false;
  $('distNote').textContent = '';
  $('distTable').innerHTML = `<p class="note">${t('載入行政區界線…', 'Loading district boundaries…')}</p>`;
  try {
    const towns = await loadTowns();
    const { grid, change } = state.last;
    const labels = labelPixels(towns, grid);
    state.distRows = districtStats(towns, labels, change, grid).filter((d) => d.areaHa >= 1);
    renderDistricts();
  } catch (e) {
    console.warn('district stats failed', e);
    $('distNote').textContent = '';
    $('distTable').innerHTML = `<p class="note err">${t('行政區資料載入失敗，請再試一次。', 'Could not load district data. Please try again.')}</p>`;
  }
});

// ---------- GIF export of the time-lapse ----------
function creditOn(ctx, w, h) {
  const fs = Math.max(9, Math.round(w * 0.022));
  ctx.font = `${fs}px sans-serif`;
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
  const text = 'Contains modified Copernicus Sentinel data, Landsat: USGS';
  ctx.fillRect(0, h - fs - 6, ctx.measureText(text).width + 12, fs + 6);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, 6, h - 3);
}
function yearLabelOn(ctx, text, w, h) {
  const fs = Math.max(12, Math.round(w * 0.07));
  ctx.font = `700 ${fs}px "Archivo", sans-serif`;
  const pad = Math.round(fs * 0.4), tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(24, 40, 44, 0.85)';
  ctx.fillRect(pad, pad, tw + pad * 2, fs + pad);
  ctx.fillStyle = '#f1f5f2';
  ctx.textBaseline = 'top';
  ctx.fillText(text, pad * 2, pad + pad * 0.5);
}

$('gifBtn').addEventListener('click', async () => {
  if (lapse.frames.length < 2 || !lapse.grid) return;
  stopLapse();
  const btn = $('gifBtn'), st = $('lapseStatus');
  btn.disabled = true;
  st.classList.remove('err');
  st.textContent = t('正在編碼 GIF…', 'Encoding GIF…');
  try {
    await new Promise((r) => setTimeout(r, 30));          // let the status paint first
    const { w, h } = lapse.grid;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const rgbas = lapse.frames.map((f) => {
      ctx.clearRect(0, 0, w, h);
      ctx.putImageData(new ImageData(f.rgba, w, h), 0, 0);
      yearLabelOn(ctx, String(f.year), w, h);
      creditOn(ctx, w, h);
      return ctx.getImageData(0, 0, w, h).data;
    });
    const pal = buildPalette(rgbas);
    const frames = rgbas.map((r) => indexFrame(r, pal));
    const blob = encodeGif(frames, w, h, pal, 700);
    const years = lapse.frames.map((f) => f.year);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `earth-diff-${years[0]}-${years[years.length - 1]}.gif`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    st.textContent = t(`已下載 GIF：${years.length} 年（${years[0]}–${years[years.length - 1]}）。`,
      `Downloaded GIF: ${years.length} years (${years[0]}–${years[years.length - 1]}).`);
  } catch (e) {
    console.warn('gif export failed', e);
    st.textContent = t('編碼失敗，請再試一次。', 'GIF encoding failed. Please try again.');
    st.classList.add('err');
  } finally {
    btn.disabled = lapse.frames.length < 2;
  }
});


// Single-series line chart of green cover by year (SVG, hover tooltip).
function renderChart() {
  const el = $('chart');
  const F = lapse.frames.filter((f) => f.green === f.green);
  if (!F.length) { el.innerHTML = `<p class="note">${t('資料下載後會顯示在這裡。', 'The chart appears here once data has loaded.')}</p>`; return; }
  const W = 356, H = 150, L = 34, R = 10, T = 12, B = 22;
  const years = lapseYears();
  const vals = F.map((f) => f.green * 100);
  let lo = Math.floor((Math.min(...vals) - 5) / 10) * 10, hi = Math.ceil((Math.max(...vals) + 5) / 10) * 10;
  lo = Math.max(0, lo); hi = Math.min(100, Math.max(hi, lo + 20));
  const x = (y) => L + (years.length === 1 ? (W - L - R) / 2 : ((y - years[0]) / (years.length - 1)) * (W - L - R));
  const yv = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const ticks = [lo, (lo + hi) / 2, hi];
  const path = F.map((f, i) => `${i ? 'L' : 'M'}${x(f.year).toFixed(1)},${yv(f.green * 100).toFixed(1)}`).join('');
  const step = years.length > 6 ? 2 : 1;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('綠覆率逐年折線圖', 'Green cover by year, line chart')}">
    <g class="grid">${ticks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${yv(t)}" y2="${yv(t)}"/>`).join('')}</g>
    <g class="axis">${ticks.map((t) => `<text x="${L - 6}" y="${yv(t) + 4}" text-anchor="end">${Math.round(t)}%</text>`).join('')}
      ${years.filter((_, i) => i % step === 0 || i === years.length - 1).map((y) => `<text x="${x(y)}" y="${H - 6}" text-anchor="middle">${y}</text>`).join('')}</g>
    <path class="line" d="${path}"/>
    ${F.map((f) => { const i = lapse.frames.indexOf(f); return `<circle class="pt${i === lapse.idx ? ' cur' : ''}" data-i="${i}" cx="${x(f.year)}" cy="${yv(f.green * 100)}" r="4.5"/>`; }).join('')}
    ${F.map((f) => { const i = lapse.frames.indexOf(f); return `<circle class="hit" data-i="${i}" data-tip="${t(`${f.year} 年：`, `${f.year}: `)}${(f.green * 100).toFixed(1)}%" cx="${x(f.year)}" cy="${yv(f.green * 100)}" r="14"/>`; }).join('')}
  </svg><div class="tip" hidden></div>`;
  const tip = el.querySelector('.tip');
  el.querySelectorAll('.hit').forEach((h) => {
    h.addEventListener('pointerenter', () => {
      const svg = el.querySelector('svg'), k = svg.clientWidth / W;
      tip.textContent = h.dataset.tip; tip.hidden = false;
      tip.style.left = `${h.cx.baseVal.value * k}px`; tip.style.top = `${h.cy.baseVal.value * k}px`;
    });
    h.addEventListener('pointerleave', () => { tip.hidden = true; });
    h.addEventListener('click', () => { stopLapse(); showFrame(+h.dataset.i); });
  });
}

function renderTable() {
  $('lapseTable').tBodies[0].innerHTML = lapse.frames
    .map((f) => `<tr><td>${f.year}</td><td>${(f.green * 100).toFixed(1)}%</td><td>${f.n}</td></tr>`).join('');
}

// ---------- language ----------
function refreshLabels() {
  syncRegionPick();
  core.coreLang.lang = lang;
  fillYearOptions();
  refreshPresets();
  setMode(state.mode);
  drawBox(false);
  if (state.last) render();
  renderAccount();
  wayback.labels();
  labelMosaic(); labelDebris(); renderHere();
  if (!$('splash').hidden) { if (!$('splash').classList.contains('has-globe')) splashShow(splashIdx); window.splashFact?.(); }
  window.splashWeek?.();
  if (job) { $('job').replaceChildren(); drawJob(); }
  fillCounties();
  restyle();
  updateTourBar();
  if (state.statusRedo) { const m = state.statusRedo(); $('status').textContent = m; $('formStatus').textContent = m; }
  if (!$('districts').hidden) renderDistricts();
  if (!$('lapse').hidden && state.last) {
    $('lapseTitle').textContent = lapseTitle(lapseYears());
    renderChart();
    renderTable();
    if (lapse.idx != null && lapse.frames[lapse.idx]) $('labL').textContent = lapse.frames[lapse.idx].year;
  }
}
$('langBtn').addEventListener('click', () => {
  setLang(lang === 'en' ? 'zh' : 'en');
  dispatchEvent(new Event('ed-lang')); // the shared menu (nav.js)
  refreshLabels();
});

// ---------- saved places & account ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const curHash = () => location.hash.slice(1);

function currentEntry() {
  const P = state.last?.P || periods();
  return {
    hash: curHash(),
    title: state.place || `${state.lat.toFixed(3)}°N, ${state.lon.toFixed(3)}°E`,
    sub: `${P.labA} → ${P.labB} · ${state.size} km`,
  };
}

function updateSaveBtn() {
  const on = !!state.last && account.isSaved(curHash());
  $('saveBtn').textContent = on ? t('★ 已收藏', '★ Saved') : t('☆ 收藏這個地點', '☆ Save this place');
  $('saveBtn').setAttribute('aria-pressed', String(on));
}
$('saveBtn').addEventListener('click', () => {
  if (!state.last) return;
  const h = curHash();
  if (account.isSaved(h)) { account.unsave(h); status(t('已取消收藏。', 'Removed from saved places.')); }
  else {
    account.save(currentEntry());
    status(account.user
      ? t('已收藏，所有登入的裝置都看得到。', 'Saved. It syncs to every device you sign in on.')
      : t('已收藏在這台裝置。登入 Google 就能在手機和電腦同步。', 'Saved on this device. Sign in with Google to sync across devices.'));
  }
});

// Open a saved or recent comparison: presets load their precomputed result.
function route() {
  const i = PRESETS.findIndex((p) => `#${presetHash(p)}` === location.hash);
  if (i >= 0) { applyPreset(i, true); return true; }
  const tw = TOWNS.find((x) => `#${townHash(x)}` === location.hash);
  if (tw) { openTown(tw); return true; }
  if (readHash()) { clearPreset(); drawBox(true); start({ reuse: true }); return true; }
  return false;
}
function openEntry(e) {
  history.replaceState(history.state, '', `#${e.hash}`);
  state.place = e.title;
  $('acct').close();
  route();
}

const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return t('剛剛', 'just now');
  if (m < 60) return t(`${m} 分鐘前`, `${m} min ago`);
  const h = Math.round(m / 60);
  if (h < 24) return t(`${h} 小時前`, `${h} h ago`);
  const d = Math.round(h / 24);
  return d < 30 ? t(`${d} 天前`, `${d} d ago`) : new Date(ms).toLocaleDateString(lang === 'en' ? 'en' : 'zh-TW');
};

function renderPlaces(ul, list, kind) {
  ul.innerHTML = '';
  if (!list.length) {
    ul.innerHTML = `<li class="empty">${kind === 'saved'
      ? t('還沒有收藏。比對完按「☆ 收藏這個地點」。', 'Nothing saved yet. After a comparison, tap “☆ Save this place”.')
      : t('還沒有紀錄。', 'No comparisons yet.')}</li>`;
    return;
  }
  for (const e of list) {
    const li = document.createElement('li');
    li.innerHTML = `<button type="button" class="place-open"><b>${esc(e.title)}</b><small>${esc(e.sub || '')} · ${ago(e.t)}</small></button>`
      + (kind === 'saved'
        ? `<button type="button" class="place-x" aria-label="${t('改名', 'Rename')}" title="${t('改名', 'Rename')}">✎</button>
           <button type="button" class="place-x" aria-label="${t('刪除', 'Delete')}" title="${t('刪除', 'Delete')}">×</button>`
        : `<button type="button" class="place-x" aria-label="${t('收藏', 'Save')}" title="${t('收藏', 'Save')}">${account.isSaved(e.hash) ? '★' : '☆'}</button>`);
    const [open, b1, b2] = li.querySelectorAll('button');
    open.addEventListener('click', () => openEntry(e));
    if (kind === 'saved') {
      b1.addEventListener('click', () => {
        const name = prompt(t('新名稱', 'New name'), e.title);
        if (name && name.trim()) account.rename(e.hash, name.trim());
      });
      b2.addEventListener('click', () => account.unsave(e.hash));
    } else {
      b1.addEventListener('click', () => (account.isSaved(e.hash) ? account.unsave(e.hash) : account.save(e)));
    }
    ul.append(li);
  }
}

function renderAccount() {
  const u = account.user;
  $('acctLabel').textContent = u ? t('我的地點', 'My places') : t('登入', 'Sign in');
  const av = $('acctAvatar');
  av.hidden = !u;
  if (u) {
    av.textContent = u.photo ? '' : (u.name[0] || '?').toUpperCase();
    av.style.backgroundImage = u.photo ? `url("${u.photo}")` : '';
  }
  const box = $('acctUser');
  if (u) {
    box.innerHTML = `<p><b>${esc(u.name)}</b>${u.email ? `<br><small>${esc(u.email)}</small>` : ''}</p>
      <p class="note">${account.syncing ? t('同步中…', 'Syncing…') : t('收藏和紀錄會同步到你登入的每台裝置。', 'Saved places and history sync to every device you sign in on.')}</p>
      <div class="acct-btns"><button type="button" class="btn ghost" id="signOut">${t('登出', 'Sign out')}</button>
      <button type="button" class="link danger" id="delCloud">${t('刪除雲端資料', 'Delete my cloud data')}</button></div>
      <p class="note"><a href="legal.html#privacy" target="_blank" rel="noopener">${t('隱私說明', 'Privacy')}</a></p>`;
    $('signOut').addEventListener('click', async () => { await account.signOut(); status(t('已登出。', 'Signed out.')); });
    $('delCloud').addEventListener('click', async () => {
      if (!confirm(t('要刪除雲端上的收藏和最近比對嗎？這台裝置的也會一起清除，無法復原。', 'Delete your saved places and history from the cloud and this device? This cannot be undone.'))) return;
      try { await account.deleteCloud(); status(t('雲端資料已刪除。', 'Your cloud data was deleted.')); }
      catch (e) { console.warn(e); status(t('刪除失敗，請稍後再試。', 'Could not delete. Please try again later.'), true); }
    });
  } else {
    box.innerHTML = `<p class="note">${t('沒登入也能收藏，但只存在這台裝置。登入 Google 後，手機和電腦會同步同一份清單。',
      'You can save places without signing in, but they stay on this device. Sign in with Google to sync one list across your phone and computer.')}</p>
      <div id="gBtn"><button type="button" class="btn primary" id="signIn">${t('用 Google 登入', 'Sign in with Google')}</button></div>
      <p class="note err" id="acctErr" hidden></p>`;
    const err = (e) => {
      console.warn(e);
      const code = e?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
      $('acctErr').hidden = false;
      $('acctErr').textContent = code === 'auth/popup-blocked'
        ? t('瀏覽器擋住了登入視窗，請再按一次。', 'The browser blocked the sign-in window. Please tap again.')
        : t(`登入失敗（${code || e?.message || '未知錯誤'}），請稍後再試。`, `Sign-in failed (${code || e?.message || 'unknown error'}). Please try again later.`);
    };
    if (standalone()) account.googleButton($('gBtn'), err);
    else $('signIn').addEventListener('click', () => account.signIn().catch(err));
  }
  renderPlaces($('savedList'), account.saved, 'saved');
  renderPlaces($('histList'), account.history, 'history');
  $('histClear').hidden = !account.history.length;
  updateSaveBtn();
}
account.onChange(renderAccount);
$('acctBtn').addEventListener('click', () => { renderAccount(); $('acct').showModal(); });
$('acctClose').addEventListener('click', () => $('acct').close());
$('acct').addEventListener('click', (e) => { if (e.target === $('acct')) $('acct').close(); });
$('histClear').addEventListener('click', () => account.clearHistory());

// ---------- opening: one real before/after the visitor can drag ----------
const SPLASH = [
  { id: 'taoyuan', zh: '桃園機場第三跑道', en: 'Taoyuan Airport third runway', capZh: '桃園機場第三跑道工地，2018 年和 2025 年。紅色是新開發。', capEn: 'Taoyuan Airport third runway site, 2018 and 2025. Red marks new construction.' },
  { id: 'tsmc-bs', zh: '台積電寶山', en: 'TSMC Baoshan', capZh: '新竹寶山的山坡整地蓋晶圓廠，2020 年和 2025 年。', capEn: 'Hillside cleared for a chip fab in Baoshan, Hsinchu, 2020 and 2025.' },
  { id: 'sunmoon', zh: '日月潭大旱', en: 'Sun Moon Lake drought', capZh: '日月潭 2020 年秋天和 2021 年春天大旱時，紫色是露出的湖底。', capEn: 'Sun Moon Lake in autumn 2020 and during the spring 2021 drought; violet is exposed lakebed.' },
];
let splashIdx = 0;
function splashShow(i) {
  splashIdx = i;
  const s = SPLASH[i], p = PRESETS.find((x) => x.id === s.id);
  $('spA').src = `cache/${s.id}/a.png`;
  // The "after" image carries the change colours, drawn from the stored classes.
  $('spB').src = `cache/${s.id}/b.png`;
  (async () => {
    try {
      const grid = core.makeGrid(p.lat, p.lon, p.size);
      const [b, cls] = await Promise.all([loadRgba(`cache/${s.id}/b.png`, grid),
        fetch(`cache/${s.id}/cls.bin`).then((r) => r.arrayBuffer()).then((x) => new Uint8Array(x))]);
      if (splashIdx !== i) return;
      const ov = core.rgbaChange({ cls }, grid, 255), out = new Uint8ClampedArray(b);
      for (let k = 0; k < out.length; k += 4) if (ov[k + 3]) out.set(ov.subarray(k, k + 4), k);
      const c = document.createElement('canvas'); c.width = grid.w; c.height = grid.h;
      c.getContext('2d').putImageData(new ImageData(out, grid.w, grid.h), 0, 0);
      $('spB').src = c.toDataURL();
    } catch { /* plain after image is fine */ }
  })();
  const yrs = p.mode === 'year' ? [p.a, p.b] : [p.a[0].slice(0, 4), p.b[0].slice(0, 4)];
  document.querySelector('.sp-tag.l').textContent = yrs[0];
  document.querySelector('.sp-tag.r').textContent = yrs[1];
  $('spCap').textContent = t(s.capZh, s.capEn);
  $('spPick').innerHTML = '';
  SPLASH.forEach((x, j) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = t(x.zh, x.en); b.setAttribute('aria-pressed', String(j === i));
    b.addEventListener('click', () => splashShow(j));
    $('spPick').append(b);
  });
}
function splashSplit(pct) {
  $('spB').style.clipPath = `inset(0 0 0 ${pct}%)`;
  $('spLine').style.left = `${pct}%`;
}
let globe = null;
// A ticking clock in Taipei time. It shows the current time, not when new imagery arrives
// (that depends on each satellite's revisit cycle and on processing delay).
// Updates the clock in the header and under the globe, once a second, for the whole visit.
function startClock() {
  const tick = () => {
    const fmt = new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'zh-TW', {
      timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    const text = t(`台北時間 ${fmt.format(new Date())}`, `Taipei time ${fmt.format(new Date())}`);
    for (const id of ['barClock', 'globeClock']) { const el = $(id); if (el) el.innerHTML = `<i class="live-dot" aria-hidden="true"></i>${text}`; }
  };
  tick();
  setInterval(tick, 1000);
}
async function startGlobe() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (!gl) { splashShow(splashIdx); return; } // no WebGL: a before/after picture instead
    // Take the globe layout before it downloads, so the text does not jump when it arrives.
    $('globeWrap').hidden = false;
    $('splash').classList.add('has-globe');
    const [{ createGlobe }, outline] = await Promise.all([
      import('./globe.js'), fetch('data/towns-lite.geojson').then((r) => r.json()).catch(() => null)]);
    globe = await createGlobe($('globe'), {
      outline, reduced: reducedMotion(), hiRes: matchMedia('(min-width: 1100px)').matches,
      // Tapping Taiwan or Hong Kong on the globe opens that region, same as the Explore button.
      regionAt: ({ lat, lon }) => (lat > 21.8 && lat < 25.4 && lon > 119.9 && lon < 122.1 ? 'tw'
        : lat > 22.1 && lat < 22.6 && lon > 113.8 && lon < 114.5 ? 'hk' : null),
      onPick: (r) => { $('enterBtn').dataset.region = r; closeSplash(() => switchRegion(r), r); },
      onStatus: ({ lat, lon, over }) => {
        if ($('splash').hidden) return;
        const el = $('globeStatus');
        el.classList.toggle('over', over);
        const ns = lat >= 0 ? t('北緯', 'N') : t('南緯', 'S'), ew = lon >= 0 ? t('東經', 'E') : t('西經', 'W');
        const pos = lang === 'en' ? `${Math.abs(lat).toFixed(1)}°${ns} ${Math.abs(lon).toFixed(1)}°${ew}` : `${ns} ${Math.abs(lat).toFixed(1)}°、${ew} ${Math.abs(lon).toFixed(1)}°`;
        el.textContent = over ? t(`Sentinel-2 正在拍攝台灣（${pos}）`, `Sentinel-2 is imaging Taiwan (${pos})`)
          : t(`Sentinel-2 目前在 ${pos} 上空`, `Sentinel-2 is now over ${pos}`);
      },
    });
    // Closed before it finished loading: stop it so it doesn't keep drawing unseen.
    if ($('splash').hidden) { globe.dispose(); globe = null; }
  } catch (e) {
    console.warn('globe', e);
    $('globeWrap').hidden = true;
    $('splash').classList.remove('has-globe');
    splashShow(splashIdx);
  }
}
// Clicking the title brings back the intro with the globe.
function openSplash() {
  const sp = $('splash');
  if (!sp.hidden) return;
  sp.classList.remove('leaving');
  sp.hidden = false;
  startGlobe();
}
{
  const brand = document.querySelector('.brand');
  brand.classList.add('is-link');
  // The button is inside the heading, so screen readers still find the page title as a heading.
  const brandBtn = brand.querySelector('.brand-en');
  brandBtn.tabIndex = 0;
  brandBtn.setAttribute('role', 'button');
  brand.addEventListener('click', openSplash);
  brand.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSplash(); } });
}
// The region strip on the intro: which slide is in view sets the region the button opens.
const REGION_ORDER = ['tw', 'hk'];
function syncRegionPick() {
  const strip = $('regionSlider');
  if (!strip) return;
  const i = Math.min(REGION_ORDER.length - 1, Math.max(0, Math.round(strip.scrollLeft / Math.max(1, strip.clientWidth))));
  const r = REGION_ORDER[i];
  const btn = $('enterBtn');
  btn.dataset.region = r;
  btn.textContent = r === 'hk' ? t('探索香港', 'Explore Hong Kong') : t('探索台灣', 'Explore Taiwan');
  btn.dataset.en = r === 'hk' ? 'Explore Hong Kong' : 'Explore Taiwan';
  [...$('regionDots').children].forEach((d, j) => d.classList.toggle('on', j === i));
}
// Where the opening globe dives to for each region.
const DIVE_TO = { tw: { lat: 23.7, lon: 121.0 }, hk: { lat: 22.32, lon: 114.17 } };
function closeSplash(then, region = 'tw', dive = true) {
  const sp = $('splash');
  if (sp.hidden) { then?.(); return; }
  if (dive && globe && !reducedMotion() && !sp.dataset.diving) {
    // Fly down to Taiwan first, then open the map.
    sp.dataset.diving = '1';
    let landed = false;
    const land = () => { if (landed) return; landed = true; delete sp.dataset.diving; const g = globe; globe = null; closeSplash(then); setTimeout(() => g?.dispose(), 400); };
    globe.dive(land, DIVE_TO[region]);
    setTimeout(land, 3000); // if the 3D view stops drawing (lost WebGL context), still open the map
    return;
  }
  try { sessionStorage.setItem('earth-diff-splash', '1'); } catch { /* ignore */ }
  sp.classList.add('leaving');
  if (globe) { const g = globe; globe = null; setTimeout(() => g.dispose(), 350); } // no dive (reduced motion): still stop it
  setTimeout(() => {
    sp.hidden = true; sp.classList.remove('leaving'); map.invalidateSize();
    // The map fades in from the dive instead of popping up in its blank state.
    const mapEl = $('map'); mapEl.classList.add('map-enter'); setTimeout(() => mapEl.classList.remove('map-enter'), 700);
    // The map was hidden while the intro was open, so its first fit was made at the wrong size.
    if (!location.hash && !state.last && !then) map.fitBounds(regionBounds(), fitPad());
    if (then) then();
    else if (!REGION) {
      let before = null; // closed without choosing: go back to the region used last time, if any
      try { before = localStorage.getItem('earth-diff-region'); } catch { /* storage blocked */ }
      switchRegion(REGIONS[before] ? before : 'tw');
    }
    updateSky();
  }, reducedMotion() ? 0 : 300);
}
{
  const sp = $('splash');
  let seen = false;
  try { seen = !!sessionStorage.getItem('earth-diff-splash'); } catch { /* ignore */ }
  // Coming from another page of this site to a certain place: show that place, not the intro.
  if (location.hash.length > 1 && document.referrer.startsWith(new URL('.', location.href).href)) seen = true;
  if (wantCompare) seen = true;
  // Always open on the globe first, even for shared links: the linked place loads underneath and shows once the intro closes.
  // The before/after picture (1.5 MB) loads only when the globe cannot run.
  if (!seen) { sp.hidden = false; startGlobe(); }
  const cmp = $('splashCmp');
  let drag = false;
  const at = (e) => { const r = cmp.getBoundingClientRect(); splashSplit(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100))); };
  cmp.addEventListener('pointerdown', (e) => { drag = true; cmp.setPointerCapture(e.pointerId); at(e); });
  cmp.addEventListener('pointermove', (e) => { if (drag || e.pointerType === 'mouse') at(e); });
  cmp.addEventListener('pointerup', () => { drag = false; });
  // Swiping the region strip picks the region; the button zooms the globe there and opens the map.
  $('enterBtn').addEventListener('click', () => { const r = $('enterBtn').dataset.region; closeSplash(() => switchRegion(r), r); });
  $('regionSlider').addEventListener('scroll', syncRegionPick, { passive: true });
  window.addEventListener('resize', syncRegionPick);
  // The intro grid leans toward the pointer (CSS variables --mx / --my), so the background responds to touch and mouse.
  $('splash').addEventListener('pointermove', (e) => {
    const el = $('splash');
    el.style.setProperty('--mx', (e.clientX / innerWidth * 2 - 1).toFixed(3));
    el.style.setProperty('--my', (e.clientY / innerHeight * 2 - 1).toFixed(3));
  }, { passive: true });
  // Closing (× or Escape) is immediate; only choosing a place flies down to it.
  $('splashSkip').addEventListener('click', () => closeSplash(undefined, 'tw', false));
  $('enterTour').addEventListener('click', () => closeSplash(() => Promise.resolve(switchRegion('tw')).then(startTour), 'tw'));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sp.hidden) closeSplash(undefined, 'tw', false); });
  window.splashFact = () => {
    if (!TOWNS.length) { $('splashFact').textContent = t('先選台灣或香港，再看各地的變化。', 'Pick Taiwan or Hong Kong to see where the land changed.'); return; }
    const ok = TOWNS.filter(reliable);
    const built = ok.reduce((a, tw) => a + stat(tw).h[0], 0);
    const top = ok.slice().sort((a, b) => stat(b).h[0] - stat(a).h[0])[0];
    $('splashFact').innerHTML = t(`在 ${TOWNS.length} 個鄉鎮市區公所周邊的範圍裡，${TOWN_A} 到 ${TOWN_B} 年間約有 <b>${Math.round(built).toLocaleString()} 公頃</b>從綠地變成建地或裸地，最多的是${esc(townName(top))}。`,
      `Around the ${TOWNS.length} township offices, about <b>${Math.round(built).toLocaleString()} ha</b> turned from green land into buildings or bare ground between ${TOWN_A} and ${TOWN_B}, most of all in ${esc(townName(top))}.`);
  };
  townsReady.then(() => window.splashFact());
}

// ---------- boot ----------
core.coreLang.lang = lang;
applyStatic();
fillYears();
setMode(state.mode); // its note, in the chosen language
renderPresets();
account.init();
renderAccount();
let gateLayer = null;
function drawGate() {
  syncPresets();
  if (gateLayer) return;
  const style = { color: '#7cc4ff', weight: 2, dashArray: '6 6', fillOpacity: 0.12 };
  // Hong Kong is small at this zoom, so it gets a round target big enough to click.
  const shapes = [
    [L.rectangle(REGIONS.tw.bounds, style), 'tw'],
    [L.circle([22.37, 114.12], { ...style, radius: 16000 }), 'hk'],
  ];
  gateLayer = L.layerGroup(shapes.map(([shape, code]) => {
    const R = REGIONS[code];
    shape.bindTooltip(t(R.zh, R.en), { permanent: true, direction: 'center', className: 'gate-tip' });
    shape.on('click', () => switchRegion(code));
    return shape;
  })).addTo(map);
}
function clearGate() { if (gateLayer) { gateLayer.remove(); gateLayer = null; } }
// The curated cases and their dots are Taiwan only.
function syncPresets() {
  const tw = REGION === 'tw';
  markers.forEach((m) => m && (tw ? m.addTo(map) : m.remove()));
  $('presets').style.display = tw ? '' : 'none';
  $('cats').style.display = tw ? '' : 'none';
}
// While a region's townships and stats load, the map shows a scanning sheet instead of a blank or half-coloured map.
function mapBusy(on, label = '') {
  const m = $('map');
  m.classList.toggle('map-busy', on);
  if (label) m.dataset.busyLabel = label;
}
async function switchRegion(code) {
  if (!code || code === REGION) return;
  mapBusy(true, t('載入鄉鎮資料…', 'Loading townships…'));
  try { await switchRegionInner(code); } catch (e) {
    // Let the visitor pick the region again instead of leaving the menus locked.
    console.warn('region', e);
    REGION = null; loadFailed = true; $('region').value = '';
    fillCounties();
  } finally { mapBusy(false); }

}
async function switchRegionInner(code) {
  stopTour(); setJob(null);
  REGION = code;
  try { localStorage.setItem('earth-diff-region', code); } catch { /* storage blocked */ }
  // The user's choice wins over a result loaded from a shared link in another region.
  if (state.last) { state.last = null; $('result').hidden = true; clearOverlay(); clearTownLine(); }
  if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
  await loadRegion(code);
  clearGate(); overview = true;
  syncPresets();
  if (choro) { choro.remove(); choro = null; }
  layerByCode.clear();
  $('town').value = '';
  $('county').value = '';
  fillCounties();
  await initChoro();
  restyle(); updateSky();
  const b = regionBounds();
  reducedMotion() ? map.fitBounds(b, fitPad()) : map.flyToBounds(b, { ...fitPad(), duration: 1.1 });
}
$('region').addEventListener('change', (e) => switchRegion(e.target.value));
townsReady.then(() => {
  if (REGION) initChoro(); else drawGate();
  if (!route()) {
    // Open on the region used last time, Taiwan at first.
    map.fitBounds(regionBounds(), fitPad());
    let before = null;
    try { before = localStorage.getItem('earth-diff-region'); } catch { /* storage blocked */ }
    if ($('splash').hidden) switchRegion(REGIONS[before] ? before : 'tw');
    const mouse = matchMedia('(hover: hover)').matches;
    const hint = () => (mouse
      ? t(`地圖上每個鄉鎮市區依 ${TOWN_A} → ${TOWN_B} 的變化上色。滑鼠移到地圖上看數據，點一下看衛星影像；也可以從右邊選縣市。`,
        `Each township is coloured by its ${TOWN_A} → ${TOWN_B} change. Hover the map for figures and click for the imagery, or pick a county.`)
      : t(`地圖上每個鄉鎮市區依 ${TOWN_A} → ${TOWN_B} 的變化上色。點地圖上的鄉鎮看衛星影像，或在下面選縣市。`,
        `Each township is coloured by its ${TOWN_A} → ${TOWN_B} change. Tap one on the map for the imagery, or pick a county below.`));
    status(hint(), false, hint); $('formStatus').textContent = '';
  }
});

// Start the live clock once the page is ready.
startClock();
updateTourBar();

// ---------- the site's own drop-down menus ----------
// Native <select> pickers look different on every phone and computer and cannot be styled
// on iPhone. Each one keeps its hidden <select> (so the rest of the code and its change events
// still work) and gets a button plus a list drawn in the site's own style.
function enhanceSelect(sel) {
  if (sel.dataset.custom || sel.closest('.csel')) return;
  sel.dataset.custom = '1';
  sel.classList.add('native-hidden');
  const wrap = document.createElement('div');
  wrap.className = 'csel';
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'csel-btn'; btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false');
  const list = document.createElement('div');
  list.className = 'csel-list'; list.setAttribute('role', 'listbox'); list.hidden = true;
  sel.before(wrap); wrap.append(btn, list, sel);

  const render = () => {
    const cur = sel.selectedOptions[0];
    btn.textContent = cur ? cur.text : '';
    btn.disabled = sel.disabled;
    list.replaceChildren(...[...sel.options].map((o) => {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'option'); b.dataset.v = o.value;
      b.setAttribute('aria-selected', String(o.selected)); b.disabled = o.disabled;
      b.textContent = o.text;
      return b;
    }));
  };
  const close = () => { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  const open = () => {
    document.querySelectorAll('.csel-list:not([hidden])').forEach((l) => { if (l !== list) l.hidden = true; });
    list.hidden = false; btn.setAttribute('aria-expanded', 'true');
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  };
  btn.addEventListener('click', () => (list.hidden ? open() : close()));
  list.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b || b.disabled) return;
    sel.value = b.dataset.v;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    close(); render(); btn.focus();
  });
  btn.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  list.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); btn.focus(); } });
  document.addEventListener('pointerdown', (e) => { if (!wrap.contains(e.target)) close(); });

  // Code sets .value directly; keep the drawn button in step with it.
  const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(sel, 'value', {
    configurable: true,
    get() { return desc.get.call(this); },
    set(v) { desc.set.call(this, v); render(); },
  });
  new MutationObserver(render).observe(sel, { childList: true, attributes: true, attributeFilter: ['disabled'] });
  render();
}
document.querySelectorAll('select').forEach(enhanceSelect);
// Selects created later (for example the time-machine date pickers) get the same treatment.
new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) {
    if (n.nodeType !== 1) continue;
    if (n.matches?.('select')) enhanceSelect(n);
    n.querySelectorAll?.('select').forEach(enhanceSelect);
  }
}).observe(document.body, { childList: true, subtree: true });
import './fx.js';

// Close the "more tools" menu when tapping elsewhere or pressing Escape.
document.addEventListener('click', (e) => { const m = document.querySelector('.tools-menu[open]'); if (m && !m.contains(e.target)) m.open = false; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const m = document.querySelector('.tools-menu[open]'); if (m) m.open = false; } });

// "This week" on the intro: the three townships with the most new bare ground + vegetation loss in the latest weekly screening,
// then how the places this browser watches did in the same screening.
Promise.all([fetch('data/weekly.json', { cache: 'no-cache' }).then((r) => r.json()), fetch('data/events.json').then((r) => r.json()).then((d) => d.events || []).catch(() => []), fetch('data/agri/index.json').then((r) => r.json()).catch(() => [])]).then(([w, events, agriIdx]) => {
  const el = $('splashWeek');
  if (!el || !w.generated || !w.all?.length) { if (el) el.hidden = true; return; }
  // Redrawn when the language changes.
  let names = null; // English township names, fetched only when needed
  const placeName = (a) => { const x = lang === 'en' && names?.get(String(a.c)); return x ? `${x.en || a.n}, ${COUNTY_EN[a.k] || a.k}` : a.k + a.n; };
  window.splashWeek = () => {
    if (lang === 'en' && !names) { names = new Map(); fetch('data/towns-index.json').then((r) => r.json()).then((l) => { names = new Map(l.map((x) => [String(x.c), x])); window.splashWeek(); }).catch(() => {}); }
  const net = (a) => a.haConc ?? a.haBare + a.haLoss - (a.haGain || 0);
  const isFlag = (a) => (a.flag !== undefined ? a.flag : net(a) >= (w.thresholdHa || 8));
  const top = w.all.filter((a) => a.haBare != null).sort((a, b) => net(b) - net(a)).slice(0, 3);
  let watched = [];
  try { watched = JSON.parse(localStorage.getItem('earth-diff-watch')) || []; } catch { /* storage blocked */ }
  const byC = new Map(w.all.map((a) => [String(a.c), a]));
  const thr = w.thresholdHa || 8, pics = w.all.filter((a) => a.img).length;
  const mine = watched.slice(0, 4).map((x) => byC.get(String(x.c))).filter(Boolean);
  const evFor = (a) => events.find((e) => (e.counties.includes(a.k) || e.towns.includes(a.k + a.n)) && e.date >= w.windowA.start && e.date <= w.windowB.end);
  // Latest typhoon crop-damage event: farmland newly damaged compared with the same dates last year.
  const agriCard = (e) => {
    if (!e?.byTown) return '';
    const tops = Object.entries(e.byTown).filter(([, v]) => v[4] == null || v[4] >= 100).map(([c, v]) => [byC.get(c), v[3]]).filter(([a, p]) => a && p != null).sort((x, y) => y[1] - x[1]).slice(0, 3);
    if (!tops.length) return '';
    return `<div class="sw-head sw-mine"><b>${t('最新颱風農損', 'Latest typhoon crop damage')}</b><span>${esc(t(e.name, e.name_en || e.name))}・${t('比去年同期新增受損', 'new damage vs same dates last year')}${e.newPct != null ? ` ${e.newPct}%` : ''}</span></div>`
      + `<ol>${tops.map(([a, p], i) => `<li><a href="agri.html#${encodeURIComponent(e.id)}/${a.c}"><span class="sw-n">${i + 1}</span><span class="sw-t">${esc(placeName(a))}</span><span class="sw-v">${p}%</span></a></li>`).join('')}</ol>`
      + `<a class="sw-more" href="agri.html#${encodeURIComponent(e.id)}">${t('看農損地圖', 'Crop damage map')}</a>`;
  };
  const row = (a, lead, hot) => `<li><a href="town.html?c=${a.c}#week"><span class="sw-n">${lead}</span><span class="sw-t">${esc(placeName(a))}${evFor(a) ? `<small class="sw-ev">${t('可能相關', 'Possibly')}：${esc(t(evFor(a).title, evFor(a).title_en || evFor(a).title))}</small>` : ''}</span><span class="sw-v${hot ? '' : ' calm'}">${Math.round(Math.max(0, net(a)))} ${t('公頃', 'ha')}</span></a></li>`;
  el.innerHTML = `<div class="sw-head"><b>${t('本週變化最大', 'Most change this week')}</b><span>${t(`${w.generated.slice(0, 10)} 更新`, `Updated ${w.generated.slice(0, 10)}`)}</span></div>`
    + `<ol>${top.map((a, i) => row(a, i + 1, true)).join('')}</ol>`
    + (mine.length ? `<div class="sw-head sw-mine"><b>${t('我關注的地點', 'My places')}</b></div><ol>${mine.map((a) => row(a, isFlag(a) ? '●' : '○', isFlag(a))).join('')}</ol>` : '')
    + (pics > 1 ? `<a class="sw-more" href="weekly.html#tour">${t(`逐一看 ${pics} 處前後變化`, `See ${pics} places before and after`)}</a>` : '')
    + `<a class="sw-more" href="weekly.html">${t('看完整本週變化榜', 'Full weekly ranking')}</a>`
    + agriCard(agriIdx[0]);
  el.hidden = false; el.classList.remove('wait');
  };
  window.splashWeek();
}).catch(() => { $('splashWeek').hidden = true; });

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// Phones: after tapping a township the results open below the map, out of sight.
// A small card on the map says what was picked and jumps to the results.
let peekIO = null;
function hidePeek() { const el = document.getElementById('peek'); if (el) el.hidden = true; }
function showPeek(tw) {
  if (innerWidth > 860) return;
  let el = document.getElementById('peek');
  if (!el) {
    el = document.createElement('div'); el.id = 'peek'; el.className = 'peek'; el.setAttribute('role', 'status');
    document.querySelector('.map-pane').appendChild(el);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      if (b.dataset.act === 'go') $('result').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
      if (b.dataset.act !== 'report') hidePeek();
    });
    if ('IntersectionObserver' in window) {
      peekIO = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) hidePeek(); }, { threshold: 0.25 });
      peekIO.observe($('result'));
    }
  }
  const s = stat(tw), h = s ? s.h : null;
  const num = (v) => (v >= 100 ? Math.round(v).toLocaleString() : (+v).toFixed(1));
  const isTw = tw.k !== '香港'; // township reports cover all of Taiwan, 金門 and 馬祖 included
  el.innerHTML = `<div class="peek-main"><b>${esc(townName(tw))}</b>`
    + (h ? `<span>${t('新開發', 'New development')} <em>${num(h[0])}</em> ${t('公頃', 'ha')}・${t('植被增加', 'Vegetation gain')} ${num(h[2])} ${t('公頃', 'ha')}</span>` : '')
    + `</div><div class="peek-acts"><button type="button" class="btn primary" data-act="go">${t('看結果', 'Results')}</button>`
    + (isTw ? `<a class="btn" data-act="report" href="town.html?c=${tw.c}">${t('報告', 'Report')}</a>` : '')
    + `<button type="button" class="peek-x" data-act="close" aria-label="${t('關閉', 'Close')}">×</button></div>`;
  el.hidden = false;
}
