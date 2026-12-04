// High-resolution time machine: Esri World Imagery Wayback (sub-metre aerial
// and satellite imagery archived since 2014) shown as two dates on the map,
// split by a draggable divider. Sentinel-2 is 10 m per pixel; this is what
// lets people see individual buildings change.
//
// Each Wayback release is a snapshot of the basemap on that date. A place
// only looks different between two releases if new imagery was added for it
// in between, so the capture date can be earlier than the release date.

const CONFIG = 'https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/waybackconfig.json';

export function createWayback(map, { t, onToggle }) {
  let releases = null;     // [{ id, date, url }], newest first
  let on = false;
  let left = null, right = null;
  let split = 0.5;
  const paneL = map.createPane('wbLeft');
  const paneR = map.createPane('wbRight');
  paneL.style.zIndex = paneR.style.zIndex = 250; // above the basemap, below overlays

  // ---------- controls ----------
  const ctrl = L.control({ position: 'topright' }); // under the zoom buttons, clear of the bottom bar
  ctrl.onAdd = () => {
    const d = L.DomUtil.create('div', 'wb-ctrl leaflet-bar');
    d.innerHTML = '<button type="button" class="wb-toggle" aria-pressed="false"></button>';
    L.DomEvent.disableClickPropagation(d);
    d.querySelector('button').addEventListener('click', () => (on ? disable() : enable()));
    return d;
  };
  ctrl.addTo(map);
  const toggleBtn = ctrl.getContainer().querySelector('button');

  const bar = L.DomUtil.create('div', 'wb-bar', map.getContainer());
  bar.hidden = true;
  L.DomEvent.disableClickPropagation(bar);
  L.DomEvent.disableScrollPropagation(bar);
  bar.innerHTML = `<label><span class="wb-l"></span><select id="wbA"></select></label>
    <label><span class="wb-r"></span><select id="wbB"></select></label>
    <small class="wb-note"></small>`;
  const selA = bar.querySelector('#wbA'), selB = bar.querySelector('#wbB');
  selA.addEventListener('change', () => setLayers());
  selB.addEventListener('change', () => setLayers());

  const divider = L.DomUtil.create('div', 'wb-divider', map.getContainer());
  divider.hidden = true;
  divider.innerHTML = '<span class="wb-knob" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="100"></span>';
  const knob = divider.querySelector('.wb-knob');

  function labels() {
    toggleBtn.textContent = on ? t('關閉高解析', 'Exit hi-res') : t('高解析時光機', 'Hi-res time machine');
    toggleBtn.title = t('用 Esri 歷史高解析影像（約 0.5–1 公尺）比較兩個日期', 'Compare two dates of Esri archived high-resolution imagery (about 0.5–1 m)');
    toggleBtn.setAttribute('aria-pressed', String(on));
    bar.querySelector('.wb-l').textContent = t('左：', 'Left: ');
    bar.querySelector('.wb-r').textContent = t('右：', 'Right: ');
    bar.querySelector('.wb-note').textContent = t('拖曳中間的線比較。日期是影像收錄日，實際拍攝可能更早；兩個日期之間這裡沒有新影像的話，看起來會一樣。',
      'Drag the line to compare. Dates are when imagery was published; it may have been captured earlier. If no new imagery arrived here between the dates, both look the same.');
    knob.setAttribute('aria-label', t('拖曳比較左右兩個日期', 'Drag to compare the two dates'));
  }

  async function loadReleases() {
    if (releases) return releases;
    const cfg = await (await fetch(CONFIG)).json();
    releases = Object.entries(cfg).map(([id, v]) => {
      const m = /(\d{4}-\d{2}-\d{2})/.exec(v.itemTitle || '');
      return m && v.itemURL ? { id, date: m[1], url: v.itemURL.replace('{level}', '{z}').replace('{row}', '{y}').replace('{col}', '{x}') } : null;
    }).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
    for (const sel of [selA, selB]) {
      sel.innerHTML = '';
      for (const r of releases) sel.add(new Option(r.date, r.id));
    }
    // Default: the release nearest mid-2018 on the left, the newest on the right.
    const near = (d) => releases.reduce((a, b) => (Math.abs(Date.parse(b.date) - Date.parse(d)) < Math.abs(Date.parse(a.date) - Date.parse(d)) ? b : a));
    selA.value = near('2018-06-30').id;
    selB.value = releases[0].id;
    return releases;
  }

  function tile(id, pane) {
    const r = releases.find((x) => x.id === id);
    return L.tileLayer(r.url, { pane, maxZoom: 19, maxNativeZoom: 19, attribution: `Esri World Imagery Wayback ${r.date}: Esri, Maxar, Earthstar Geographics, and the GIS User Community` });
  }
  function setLayers() {
    if (left) map.removeLayer(left);
    if (right) map.removeLayer(right);
    left = tile(selA.value, 'wbLeft').addTo(map);
    right = tile(selB.value, 'wbRight').addTo(map);
    clip();
  }

  // Clip each pane to its side of the divider, in layer coordinates.
  function clip() {
    if (!on) return;
    const size = map.getSize();
    const x = Math.round(size.x * split);
    const nw = map.containerPointToLayerPoint([0, 0]);
    const se = map.containerPointToLayerPoint(size);
    const cx = map.containerPointToLayerPoint([x, 0]).x;
    paneL.style.clip = `rect(${nw.y}px, ${cx}px, ${se.y}px, ${nw.x}px)`;
    paneR.style.clip = `rect(${nw.y}px, ${se.x}px, ${se.y}px, ${cx}px)`;
    divider.style.left = `${x}px`;
    knob.setAttribute('aria-valuenow', String(Math.round(split * 100)));
  }
  map.on('move zoom resize', clip);

  // Drag the divider (mouse, touch and keyboard).
  let dragging = false;
  knob.addEventListener('pointerdown', (e) => {
    dragging = true; knob.setPointerCapture(e.pointerId); map.dragging.disable(); e.preventDefault();
  });
  knob.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const r = map.getContainer().getBoundingClientRect();
    split = Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width));
    clip();
  });
  const stop = () => { if (dragging) { dragging = false; map.dragging.enable(); } };
  knob.addEventListener('pointerup', stop);
  knob.addEventListener('pointercancel', stop);
  knob.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      split = Math.min(0.98, Math.max(0.02, split + (e.key === 'ArrowLeft' ? -0.05 : 0.05)));
      clip(); e.preventDefault();
    }
  });

  async function enable() {
    toggleBtn.disabled = true;
    try {
      await loadReleases();
      on = true;
      setLayers();
      bar.hidden = false; divider.hidden = false;
      labels(); clip();
      onToggle?.(true);
    } catch (e) {
      console.warn('wayback', e);
      bar.hidden = false;
      bar.querySelector('.wb-note').textContent = t('高解析影像目前無法載入，請稍後再試。', 'High-resolution imagery could not be loaded. Please try again later.');
    } finally { toggleBtn.disabled = false; }
  }
  function disable() {
    on = false;
    if (left) map.removeLayer(left);
    if (right) map.removeLayer(right);
    left = right = null;
    paneL.style.clip = paneR.style.clip = '';
    bar.hidden = true; divider.hidden = true;
    labels();
    onToggle?.(false);
  }

  labels();
  return { labels, get on() { return on; }, enable, disable };
}
