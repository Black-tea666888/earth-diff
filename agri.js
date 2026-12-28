// Crop-damage page: shows precomputed events (data/agri/*.json) or runs a custom event in the browser.
import * as agri from './agri-core.js?v=1';

const T = window.T, EN = window.EN, esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = (id) => document.getElementById(id);
const fmt = (v, d = 0) => (v == null || Number.isNaN(v) ? '–' : Number(v).toLocaleString(EN ? 'en' : 'zh-TW', { maximumFractionDigits: d, minimumFractionDigits: d }));
const tname = (t) => (EN ? (t.en || t.n) : t.k + t.n);

let cfg = { ...agri.DEFAULTS };
let ev = null;          // current event
let layer = 'new';           // what the event added; falls back to 'level' for runs without last year's comparison
let sortKey = 'damagedPct';
let selected = null;
const imgs = new Map(); // town c -> { layer: dataURL|url }
const cellsOf = new Map();

// ---------- map ----------
const map = L.map('map', { zoomSnap: 0.5 }).setView([23.4, 120.4], 10);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 17, attribution: 'Imagery © Esri' }).addTo(map);
const overlays = L.layerGroup().addTo(map);
const outlines = L.layerGroup().addTo(map);
let lite = null;
const liteP = fetch('data/towns-lite.geojson').then((r) => r.json()).then((g) => (lite = new Map(g.features.map((f) => [f.properties.c, f.geometry]))));
const townsP = fetch('data/towns-index.json').then((r) => r.json());
liteP.catch(() => {}); townsP.catch(() => {}); // failures are reported where the data is used

function imgUrl(t, k) {
  const m = imgs.get(t.c);
  return m ? m[k] : `cache/agri/${ev.id}/${t.c}-${k}.png?v=${encodeURIComponent(ev.generated || '')}`;
}
// Swipe mode: "after" NDVI everywhere, "before" NDVI clipped to the left of a draggable divider.
map.createPane('agriPre').style.zIndex = 420;
const prePane = map.getPane('agriPre');
const swipeEl = document.createElement('div');
swipeEl.className = 'swipe'; swipeEl.hidden = true;
swipeEl.innerHTML = `<span class="lab l">${T('災前', 'Before')}</span><span class="lab r">${T('災後', 'After')}</span><button type="button" aria-label="${T('拖曳比較災前與災後', 'Drag to compare before and after')}">⇆</button>`;
map.getContainer().appendChild(swipeEl);
let swipeX = 0.5;
function clipSwipe() {
  if (layer !== 'swipe') { prePane.style.clipPath = ''; swipeEl.hidden = true; return; }
  const size = map.getSize(), x = Math.round(size.x * swipeX);
  const nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(size);
  prePane.style.clipPath = `polygon(${nw.x}px ${nw.y}px, ${nw.x + x}px ${nw.y}px, ${nw.x + x}px ${se.y}px, ${nw.x}px ${se.y}px)`;
  swipeEl.hidden = false; swipeEl.style.left = `${x}px`;
}
map.on('move zoom resize viewreset zoomend moveend', clipSwipe);
{
  const btn = swipeEl.querySelector('button');
  L.DomEvent.disableClickPropagation(swipeEl);
  const at = (e) => { const r = map.getContainer().getBoundingClientRect(); swipeX = Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width)); clipSwipe(); };
  btn.addEventListener('pointerdown', (e) => { btn.setPointerCapture(e.pointerId); map.dragging.disable(); e.preventDefault(); });
  btn.addEventListener('pointermove', (e) => { if (btn.hasPointerCapture(e.pointerId)) at(e); });
  const up = (e) => { if (btn.hasPointerCapture?.(e.pointerId)) btn.releasePointerCapture(e.pointerId); map.dragging.enable(); };
  btn.addEventListener('pointerup', up); btn.addEventListener('pointercancel', up);
  btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); swipeX = Math.min(0.98, Math.max(0.02, swipeX + (e.key === 'ArrowLeft' ? -0.05 : 0.05))); clipSwipe(); } });
}
function drawOverlays() {
  overlays.clearLayers();
  if (!ev) return;
  const op = $('op').value / 100;
  for (const t of ev.towns) {
    const [w, s, e, n] = t.bounds;
    if (layer === 'swipe') {
      L.imageOverlay(imgUrl(t, 'post'), [[s, w], [n, e]], { opacity: op, interactive: false }).addTo(overlays);
      L.imageOverlay(imgUrl(t, 'pre'), [[s, w], [n, e]], { opacity: op, interactive: false, pane: 'agriPre' }).addTo(overlays);
    } else if (layer === 'new' && t.stats.newHa == null) continue; // no year-earlier comparison for this township
    else L.imageOverlay(imgUrl(t, layer), [[s, w], [n, e]], { opacity: op, className: 'agri-ov', interactive: false }).addTo(overlays);
  }
  clipSwipe();
}
async function drawOutlines() {
  outlines.clearLayers();
  if (!ev) return;
  await liteP;
  for (const t of ev.towns) {
    const g = lite.get(t.c);
    if (!g) continue;
    L.geoJSON(g, { style: { color: t.c === selected ? '#7cc4ff' : '#ffffff', weight: t.c === selected ? 3 : 1.2, fill: false, opacity: 0.9 }, interactive: false }).addTo(outlines);
  }
}
function fit() {
  if (!ev?.towns.length) return;
  let [w, s, e, n] = ev.towns[0].bounds;
  for (const t of ev.towns) { w = Math.min(w, t.bounds[0]); s = Math.min(s, t.bounds[1]); e = Math.max(e, t.bounds[2]); n = Math.max(n, t.bounds[3]); }
  map.fitBounds([[s, w], [n, e]], { padding: [10, 10] });
}

// ---------- legend ----------
const LEG = {
  pre: () => `${T('災前 NDVI：', 'NDVI before: ')}<span>-0.1</span><i class="ramp" style="background:linear-gradient(90deg,#8c510a,#dfc27d,#f6e8a0,#a6d96a,#1a9850,#006837)"></i><span>0.9</span>`,
  diff: () => `${T('NDVI 差值（災後 − 災前）：', 'NDVI change (after − before): ')}<span>-0.5</span><i class="ramp" style="background:linear-gradient(90deg,#ff2626,#fff,#26a626)"></i><span>+0.5</span>`,
  level: () => agri.LEVELS.map((l) => `<span><i style="background:rgb(${l.color})"></i>${T(l.zh, l.en)}</span>`).join('') + `<span><i style="background:rgba(150,150,150,.6)"></i>${T('農地但雲遮或災前無植生', 'Farmland, cloud or bare before')}</span>`,
};
LEG.new = () => `<span><i style="background:rgb(220,38,38)"></i>${T('今年受損、去年同期沒有（較可能是事件造成）', 'Damaged now, not on the same dates last year (more likely the event)')}</span><span><i style="background:rgba(150,150,150,.7)"></i>${T('兩年都下降（多半是收割、翻耕）', 'Dropped both years (mostly harvest, ploughing)')}</span><span><i style="background:rgba(190,227,160,.8)"></i>${T('今年沒有受損', 'No damage now')}</span>`;
LEG.flood = () => `<span><i style="background:rgb(37,99,235)"></i>${T('災後出現積水的農地', 'Farmland with standing water after the event')}</span><span><i style="background:rgba(210,210,210,.7)"></i>${T('其他農地', 'Other farmland')}</span><span class="note">${T('災前沒有水、災後 NDWI > 0', 'no water before, NDWI > 0 after')}</span>`;
LEG.post = () => LEG.pre().replace(T('災前 NDVI：', 'NDVI before: '), T('災後 NDVI：', 'NDVI after: '));
LEG.swipe = () => LEG.pre().replace(T('災前 NDVI：', 'NDVI before: '), T('左邊災前、右邊災後 NDVI，拖曳中間的把手：', 'NDVI before (left) and after (right), drag the handle: '));
const legendText = () => LEG[layer]();
function drawLegend() {
  const [t0, t1, t2] = cfg.thresholds;
  $('legend').innerHTML = legendText() + (layer === 'level' ? `<span class="note">${T('只顯示農地', 'Farmland only')}（ESA WorldCover）・${T('門檻', 'thresholds')} ${t0} / ${t1} / ${t2}</span>` : '');
}

// ---------- summary, table ----------
function info() {
  if (!ev) { $('evinfo').innerHTML = ''; $('kpis').innerHTML = ''; $('kpis2').innerHTML = $('evmore').innerHTML = ''; return; }
  const name = EN ? ev.name_en || ev.name : ev.name;
  const dates = (k) => {
    const ds = ev.towns.flatMap((t) => t.boxes.filter((b) => b[k]).map((b) => b[k].date));
    if (!ds.length) return '–';
    ds.sort();
    return ds[0] === ds[ds.length - 1] ? ds[0] : `${ds[0]} – ${ds[ds.length - 1]}`;
  };
  $('evinfo').innerHTML = `<b style="font-size:17px">${esc(name)}</b>・<span style="white-space:nowrap">${esc(ev.start)}</span>${ev.end !== ev.start ? ` – <span style="white-space:nowrap">${esc(ev.end)}</span>` : ''}・${ev.towns.length} ${T('個鄉鎮', 'townships')}`;
  $('evmore').innerHTML = `<div class="note">${T('災前影像', 'Before')} ${esc(dates('pre'))}・${T('災後影像', 'After')} ${esc(dates('post'))}${ev.custom ? '・' + T('在瀏覽器計算', 'computed in this browser') : ''}</div>
    ${ev.official ? `<div class="note" style="margin-top:6px">${T('官方統計對照：', 'Official figures: ')}${esc(EN ? ev.official_en : ev.official)} ${ev.source ? `<a href="${esc(ev.source)}" target="_blank" rel="noopener">${T('來源', 'Source')}</a>` : ''}</div>` : ''}`;
  const t = ev.totals;
  const tile = ([v, l]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`;
  const cmp = t.newHa != null && t.bothHa; // compared pixel by pixel with last year: lead with what the event added
  const ha = (v) => `${fmt(v)}<small>${T('公頃', 'ha')}</small>`;
  const severe = [ha(t.levelHa[3]), T('重度受損', 'Severe')], dmg = [t.damagedPct == null ? '–' : fmt(t.damagedPct, 1) + '%', T('受損比例（含收割等季節變化）', 'Share damaged (harvest included)')];
  $('kpis').innerHTML = [
    cmp ? [ha(t.newHa), T(`比去年新增受損（${fmt(t.newPct, 1)}%）`, `New damage vs last year (${fmt(t.newPct, 1)}%)`)] : dmg,
    severe,
    t.floodHa != null ? [ha(t.floodHa), T('淹水農地', 'Flooded farmland')] : [ha(t.damagedHa), T('受損', 'Damaged')],
  ].map(tile).join('');
  $('kpis2').innerHTML = [
    [fmt(t.cropAssessedHa), T('判讀的農地，公頃', 'Farmland assessed, ha')],
    [fmt(t.damagedHa), T('受損，公頃（輕中重度）', 'Damaged, ha (all levels)')],
    ...(cmp ? [dmg] : []),
    ...(t.baseDamagedPct != null ? [[`${fmt(t.baseDamagedPct, 1)}%`, T('去年同期比例（季節性）', 'Same dates last year (seasonal)')], [`${t.damagedPct - t.baseDamagedPct > 0 ? '+' : ''}${fmt(t.damagedPct - t.baseDamagedPct, 1)}`, T('和去年比例的差，百分點', 'Difference from last year, pts')]] : []),
    [fmt(t.cropNoDataHa), T('雲遮無法判讀，公頃', 'Hidden by cloud, ha')],
  ].map(tile).join('');
}

const COLS = [
  ['town', () => T('鄉鎮', 'Township')],
  ['cropHa', () => T('農地', 'Farmland'), (s) => fmt(s.cropHa)],
  ['cropAssessedHa', () => T('已判讀', 'Assessed'), (s) => fmt(s.cropAssessedHa)],
  ['l1', () => T('輕度', 'Light'), (s) => fmt(s.levelHa[1])],
  ['l2', () => T('中度', 'Moderate'), (s) => fmt(s.levelHa[2])],
  ['l3', () => T('重度', 'Severe'), (s) => fmt(s.levelHa[3])],
  ['damagedHa', () => T('受損合計', 'Damaged'), (s) => fmt(s.damagedHa)],
  ['damagedPct', () => T('受損比例', 'Share'), (s) => (s.damagedPct == null ? '–' : `${fmt(s.damagedPct, 1)}%`)],
  ['bar', () => T('程度分布', 'By severity'), (s) => bar(s)],
  ['basePct', () => T('去年同期', 'Same dates last year'), (s, t) => (t.base?.damagedPct == null ? '–' : `${fmt(t.base.damagedPct, 1)}%`)],
  ['excess', () => T('高於去年', 'Above last year'), (s, t) => { const x = excess(t); return x == null ? '–' : `<b style="color:${x >= 10 ? 'var(--hot-ink)' : 'inherit'}">${x > 0 ? '+' : ''}${fmt(x, 1)}</b>`; }],
  ['newHa', () => T('比去年新增', 'New vs last year'), (s) => (s.newHa == null ? '–' : `${fmt(s.newHa)}<span class="note"> ${s.bothHa < 100 ? T('（樣本少）', ' (few fields)') : fmt(s.newPct, 0) + '%'}</span>`)],
  ['floodHa', () => T('淹水', 'Flooded'), (s) => (s.floodHa == null ? '–' : fmt(s.floodHa))],
  ['otherDamagedPct', () => T('非農地植被中重度', 'Non-farm veg. mod+sev'), (s) => (s.otherDamagedPct == null ? '–' : `${fmt(s.otherDamagedPct, 1)}%`)],
  ['cropNoDataHa', () => T('雲遮', 'Cloud'), (s) => fmt(s.cropNoDataHa)],
];
const HIDE = new Set(['cropHa', 'l1', 'l2', 'l3', 'damagedHa', 'bar', 'otherDamagedPct', 'cropNoDataHa', 'floodHa']); // hidden on phones; all columns are in the CSV
function bar(s) {
  if (!s.cropAssessedHa) return '';
  return `<span class="bar">${[1, 2, 3].map((k) => `<i style="width:${(100 * s.levelHa[k]) / s.cropAssessedHa}%;background:rgb(${agri.LEVELS[k].color})"></i>`).join('')}</span>`;
}
const excess = (t) => (t.base?.damagedPct == null || t.stats.damagedPct == null ? null : +(t.stats.damagedPct - t.base.damagedPct).toFixed(1));
const sortVal = (t) => (sortKey === 'town' ? 0 : sortKey === 'excess' ? excess(t) ?? -999 : sortKey === 'basePct' ? t.base?.damagedPct ?? -1 : sortKey.startsWith('l') && sortKey.length === 2 ? t.stats.levelHa[+sortKey[1]] : t.stats[sortKey] ?? -1);
function table() {
  if (!ev) { $('tbl').innerHTML = $('tlist').innerHTML = $('tnone').textContent = ''; $('tmore').hidden = true; return; }
  const rows = ev.towns.slice().sort((a, b) => (sortKey === 'town' ? a.c - b.c : sortVal(b) - sortVal(a)));
  $('tbl').innerHTML = `<thead><tr>${COLS.map(([k, h]) => `<th data-k="${k}" scope="col"${HIDE.has(k) ? ' class="hm"' : ''}>${h()}${k === sortKey ? ' ▾' : ''}</th>`).join('')}</tr></thead><tbody>${rows.map((t) => `<tr data-c="${t.c}" class="${t.c === selected ? 'sel' : ''}"><td><a tabindex="0">${esc(tname(t))}</a></td>${COLS.slice(1).map(([k, , f]) => `<td${HIDE.has(k) ? ' class="hm"' : ''}>${f(t.stats, t)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  $('tnote').textContent = T(`單位：公頃。受損比例 = 輕中重度合計 ÷ 已判讀農地。「去年同期」是同樣日期、前一年沒有颱風時的比例，代表收割、翻耕等季節性下降；「高於去年」是兩者差距（百分點），較能反映事件造成的部分。「非農地植被」是鄉鎮內農地以外的植被，用來對照。`, `Hectares. Share = light + moderate + severe ÷ farmland assessed. "Same dates last year" is the share for the same dates a year earlier without the event: seasonal drops from harvest and ploughing. "Above last year" is the gap in percentage points, closer to what the event caused. "Non-farm vegetation" is the rest of the township's vegetation, for comparison.`);
  rowList();
}
$('tbl').addEventListener('click', (e) => {
  const th = e.target.closest('th');
  if (th && th.dataset.k !== 'bar') { sortKey = th.dataset.k; table(); return; }
  const tr = e.target.closest('tr[data-c]');
  if (tr) selectTown(+tr.dataset.c, true);
});
$('tbl').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.closest('tr[data-c]')) selectTown(+e.target.closest('tr').dataset.c, true); });

// Phones: the same townships as rows, one figure each, details on tap.
let rowsShown = 10;
function rowList() {
  const has = ev.towns.filter((t) => t.stats.cropAssessedHa), none = ev.towns.length - has.length, ha = T('公頃', 'ha');
  const byNew = has.some((t) => t.stats.newHa != null), val = (t) => (byNew ? t.stats.newHa : t.stats.damagedHa) ?? 0;
  has.sort((x, y) => val(y) - val(x));
  const top = Math.max(1, ...has.map(val)), open = new Set([...$('tlist').querySelectorAll('details[open]')].map((x) => x.closest('li').dataset.c));
  const part = (label, p, color) => (p == null ? '' : `<div class="part"><span>${label}</span><div class="bar"><i style="width:${Math.min(100, p)}%;background:${color}"></i></div><span>${fmt(p, 1)}%</span></div>`);
  $('tlist').innerHTML = has.slice(0, rowsShown).map((t, i) => {
    const s = t.stats, x = excess(t);
    return `<li class="it${t.c === selected ? ' sel' : ''}" data-c="${t.c}"><details${open.has(String(t.c)) ? ' open' : ''}><summary><span class="rank">${i + 1}</span><img src="cache/towns/${t.c}/thumb.jpg" alt="" width="44" height="44" loading="lazy">
      <span class="name"><b>${esc(tname(t))}</b><span class="bar" style="display:block"><i style="width:${(val(t) / top * 100).toFixed(1)}%"></i></span></span>
      <span class="val">${fmt(val(t))}<small>${ha}</small></span></summary>
      <div class="body">${part(T('這次受損', 'This event'), s.damagedPct, '#dc2626')}${part(T('去年同期', 'Last year'), t.base?.damagedPct, '#8a96a3')}
      <p class="facts">${byNew ? T('比去年新增受損', 'Newly damaged vs last year') : T('受損', 'Damaged')} <b>${fmt(val(t))}</b> ${ha}${s.newPct != null ? T(`（${fmt(s.newPct, 1)}%）`, ` (${fmt(s.newPct, 1)}%)`) : ''}${s.floodHa ? `<br>${T('淹水農地', 'Flooded farmland')} <b>${fmt(s.floodHa)}</b> ${ha}` : ''}<br>${T('已判讀農地', 'Assessed farmland')} <b>${fmt(s.cropAssessedHa)}</b> ${ha}${x != null && x < 0 ? `<br>${T('整體受損比例低於去年同期，多半是收割時間不同。', 'Overall share is below last year, mostly from different harvest dates.')}` : ''}</p>
      <div class="acts"><button type="button" class="btn" data-map>${T('在地圖上看', 'Show on map')}</button><a class="btn ghost" href="town.html?c=${t.c}">${T('鄉鎮報告', 'Report')}</a></div></div></details></li>`;
  }).join('');
  $('tmore').hidden = has.length <= rowsShown;
  $('tnone').textContent = none ? T(`另有 ${none} 個鄉鎮沒有可判讀的農地。`, `${none} more townships had no farmland that could be assessed.`) : '';
}
$('tlist').addEventListener('click', (e) => { if (e.target.closest('[data-map]')) selectTown(+e.target.closest('li').dataset.c, true); });
$('tmore').addEventListener('click', () => { rowsShown += 60; rowList(); });

// The event as columns, one per township (skyline.js); stays hidden without WebGL2.
let sky = null, skyWait = null;
const skyVal = () => { const byNew = ev.towns.some((t) => t.stats.newHa != null); return new Map(ev.towns.filter((t) => t.stats.cropAssessedHa).map((t) => [String(t.c), (byNew ? t.stats.newHa : t.stats.damagedHa) ?? 0])); };
async function drawSky() {
  $('sky').hidden = $('skyNote').hidden = !ev || ev.towns.length < 2;
  if ($('sky').hidden) return;
  try {
    skyWait ||= Promise.all([import('./skyline.js?v=20261228C'), fetch('data/shapes-tw.json').then((r) => r.json())]).then(([{ createSkyline }, shapes]) => {
      sky = createSkyline($('sky'), { shapes, en: EN, aria: T('各鄉鎮受損農地', 'Damaged farmland by township'), name: (c) => { const t = ev?.towns.find((x) => String(x.c) === c); return t ? tname(t) : ''; },
        onPick: (c) => { if (ev?.towns.some((x) => String(x.c) === c)) selectTown(+c, true); } });
    });
    await skyWait; if (!ev) return;
    const v = skyVal();
    sky.paint({ value: (c) => v.get(c) ?? null, fmt: (x) => `${fmt(x)} ${T('公頃', 'ha')}`, color: '#ef4444', only: (c) => v.has(c) });
    let left = .7 * [...v.values()].reduce((a, b) => a + b, 0); // look at where most of the damage is, not at every township checked
    sky.focus([...v].sort((a, b) => b[1] - a[1]).filter(([, x]) => { const on = left > 0; left -= x; return on; }).map(([c]) => c));
    sky.select(null);
  } catch (e) { console.warn('3D map', e); $('sky').hidden = $('skyNote').hidden = true; }
}

function selectTown(c, zoom) {
  selected = c; sky?.select(String(c));
  const t = ev.towns.find((x) => x.c === c);
  table(); drawOutlines();
  if (t && zoom) { const [w, s, e, n] = t.bounds; map.fitBounds([[s, w], [n, e]]); document.getElementById('map').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
}

// ---------- click: 100 m cell + township totals ----------
async function cells(t) {
  if (cellsOf.has(t.c)) return cellsOf.get(t.c);
  const r = await fetch(`cache/agri/${ev.id}/${t.c}.json?v=${encodeURIComponent(ev.generated || '')}`);
  const c = agri.unpackCells(await r.json());
  cellsOf.set(t.c, c);
  return c;
}
function townPopup(t) {
  const s = t.stats;
  return `<b>${esc(tname(t))}</b><table>
    <tr><td>${T('農地', 'Farmland')}</td><td>${fmt(s.cropHa)} ${T('公頃', 'ha')}</td></tr>
    <tr><td>${T('已判讀', 'Assessed')}</td><td>${fmt(s.cropAssessedHa)} ${T('公頃', 'ha')}</td></tr>
    ${[1, 2, 3].map((k) => `<tr><td><i style="display:inline-block;width:10px;height:10px;background:rgb(${agri.LEVELS[k].color})"></i> ${T(agri.LEVELS[k].zh, agri.LEVELS[k].en)}</td><td>${fmt(s.levelHa[k])} ${T('公頃', 'ha')}</td></tr>`).join('')}
    ${s.newHa != null ? `<tr><td><i style="display:inline-block;width:10px;height:10px;background:rgb(220,38,38)"></i> ${T('比去年新增受損', 'New damage vs last year')}</td><td>${fmt(s.newHa)} ${T('公頃', 'ha')}${T(`（${fmt(s.newPct, 1)}%）`, ` (${fmt(s.newPct, 1)}%)`)}</td></tr>` : ''}
    ${s.floodHa != null ? `<tr><td><i style="display:inline-block;width:10px;height:10px;background:rgb(37,99,235)"></i> ${T('淹水農地', 'Flooded farmland')}</td><td>${fmt(s.floodHa)} ${T('公頃', 'ha')}</td></tr>` : ''}
    <tr><td><b>${T('受損比例', 'Share damaged')}</b></td><td><b>${s.damagedPct == null ? '–' : fmt(s.damagedPct, 1) + '%'}</b></td></tr>
    ${t.base ? `<tr><td>${T('去年同期', 'Same dates last year')}</td><td>${t.base.damagedPct == null ? '–' : fmt(t.base.damagedPct, 1) + '%'}</td></tr><tr><td>${T('高於去年', 'Above last year')}</td><td>${excess(t) == null ? '–' : (excess(t) > 0 ? '+' : '') + fmt(excess(t), 1) + ' ' + T('百分點', 'pts')}</td></tr>` : ''}</table>`;
}
map.on('click', async (e) => {
  if (!ev) return;
  const { lat, lng } = e.latlng;
  const t = ev.towns.find((x) => lng >= x.bounds[0] && lng <= x.bounds[2] && lat >= x.bounds[1] && lat <= x.bounds[3] && inside(x, lng, lat)) || ev.towns.find((x) => lng >= x.bounds[0] && lng <= x.bounds[2] && lat >= x.bounds[1] && lat <= x.bounds[3]);
  if (!t) return;
  selectTown(t.c, false);
  let cellHtml = '';
  try {
    const c = await cells(t);
    const [w, s, E, n] = t.bounds;
    const cx = Math.floor(((lng - w) / (E - w)) * c.cw), cy = Math.floor(((n - lat) / (n - s)) * c.ch);
    const o = cy * c.cw + cx;
    if (cx >= 0 && cy >= 0 && cx < c.cw && cy < c.ch && c.pre[o] !== -128) {
      const v = (x) => (x === -128 ? '–' : (x / 100).toFixed(2));
      cellHtml = `<div class="note" style="margin-bottom:4px">${T('此處 100 公尺範圍', 'This 100 m cell')}</div><table>
        <tr><td>${T('災前 NDVI', 'NDVI before')}</td><td>${v(c.pre[o])}</td></tr><tr><td>${T('災後 NDVI', 'NDVI after')}</td><td>${v(c.post[o])}</td></tr>
        <tr><td>${T('差值', 'Change')}</td><td>${c.d[o] === -128 ? '–' : (c.d[o] > 0 ? '+' : '') + v(c.d[o])}</td></tr>
        <tr><td>${T('農地占比', 'Farmland share')}</td><td>${c.crop[o]}%</td></tr>
        <tr><td>${T('農地受損占比', 'Farmland damaged')}</td><td>${c.dmg[o] === 255 ? '–' : c.dmg[o] + '%'}</td></tr></table><hr style="border:0;border-top:1px solid #ccc;margin:6px 0">`;
    }
  } catch { /* cells missing */ }
  L.popup().setLatLng(e.latlng).setContent(cellHtml + townPopup(t)).openOn(map);
});
// point in the (simplified) township outline
function inside(t, x, y) {
  const g = lite?.get(t.c);
  if (!g) return true;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let inn = false;
  for (const ring of polys.flat()) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inn = !inn;
  }
  return inn;
}

// ---------- exports ----------
const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v);
$('csv').addEventListener('click', () => {
  if (!ev) return;
  const head = [T('縣市', 'County'), T('鄉鎮', 'Township'), T('代碼', 'Code'), T('農地公頃', 'Farmland ha'), T('已判讀公頃', 'Assessed ha'), T('未受損公頃', 'No damage ha'), T('輕度公頃', 'Light ha'), T('中度公頃', 'Moderate ha'), T('重度公頃', 'Severe ha'), T('受損合計公頃', 'Damaged ha'), T('受損比例%', 'Damaged %'), T('中重度比例%', 'Moderate+severe %'), T('雲遮公頃', 'Cloud ha'), T('淹水農地公頃', 'Flooded farmland ha'), T('比去年新增受損公頃', 'New damage vs last year ha'), T('比去年新增受損%', 'New damage vs last year %'), T('災前無植生公頃', 'Bare before ha'), T('農地過少未分析公頃', 'Not analysed ha'), T('非農地植被中重度%', 'Non-farm veg mod+sev %'), T('去年同期受損比例%', 'Same dates last year %'), T('高於去年百分點', 'Above last year pts'), T('災前影像', 'Before scenes'), T('災後影像', 'After scenes')];
  const uniq = (t, k) => [...new Set(t.boxes.filter((b) => b[k]).map((b) => `${b[k].date}(${b[k].cloud}%)`))].join(' ');
  const lines = ev.towns.map((t) => { const s = t.stats; return [t.k, EN ? t.en || t.n : t.n, t.c, s.cropHa, s.cropAssessedHa, ...s.levelHa, s.damagedHa, s.damagedPct ?? '', s.severePct ?? '', s.cropNoDataHa, s.floodHa ?? '', s.newHa ?? '', s.newPct ?? '', s.cropNotVegHa, s.skippedCropHa, s.otherDamagedPct ?? '', t.base?.damagedPct ?? '', excess(t) ?? '', uniq(t, 'pre'), uniq(t, 'post')]; });
  const meta = [`# ${ev.name} ${ev.start}–${ev.end}`, `# ${T('Earth Diff 衛星初篩，非官方災損查報；方法與限制', 'Earth Diff satellite screening, not an official survey; method and limits')}: https://black-tea666888.github.io/earth-diff/agri-about.html`, `# ${T('門檻', 'thresholds')} ${cfg.thresholds.join(' ')}; minPreNdvi ${cfg.minPreNdvi}; maxCloud ${cfg.maxCloud}%`];
  const csv = '﻿' + [...meta, head.join(','), ...lines.map((l) => l.map(csvCell).join(','))].join('\r\n');
  download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `earth-diff-agri-${ev.id}.csv`);
});
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const loadImg = (src) => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = no; i.src = src; });
$('png').addEventListener('click', async () => {
  if (!ev) return;
  const btn = $('png'); btn.disabled = true;
  try {
    let [w, s, e, n] = ev.towns[0].bounds;
    for (const t of ev.towns) { w = Math.min(w, t.bounds[0]); s = Math.min(s, t.bounds[1]); e = Math.max(e, t.bounds[2]); n = Math.max(n, t.bounds[3]); }
    const k = Math.cos((((s + n) / 2) * Math.PI) / 180);
    const W = 1600, mapH = Math.round((W * (n - s)) / ((e - w) * k)), top = 110, foot = 120, H = top + mapH + foot;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#f4f6f5'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffffff'; g.fillRect(0, top, W, mapH);
    const X = (x) => ((x - w) / (e - w)) * W, Y = (y) => top + ((n - y) / (n - s)) * mapH;
    for (const t of ev.towns) {
      try { const im = await loadImg(imgUrl(t, layer === 'swipe' ? 'post' : layer)); g.drawImage(im, X(t.bounds[0]), Y(t.bounds[3]), X(t.bounds[2]) - X(t.bounds[0]), Y(t.bounds[1]) - Y(t.bounds[3])); } catch { /* skip */ }
    }
    await liteP;
    g.strokeStyle = '#1f2937'; g.lineWidth = 1.5;
    g.font = '600 20px system-ui, "Noto Sans TC", sans-serif'; g.textAlign = 'center';
    for (const t of ev.towns) {
      const geo = lite.get(t.c); if (!geo) continue;
      for (const ring of (geo.type === 'Polygon' ? [geo.coordinates] : geo.coordinates).flat()) { g.beginPath(); ring.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.stroke(); }
      g.fillStyle = '#111827'; g.strokeStyle = '#ffffff'; g.lineWidth = 4;
      const lbl = `${EN ? t.en || t.n : t.n} ${t.stats.damagedPct == null ? '' : t.stats.damagedPct + '%'}`;
      g.strokeText(lbl, X(t.lon), Y(t.lat)); g.fillText(lbl, X(t.lon), Y(t.lat));
      g.strokeStyle = '#1f2937'; g.lineWidth = 1.5;
    }
    g.textAlign = 'left'; g.fillStyle = '#111827';
    g.font = '700 34px system-ui, "Noto Sans TC", sans-serif';
    g.fillText(`${EN ? ev.name_en || ev.name : ev.name}・${$('layers').querySelector('[aria-pressed=true]').textContent}`, 32, 52);
    g.font = '20px system-ui, "Noto Sans TC", sans-serif'; g.fillStyle = '#374151';
    g.fillText(`${ev.start} – ${ev.end}・${T('受損比例', 'Share damaged')} ${ev.totals.damagedPct ?? '–'}%・${T('判讀農地', 'Farmland assessed')} ${fmt(ev.totals.cropAssessedHa)} ${T('公頃', 'ha')}`, 32, 88);
    // legend
    let lx = 32; const ly = top + mapH + 34;
    g.font = '18px system-ui, "Noto Sans TC", sans-serif';
    const SOLID = { level: agri.LEVELS, new: [{ color: [220, 38, 38], zh: '今年受損、去年沒有', en: 'Damaged now, not last year' }, { color: [150, 150, 150], zh: '兩年都下降', en: 'Dropped both years' }, { color: [190, 227, 160], zh: '沒有受損', en: 'No damage' }],
      flood: [{ color: [37, 99, 235], zh: '災後出現積水的農地', en: 'Farmland with new standing water' }, { color: [210, 210, 210], zh: '其他農地', en: 'Other farmland' }] };
    if (SOLID[layer]) {
      for (const l of SOLID[layer]) { g.fillStyle = `rgb(${l.color})`; g.fillRect(lx, ly - 14, 18, 18); g.fillStyle = '#111827'; g.fillText(T(l.zh, l.en), lx + 26, ly); lx += 40 + g.measureText(T(l.zh, l.en)).width + 16; }
    } else {
      const grad = g.createLinearGradient(lx + 70, 0, lx + 330, 0);
      (layer === 'diff' ? ['#ff2626', '#ffffff', '#26a626'] : ['#8c510a', '#dfc27d', '#f6e8a0', '#a6d96a', '#1a9850', '#006837']).forEach((c, i, a) => grad.addColorStop(i / (a.length - 1), c));
      g.fillStyle = '#111827'; g.fillText(layer === 'diff' ? '-0.5' : '-0.1', lx, ly); g.fillStyle = grad; g.fillRect(lx + 70, ly - 14, 260, 18); g.fillStyle = '#111827'; g.fillText(layer === 'diff' ? '+0.5' : '0.9', lx + 340, ly);
    }
    g.fillStyle = '#4b5563'; g.font = '16px system-ui, "Noto Sans TC", sans-serif';
    g.fillText(T('Earth Diff 衛星初篩，非官方災損查報，不能作為理賠依據。Contains modified Copernicus Sentinel data; ESA WorldCover 2021.', 'Earth Diff satellite screening, not an official survey or a basis for claims. Contains modified Copernicus Sentinel data; ESA WorldCover 2021.'), 32, ly + 40);
    g.fillText('black-tea666888.github.io/earth-diff/agri.html', 32, ly + 66);
    cv.toBlob((b) => download(b, `earth-diff-agri-${ev.id}-${layer}.png`), 'image/png');
  } finally { btn.disabled = false; }
});

// ---------- controls ----------
const centerLayerBtn = () => { const c = $('layers'), b = c.querySelector('[aria-pressed=true]'); if (b && c.scrollWidth > c.clientWidth) c.scrollLeft = b.offsetLeft - c.offsetLeft - (c.clientWidth - b.offsetWidth) / 2; };
requestAnimationFrame(centerLayerBtn);
$('layers').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  layer = b.dataset.l;
  $('layers').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  drawOverlays(); drawLegend(); centerLayerBtn();
});
$('op').addEventListener('input', () => overlays.eachLayer((l) => l.setOpacity($('op').value / 100)));
$('mode').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  $('mode').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  const custom = b.dataset.m === 'custom';
  $('custom').hidden = !custom; $('evsel').hidden = custom;
});

function show(e) {
  ev = e; selected = null;
  imgs.clear(); cellsOf.clear();
  if (e.custom) { for (const t of e.towns) { imgs.set(t.c, t._img); cellsOf.set(t.c, t._cells); } }
  const hasNew = e.towns.some((t) => t.stats.newHa != null);
  $('layers').querySelector('[data-l=new]').hidden = !hasNew;
  if (!hasNew && layer === 'new') layer = 'level';
  $('layers').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.l === layer)));
  centerLayerBtn();
  info(); table(); drawOverlays(); drawOutlines(); drawLegend(); fit(); drawSky();
}
async function loadEvent(id) {
  const r = await fetch(`data/agri/${id}.json`);
  if (!r.ok) throw new Error(r.status);
  const e = await r.json();
  if (e.config) cfg = { ...cfg, ...e.config };
  sortKey = e.towns.some((t) => t.base) ? 'excess' : 'damagedPct';
  show(e);
  history.replaceState(null, '', `#${id}`);
}
function cfgCard() {
  const [t0, t1, t2] = cfg.thresholds;
  $('cfg').innerHTML = `<ul style="margin:0;padding-left:18px">
    <li>${T(`災前影像：事件開始前 ${cfg.preDays} 天內、最接近事件的一期；災後影像：事件結束後 ${cfg.postDays} 天內、最早的一期。`, `Before: the scene closest to the event within ${cfg.preDays} days before it. After: the earliest scene within ${cfg.postDays} days after it.`)}</li>
    <li>${T(`雲量：每個 5 公里範圍內雲、雲影或無資料超過 ${cfg.maxCloud}% 就自動換下一期；找不到時把搜尋期間加倍，仍找不到才用最少雲的一期並標示。`, `Cloud: a scene with more than ${cfg.maxCloud}% cloud, shadow or no data over a 5 km box is skipped for the next date; if none is clear, the search window doubles, and only then the least cloudy scene is used and marked.`)}</li>
    <li>${T(`分級（NDVI 災後 − 災前）：≥ ${t0} 未受損、${t0} 至 ${t1} 輕度、${t1} 至 ${t2} 中度、< ${t2} 重度；災前 NDVI 低於 ${cfg.minPreNdvi} 的農地（休耕、剛收割）不判讀。`, `Levels (NDVI after − before): ≥ ${t0} none, ${t0} to ${t1} light, ${t1} to ${t2} moderate, < ${t2} severe; farmland with NDVI below ${cfg.minPreNdvi} before the event (fallow, just harvested) is not graded.`)}</li>
    <li>${T(`農地範圍：ESA WorldCover 2021 的耕地類別（10 公尺）。農地少於 ${cfg.minCropHa} 公頃的 5 公里範圍不分析。`, `Farmland: the cropland class of ESA WorldCover 2021 (10 m). 5 km boxes with less than ${cfg.minCropHa} ha of farmland are skipped.`)}</li>
  </ul><p class="note" style="margin:8px 0 0">${T('門檻存在 data/agri-config.json，可調整後重跑。', 'Thresholds live in data/agri-config.json and can be changed before a rerun.')} <a href="agri-about.html">${T('完整說明與限制', 'Full method and limitations')}</a></p>`;
}

// ---------- custom event, computed in the browser ----------
let towns = [];
function fillTowns() {
  const k = $('ccounty').value;
  $('ctown').innerHTML = `<option value="">${T('（整個縣市，較久）', '(whole county, slower)')}</option>` + towns.filter((t) => t.k === k).map((t) => `<option value="${t.c}">${esc(EN ? t.en || t.n : t.n)}</option>`).join('');
}
const toURL = (rgba, W, H) => { const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(new ImageData(rgba, W, H), 0, 0); return c.toDataURL('image/png'); };
let ctl = null;
$('custom').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (ctl) { ctl.abort(); return; }
  const start = $('cstart').value, end = $('cend').value || start;
  if (end < start) { $('cmsg').textContent = T('結束日期要在開始日期之後。', 'The end date must be after the start date.'); return; }
  const list = $('ctown').value ? towns.filter((t) => t.c === +$('ctown').value) : towns.filter((t) => t.k === $('ccounty').value);
  await liteP;
  const e2 = { id: 'custom', custom: true, name: $('cname').value, name_en: $('cname').value, start, end, region: [$('ccounty').value], towns: [], totals: {} };
  ctl = new AbortController();
  $('crun').textContent = T('停止', 'Stop');
  $('prog').hidden = false;
  const bar = $('prog').firstElementChild;
  try {
    for (let q = 0; q < list.length; q++) {
      const t = list[q];
      $('cmsg').textContent = T(`計算中：${t.n}（${q + 1}/${list.length}）`, `Working on ${t.en || t.n} (${q + 1}/${list.length})`);
      const withBase = $('cbase').checked, steps = withBase ? 2 : 1;
      const prog = (part) => (d, n) => { bar.style.width = `${((q + (part + d / n) / steps) / list.length) * 100}%`; };
      const r = await agri.analyzeTown(t, lite.get(t.c), { start, end }, cfg, { signal: ctl.signal, keep: withBase, onBox: prog(0) });
      const { W, H, layers, cells: cl } = r.mosaic;
      const img = Object.fromEntries(Object.entries(layers).map(([k, v]) => [k, toURL(v, W, H)]));
      let base = null;
      if (withBase) {
        const back = (d) => `${+d.slice(0, 4) - 1}${d.slice(4)}`;
        $('cmsg').textContent = T(`計算去年同期：${t.n}（${q + 1}/${list.length}）`, `Same dates last year: ${t.en || t.n} (${q + 1}/${list.length})`);
        const br = await agri.analyzeTown(t, lite.get(t.c), { start: back(start), end: back(end) }, cfg, { signal: ctl.signal, keep: true, onBox: prog(1) });
        base = br.stats;
        const cmp = agri.compareYears(r.lat, r.raw, br.raw);
        if (cmp.stats) { Object.assign(r.stats, cmp.stats); img.new = toURL(cmp.layer, cmp.W, cmp.H); }
      }
      e2.towns.push({ c: t.c, k: t.k, n: t.n, en: t.en, lat: t.lat, lon: t.lon, bounds: r.lat.bounds, stats: r.stats, ...(base ? { base } : {}), boxes: r.boxes, _img: img, _cells: cl });
      e2.totals = totalsOf(e2.towns);
      show(e2);
    }
    $('cmsg').textContent = T(`完成：${e2.towns.length} 個鄉鎮。`, `Done: ${e2.towns.length} townships.`) + (e2.towns.some((t) => t.boxes.some((b) => b.pre?.overCloud || b.post?.overCloud)) ? T('部分範圍找不到夠晴朗的影像，已用雲最少的一期。', ' Some boxes had no clear scene; the least cloudy one was used.') : '');
  } catch (err) {
    $('cmsg').textContent = ctl.signal.aborted ? T('已停止。', 'Stopped.') : T(`失敗：${err.message}`, `Failed: ${err.message}`);
  } finally { ctl = null; $('crun').textContent = T('在瀏覽器執行', 'Run in my browser'); bar.style.width = '100%'; }
});
function totalsOf(list) {
  const sum = (f) => +list.reduce((a, t) => a + (f(t.stats) || 0), 0).toFixed(1);
  const o = { cropHa: sum((s) => s.cropHa), cropAssessedHa: sum((s) => s.cropAssessedHa), damagedHa: sum((s) => s.damagedHa), levelHa: [0, 1, 2, 3].map((k) => sum((s) => s.levelHa[k])), cropNoDataHa: sum((s) => s.cropNoDataHa), floodHa: sum((s) => s.floodHa), newHa: sum((s) => s.newHa), bothHa: sum((s) => s.bothHa) };
  o.newPct = o.bothHa ? +((100 * o.newHa) / o.bothHa).toFixed(1) : null;
  const bl = list.filter((t) => t.base?.cropAssessedHa);
  if (bl.length) o.baseDamagedPct = +((100 * bl.reduce((a, t) => a + t.base.damagedHa, 0)) / bl.reduce((a, t) => a + t.base.cropAssessedHa, 0)).toFixed(1);
  o.damagedPct = o.cropAssessedHa ? +((100 * o.damagedHa) / o.cropAssessedHa).toFixed(1) : null;
  return o;
}

// ---------- start ----------
(async () => {
  try { const c = await (await fetch('data/agri-config.json')).json(); cfg = { ...cfg, ...c }; } catch { /* defaults */ }
  cfgCard(); drawLegend();
  try { towns = await townsP; } catch { towns = []; }
  const counties = [...new Set(towns.map((t) => t.k))];
  $('ccounty').innerHTML = counties.map((k) => `<option>${esc(k)}</option>`).join('');
  if (towns.length) { $('ccounty').value = '嘉義縣'; fillTowns(); }
  $('ccounty').addEventListener('change', fillTowns);
  let idx = [], failed = false;
  try { idx = await (await fetch('data/agri/index.json')).json(); } catch { failed = true; }
  $('evsel').innerHTML = idx.map((e) => `<option value="${esc(e.id)}">${esc(EN ? e.name_en || e.name : e.name)}${T(`（${esc(e.start.slice(0, 7))}）`, ` (${esc(e.start.slice(0, 7))})`)}</option>`).join('') || `<option>${failed ? T('讀取失敗', 'Could not load') : T('尚無已分析事件', 'No analysed events yet')}</option>`;
  const regionText = (r) => (r || []).map((x) => (EN && window.ED?.county ? window.ED.county(x) : x)).join(EN ? ', ' : '、');
  $('evtbl').innerHTML = idx.length ? `<thead><tr><th scope="col">${T('事件', 'Event')}</th><th scope="col">${T('期間', 'Dates')}</th><th scope="col" class="hm">${T('範圍', 'Area')}</th><th scope="col">${T('比去年新增', 'New vs last year')}</th><th scope="col" class="hm">${T('受損比例', 'Share damaged')}</th><th scope="col">${T('淹水農地', 'Flooded')}</th></tr></thead><tbody>${idx.map((e) => `<tr><td><a href="#${esc(e.id)}" data-ev="${esc(e.id)}">${esc(EN ? e.name_en || e.name : e.name)}</a></td><td>${esc(e.start)}</td><td class="hm" style="white-space:normal;text-align:left">${esc(regionText(e.region))}</td><td>${e.newPct == null ? '–' : fmt(e.newPct, 1) + '%'}</td><td class="hm">${e.damagedPct == null ? '–' : fmt(e.damagedPct, 1) + '%'}</td><td>${e.floodHa == null ? '–' : fmt(e.floodHa) + ' ' + T('公頃', 'ha')}</td></tr>`).join('')}</tbody>` : '';
  $('evtbl').addEventListener('click', (ev) => { const a = ev.target.closest('[data-ev]'); if (!a) return; ev.preventDefault(); $('evsel').value = a.dataset.ev; loadEvent(a.dataset.ev).then(() => window.scrollTo({ top: 0, behavior: 'smooth' })).catch(() => {}); });
  const eventFailed = () => { $('evinfo').textContent = T('事件資料讀取失敗。檢查網路後重新整理。', 'Could not load the event. Check your connection and refresh.'); };
  $('evsel').addEventListener('change', () => loadEvent($('evsel').value).catch(eventFailed));
  const [want, wantTown] = decodeURIComponent(location.hash.slice(1)).split('/');
  const first = idx.find((e) => e.id === want) || idx[0];
  if (first) { $('evsel').value = first.id; await loadEvent(first.id).then(() => { if (wantTown && ev.towns.some((t) => t.c === +wantTown)) selectTown(+wantTown, true); }).catch(eventFailed); }
  else if (failed) eventFailed();
  else { $('evinfo').innerHTML = `<p class="note">${T('還沒有已分析的事件，可以先用「自訂事件」在瀏覽器裡跑。', 'No analysed events yet. Try "Run my own event" in your browser.')}</p>`; }
})();
