import * as core from './core.js';

const $ = (id) => document.getElementById(id);
const THIS_YEAR = new Date().getFullYear();
const FIRST_YEAR = 2017; // Sentinel-2 L2A coverage of Taiwan starts here

const PRESETS = [
  { name: '桃園機場第三跑道', sub: '2018 → 2025 工程', lat: 25.075, lon: 121.24, size: 5, mode: 'year', a: 2018, b: 2025 },
  { name: '太魯閣 0403 地震', sub: '2024 震前 → 震後崩塌', lat: 24.16, lon: 121.6, size: 3,
    mode: 'range', a: ['2024-01-01', '2024-03-31'], b: ['2024-05-01', '2024-08-31'] },
  { name: '台南七股光電', sub: '2018 → 2025 漁塭變化', lat: 23.16, lon: 120.11, size: 3, mode: 'year', a: 2018, b: 2025 },
  { name: '台中水湳', sub: '2018 → 2025 機場變公園', lat: 24.177, lon: 120.648, size: 3, mode: 'year', a: 2018, b: 2025 },
];

// ---------- state ----------
const state = { lat: 24.177, lon: 120.648, size: 3, mode: 'year', hidden: new Set(), last: null, ctrl: null };

// ---------- map ----------
const map = L.map('map', { zoomControl: true, attributionControl: false }).setView([23.7, 120.95], 8);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18 }).addTo(map);
L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, opacity: 0.85 }).addTo(map);
const box = L.rectangle([[0, 0], [0, 0]], { color: '#ffffff', weight: 2, fill: false, dashArray: '6 4' }).addTo(map);
let overlay = null;

function drawBox(fit) {
  const g = core.makeGrid(state.lat, state.lon, state.size);
  box.setBounds([[g.south, g.west], [g.north, g.east]]);
  $('coords').textContent = `中心 ${state.lat.toFixed(4)}°N, ${state.lon.toFixed(4)}°E，範圍 ${state.size} × ${state.size} 公里`;
  if (fit) map.fitBounds(box.getBounds(), { padding: [40, 40], maxZoom: 15 });
}
map.on('click', (e) => {
  state.lat = e.latlng.lat; state.lon = e.latlng.lng;
  clearPreset(); drawBox(false); clearOverlay();
});

function clearOverlay() { if (overlay) { map.removeLayer(overlay); overlay = null; } }

// ---------- form ----------
function fillYears() {
  for (const id of ['yA', 'yB']) {
    const sel = $(id);
    for (let y = FIRST_YEAR; y <= THIS_YEAR; y++) sel.add(new Option(y === THIS_YEAR ? `${y}（至今）` : String(y), y));
  }
  $('yA').value = 2018; $('yB').value = THIS_YEAR - 1;
  $('aS').value = '2024-01-01'; $('aE').value = '2024-03-31';
  $('bS').value = '2024-05-01'; $('bE').value = '2024-08-31';
}

function setMode(mode) {
  state.mode = mode;
  document.querySelector(`input[name=mode][value=${mode}]`).checked = true;
  for (const el of document.querySelectorAll('.when')) el.hidden = el.dataset.mode !== mode;
  $('modeNote').textContent = mode === 'year'
    ? '整年比較會排除農作物收割、休耕造成的季節變化，適合看開發和土地利用。'
    : '自訂日期適合看地震、颱風、火災這類突發事件。兩段日期最好是同一個季節，否則農田的季節變化也會被標出來。';
}
function setSize(size) {
  state.size = size;
  document.querySelector(`input[name=size][value="${size}"]`).checked = true;
}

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
    labA: `${$('aS').value} 起`, labB: `${$('bS').value} 起` };
}

// ---------- presets ----------
function renderPresets() {
  const wrap = $('presets');
  PRESETS.forEach((p, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'preset'; b.setAttribute('aria-pressed', 'false');
    b.innerHTML = `<b>${p.name}</b><small>${p.sub}</small>`;
    b.addEventListener('click', () => applyPreset(i, true));
    wrap.append(b);
  });
}
function clearPreset() { document.querySelectorAll('.preset').forEach((b) => b.setAttribute('aria-pressed', 'false')); }
function applyPreset(i, run) {
  const p = PRESETS[i];
  clearPreset();
  document.querySelectorAll('.preset')[i].setAttribute('aria-pressed', 'true');
  state.lat = p.lat; state.lon = p.lon; setSize(p.size); setMode(p.mode);
  if (p.mode === 'year') { $('yA').value = p.a; $('yB').value = p.b; }
  else { [$('aS').value, $('aE').value] = p.a; [$('bS').value, $('bE').value] = p.b; }
  drawBox(true); clearOverlay();
  if (run) start();
}

// ---------- search ----------
async function search() {
  const q = $('q').value.trim();
  if (!q) return;
  status(`搜尋「${q}」…`);
  try {
    const u = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=tw&accept-language=zh-TW&q=${encodeURIComponent(q)}`;
    const [hit] = await (await fetch(u)).json();
    if (!hit) { status(`找不到「${q}」，換個寫法，或直接在地圖上點選。`, true); return; }
    state.lat = +hit.lat; state.lon = +hit.lon;
    clearPreset(); drawBox(true); clearOverlay();
    status(`已移到 ${hit.display_name.split(',').slice(0, 3).join('、')}。`);
  } catch {
    status('地點搜尋暫時無法使用，請直接在地圖上點選。', true);
  }
}
$('qbtn').addEventListener('click', search);
$('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });

// ---------- run ----------
function status(msg, err = false) { $('status').textContent = msg; $('status').classList.toggle('err', err); }

$('form').addEventListener('submit', (e) => { e.preventDefault(); start(); });
$('stop').addEventListener('click', () => state.ctrl?.abort());

async function start() {
  const P = periods();
  if (P.A[0] > P.A[1] || P.B[0] > P.B[1]) { status('開始日期要早於結束日期。', true); return; }
  if (P.A[1] >= P.B[0]) { status('「之前」的時段要早於「之後」。', true); return; }
  state.ctrl?.abort();
  const ctrl = new AbortController();
  state.ctrl = ctrl;
  const grid = core.makeGrid(state.lat, state.lon, state.size);
  $('run').disabled = true; $('stop').hidden = false;
  writeHash(P);
  const prog = { A: '', B: '' };
  const show = () => status(`之前：${prog.A || '等待中'}\n之後：${prog.B || '等待中'}`);
  const t0 = performance.now();
  try {
    const one = async (key, [s, e]) => {
      prog[key] = '搜尋衛星目錄…'; show();
      const items = await core.searchScenes(grid, s, e, { signal: ctrl.signal });
      if (!items.length) throw new Error(`${key === 'A' ? '之前' : '之後'}的時段沒有可用影像，試著把時段拉長。`);
      const comp = await core.buildComposite(items, grid, {
        signal: ctrl.signal, onProgress: (m) => { prog[key] = m; show(); } });
      if (!comp) throw new Error(`${key === 'A' ? '之前' : '之後'}的時段雲太多，試著換一段時間。`);
      prog[key] = `完成（${comp.dates.length} 張）`; show();
      return comp;
    };
    const [A, B] = await Promise.all([one('A', P.A), one('B', P.B)]);
    const change = core.detectChange(A, B, grid);
    state.last = { A, B, change, grid, P };
    state.hidden.clear();
    render();
    status(`完成，花了 ${Math.round((performance.now() - t0) / 1000)} 秒。`);
  } catch (err) {
    if (ctrl.signal.aborted) status('已停止。');
    else { console.error(err); status(err.message || '發生錯誤，請再試一次。', true); }
  } finally {
    if (state.ctrl === ctrl) { $('run').disabled = false; $('stop').hidden = true; }
  }
}

// ---------- render ----------
function paint(canvas, rgba, grid) {
  canvas.width = grid.w; canvas.height = grid.h;
  canvas.getContext('2d').putImageData(new ImageData(rgba, grid.w, grid.h), 0, 0);
}

function changeRgba() {
  const { change, grid } = state.last;
  const rgba = core.rgbaChange(change, grid, 235);
  if (state.hidden.size) {
    for (let i = 0; i < change.cls.length; i++) if (state.hidden.has(change.cls[i])) rgba[i * 4 + 3] = 0;
  }
  return rgba;
}

function render() {
  const { A, B, change, grid, P } = state.last;
  $('result').hidden = false;
  paint($('cA'), core.rgbaTrueColor(A, grid), grid);
  paint($('cB'), core.rgbaTrueColor(B, grid), grid);
  repaintChange();
  $('labA').textContent = `之前 ${P.labA}`;
  $('labB').textContent = `之後 ${P.labB}`;
  $('rTitle').textContent = `${state.size} × ${state.size} 公里，${P.labA} 對比 ${P.labB}`;

  const max = Math.max(...change.areaHa.slice(1), 0.01);
  const ul = $('legend');
  ul.innerHTML = '';
  core.CLASSES.forEach((c, k) => {
    if (!c) return;
    const li = document.createElement('li');
    const col = `rgb(${c.color.join(',')})`;
    li.innerHTML = `<button type="button" aria-pressed="true" title="點一下隱藏或顯示">
      <span class="sw" style="background:${col}"></span><span class="nm">${c.label}</span>
      <span class="ha">${fmtHa(change.areaHa[k])}</span></button>
      <span class="meter"><i style="width:${(100 * change.areaHa[k]) / max}%;background:${col}"></i></span>`;
    li.querySelector('button').addEventListener('click', (e) => {
      const off = !state.hidden.has(k);
      off ? state.hidden.add(k) : state.hidden.delete(k);
      li.classList.toggle('off', off);
      e.currentTarget.setAttribute('aria-pressed', String(!off));
      repaintChange();
    });
    ul.append(li);
  });

  const totalHa = (grid.w * grid.h * grid.pixelM ** 2) / 1e4;
  const changedHa = change.areaHa.slice(1).reduce((a, b) => a + b, 0);
  const pct = (100 * changedHa) / totalHa;
  $('summary').textContent = `範圍 ${fmtHa(totalHa)} 中，約 ${fmtHa(changedHa)}（${pct.toFixed(1)}%）有明顯變化。`
    + (change.comparedFrac < 0.95 ? `有 ${(100 * (1 - change.comparedFrac)).toFixed(0)}% 的面積因雲或陰影無法比較。` : '')
    + '1 公頃 ＝ 100 × 100 公尺。';
  $('datesUsed').textContent = `之前：${A.dates.join('、')}。之後：${B.dates.join('、')}。`;
}

function repaintChange() {
  const { grid } = state.last;
  const rgba = changeRgba();
  paint($('cC'), rgba, grid);
  $('cC').hidden = !$('showChg').checked;
  clearOverlay();
  if ($('showChg').checked) {
    overlay = L.imageOverlay($('cC').toDataURL(), [[grid.south, grid.west], [grid.north, grid.east]], { opacity: 0.85 }).addTo(map);
  }
}
$('showChg').addEventListener('change', () => state.last && repaintChange());

const fmtHa = (ha) => (ha >= 100 ? `${Math.round(ha).toLocaleString()} 公頃` : `${ha.toFixed(1)} 公頃`);

// ---------- swipe ----------
function setSwipe(pct) {
  $('afterWrap').style.clipPath = `inset(0 0 0 ${pct}%)`;
  $('handle').style.left = `${pct}%`;
}
$('swipe').addEventListener('input', (e) => setSwipe(+e.target.value));

// ---------- share / download ----------
function writeHash(P) {
  const parts = [state.lat.toFixed(4), state.lon.toFixed(4), state.size, state.mode];
  if (state.mode === 'year') parts.push($('yA').value, $('yB').value); else parts.push(...P.A, ...P.B);
  history.replaceState(null, '', `#${parts.join(',')}`);
}
function readHash() {
  const p = location.hash.slice(1).split(',');
  if (p.length < 6) return false;
  const [lat, lon, size, mode, ...rest] = p;
  if (!(+lat) || !(+lon) || !['year', 'range'].includes(mode)) return false;
  state.lat = +lat; state.lon = +lon;
  setSize([2, 3, 5].includes(+size) ? +size : 3); setMode(mode);
  if (mode === 'year') { $('yA').value = rest[0]; $('yB').value = rest[1]; }
  else [$('aS').value, $('aE').value, $('bS').value, $('bE').value] = rest;
  return true;
}
$('share').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(location.href); status('已複製分享連結。'); }
  catch { status(`複製失敗，請手動複製網址：${location.href}`, true); }
});
$('dl').addEventListener('click', () => {
  const { grid, P } = state.last;
  const pad = 16, head = 34, W = grid.w * 2 + pad * 3, H = grid.h + head + pad;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#fbfcfa'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#18282c'; x.font = '600 15px "Noto Sans TC", sans-serif';
  x.fillText(`之前 ${P.labA}`, pad, 24);
  x.fillText(`之後 ${P.labB}（標出變化）`, grid.w + pad * 2, 24);
  x.drawImage($('cA'), pad, head);
  x.drawImage($('cB'), grid.w + pad * 2, head);
  if ($('showChg').checked) x.drawImage($('cC'), grid.w + pad * 2, head);
  const a = document.createElement('a');
  a.download = `earth-diff_${state.lat.toFixed(3)}_${state.lon.toFixed(3)}_${P.labA}_${P.labB}.png`.replace(/\s/g, '');
  a.href = c.toDataURL('image/png');
  a.click();
});

// ---------- boot ----------
fillYears();
renderPresets();
if (readHash()) { drawBox(true); start(); }
else { setMode('year'); drawBox(false); }
