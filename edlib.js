// Shared data helpers for the sub-pages. Exposes window.ED.
(function () {
  const T = window.T || ((zh) => zh), EN = !!window.EN;
  const METRICS = [
    { id: 'built', i: 0, zh: T('新開發／裸露地', 'New development / bare ground'), short: T('新開發', 'New development'), color: '#dc2626', desc: T('從植被變成建地或裸露地', 'Vegetation turned into buildings or bare ground') },
    { id: 'vegloss', i: 1, zh: T('植被減少', 'Vegetation loss'), short: T('植被減少', 'Veg. loss'), color: '#ca8a04', desc: T('植被明顯變少', 'Clearly less vegetation') },
    { id: 'veggain', i: 2, zh: T('植被增加', 'Vegetation gain'), short: T('植被增加', 'Veg. gain'), color: '#16a34a', desc: T('重新長出植被', 'Vegetation grew back') },
    { id: 'watergain', i: 3, zh: T('新增水體', 'New water'), short: T('新增水體', 'New water'), color: '#2563eb', desc: T('多出水面', 'More open water') },
    { id: 'waterloss', i: 4, zh: T('水體消失（含光電板）', 'Water lost (incl. solar panels)'), short: T('水體消失', 'Water lost'), color: '#c026d3', desc: T('水面消失，可能是填土或水面光電', 'Water surface gone: filled in, or floating solar') },
    { id: 'green', zh: T('綠覆率變化', 'Green cover change'), short: T('綠覆率', 'Green cover'), color: '#0f766e', desc: T('綠覆率的百分點變化', 'Change in green cover, percentage points') },
  ];
  const COUNTY_EN = { '臺北市': 'Taipei City', '新北市': 'New Taipei City', '桃園市': 'Taoyuan City', '臺中市': 'Taichung City', '臺南市': 'Tainan City',
    '高雄市': 'Kaohsiung City', '基隆市': 'Keelung City', '新竹市': 'Hsinchu City', '新竹縣': 'Hsinchu County', '苗栗縣': 'Miaoli County',
    '彰化縣': 'Changhua County', '南投縣': 'Nantou County', '雲林縣': 'Yunlin County', '嘉義市': 'Chiayi City', '嘉義縣': 'Chiayi County',
    '屏東縣': 'Pingtung County', '宜蘭縣': 'Yilan County', '花蓮縣': 'Hualien County', '臺東縣': 'Taitung County', '澎湖縣': 'Penghu County',
    '金門縣': 'Kinmen County', '連江縣': 'Lienchiang County' };
  const county = (k) => (EN ? COUNTY_EN[k] || k : k);
  // "宜蘭縣冬山鄉" or "Dongshan Township, Yilan County"
  const label = (tw) => (EN ? `${tw.en || tw.n}, ${COUNTY_EN[tw.k] || tw.k}` : tw.k + tw.n);
  const short = (tw) => (EN ? tw.en || tw.n : tw.n);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const km = (a, b, c, d) => {
    const R = 6371, r = Math.PI / 180, dLat = (c - a) * r, dLon = (d - b) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  let cache = null;
  function load() {
    if (cache) return cache;
    cache = Promise.all([
      fetch('data/towns-index.json').then((r) => r.json()),
      fetch('data/town-stats.json').then((r) => r.json()),
    ]).then(([t, s]) => {
      if (s._y) { ED.YA = s._y[0]; ED.YB = s._y[1]; }
      // Every Taiwan township, 金門縣 and 連江縣 included (their codes have 6 digits, the rest 7).
      const towns = t.filter((x) => x.c && x.k !== '香港' && x.k !== '澳門' && s[String(x.c)])
        .map((x) => ({ ...x, s: s[String(x.c)] }));
      return { towns, stats: s };
    });
    return cache;
  }
  const value = (tw, m) => (m.id === 'green' ? (tw.s.g[1] - tw.s.g[0]) * 100 : tw.s.h[m.i]);
  const fmt = (v, m) => (v == null ? '–'
    : m.id === 'green' ? `${v > 0 ? '+' : ''}${v.toFixed(1)}${T('\u00a0個百分點', '\u00a0pts')}`
    : `${v >= 100 ? Math.round(v).toLocaleString() : (+v).toFixed(1)}${T('\u00a0公頃', '\u00a0ha')}`); // no-break space: a number never parts from its unit
  const mapLink = (tw) => `index.html#${[(+tw.lat).toFixed(4), (+tw.lon).toFixed(4), 5, 'year', ED.YA, ED.YB].join(',')}`;
  const townLink = (tw, vs) => `town.html?c=${tw.c}${vs ? `&vs=${vs.c}` : ''}`;
  const KEY = 'earth-diff-watch';
  const watched = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
  const isWatched = (c) => watched().some((x) => String(x.c) === String(c));
  const toggleWatch = (tw) => {
    let list = watched();
    if (list.some((x) => String(x.c) === String(tw.c))) list = list.filter((x) => String(x.c) !== String(tw.c));
    else list.unshift({ c: tw.c, k: tw.k, n: tw.n, lat: tw.lat, lon: tw.lon });
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 20))); } catch (e) { /* storage blocked */ }
    return isWatched(tw.c);
  };
  async function share(title, url) {
    const full = new URL(url, location.href).href;
    if (navigator.share) { try { await navigator.share({ title, url: full }); return 'shared'; } catch (e) { return 'cancel'; } }
    try { await navigator.clipboard.writeText(full); return 'copied'; } catch (e) { prompt('複製這個連結', full); return 'copied'; }
  }
  // Township search box with a suggestion list (replaces <datalist>, which is awkward on iPhone).
  // combo(input, towns, onPick): typing shows up to 8 matches with thumbnails; arrows + Enter or a tap picks one.
  let comboCss = false;
  function combo(input, towns, onPick) {
    if (!comboCss) {
      comboCss = true;
      const st = document.createElement('style');
      st.textContent = `.ed-combo { position: relative; flex: 1; min-width: 0; }
        .ed-combo input { width: 100%; }
        .ed-combo ul { position: absolute; left: 0; right: 0; top: calc(100% + 4px); z-index: 70; list-style: none; margin: 0; padding: 4px; background: var(--paper); border: 1px solid var(--rule); border-radius: 12px; box-shadow: 0 12px 30px rgba(0,0,0,.28); max-height: 340px; overflow-y: auto; }
        .ed-combo li { display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 8px; cursor: pointer; font-size: 15px; }
        .ed-combo li img { width: 34px; height: 34px; border-radius: 6px; object-fit: cover; background: var(--track); flex: none; }
        .ed-combo li small { color: var(--ink-2); font-size: 12.5px; margin-left: auto; }
        .ed-combo li[aria-selected="true"], .ed-combo li:hover { background: var(--track); }
        .ed-combo mark { background: none; color: var(--scan); font-weight: 700; }`;
      document.head.appendChild(st);
    }
    const wrap = document.createElement('div'); wrap.className = 'ed-combo';
    input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
    const ul = document.createElement('ul'); ul.hidden = true; ul.setAttribute('role', 'listbox');
    ul.id = `${input.id || 'combo'}-list`; wrap.appendChild(ul);
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', ul.id); input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('list'); input.autocomplete = 'off';
    let items = [], act = -1;
    const norm = (s) => s.replace(/台/g, '臺');
    const hl = (s, q) => { const i = norm(s).indexOf(norm(q)); return i < 0 ? esc(s) : esc(s.slice(0, i)) + `<mark>${esc(s.slice(i, i + q.length))}</mark>` + esc(s.slice(i + q.length)); };
    const close = () => { ul.hidden = true; act = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    const pick = (t) => { input.value = label(t); close(); onPick(t); };
    const render = () => {
      const q = input.value.trim();
      if (!q) { close(); return; }
      const nq = norm(q);
      items = towns.filter((t) => norm(t.k + t.n).includes(nq) || (t.en || '').toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => (norm(a.n).startsWith(nq) ? 0 : 1) - (norm(b.n).startsWith(nq) ? 0 : 1)).slice(0, 8);
      ul.innerHTML = items.length ? items.map((t, i) => `<li role="option" id="${ul.id}-${i}" data-i="${i}" aria-selected="${i === act}">
          <img src="cache/towns/${t.c}/thumb.jpg" alt="" loading="lazy"><span>${EN ? esc(t.en || t.n) : hl(t.n, q)}</span><small>${EN ? esc(COUNTY_EN[t.k] || t.k) : hl(t.k, q)}</small></li>`).join('')
        : `<li aria-disabled="true" style="cursor:default;color:var(--ink-2)">${T('找不到這個鄉鎮', 'No matching township')}</li>`;
      ul.hidden = false; input.setAttribute('aria-expanded', 'true');
      if (act >= 0) input.setAttribute('aria-activedescendant', `${ul.id}-${act}`);
    };
    input.addEventListener('input', () => { act = -1; render(); });
    input.addEventListener('focus', () => { if (input.value.trim()) render(); });
    input.addEventListener('keydown', (e) => {
      if (ul.hidden && e.key !== 'Enter') return;
      if (e.key === 'ArrowDown') { e.preventDefault(); act = Math.min(items.length - 1, act + 1); render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); act = Math.max(0, act - 1); render(); }
      else if (e.key === 'Enter') { if (!ul.hidden && items.length) { e.preventDefault(); pick(items[Math.max(0, act)]); } }
      else if (e.key === 'Escape') close();
    });
    ul.addEventListener('pointerdown', (e) => e.preventDefault()); // keep focus so the tap registers
    ul.addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) pick(items[+li.dataset.i]); });
    input.addEventListener('blur', () => setTimeout(close, 120));
    return { close };
  }
  // 1080 × 1350 share image: 2018 and 2025 satellite photos, three numbers, green cover. Uses the share sheet when the phone supports files.
  const img = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  async function photoCard(tw) {
    const [A, B] = await Promise.all([img(`cache/towns/${tw.c}/a.jpg`), img(`cache/towns/${tw.c}/b.jpg`)]);
    if (!A || !B) return false;
    const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1350;
    const c = cv.getContext('2d'), F = 'system-ui, "Noto Sans TC", sans-serif', h = tw.s.h, g = tw.s.g;
    const num = (v) => (v >= 100 ? Math.round(v).toLocaleString() : String(+(+v).toFixed(1)));
    c.fillStyle = '#0c1923'; c.fillRect(0, 0, 1080, 1350);
    c.fillStyle = '#e3ecf0'; c.font = `bold 78px ${F}`; c.fillText(label(tw), 60, 130);
    c.fillStyle = '#8ea6b4'; c.font = `40px ${F}`; c.fillText(T(`${ED.YA} → ${ED.YB}，衛星看到的地表變化`, `${ED.YA} → ${ED.YB}: land change seen from space`), 60, 196);
    const S = 468, y = 250;
    [[A, 60, String(ED.YA)], [B, 552, String(ED.YB)]].forEach(([im, x, lab]) => {
      c.save(); c.beginPath(); c.roundRect(x, y, S, S, 24); c.clip(); c.drawImage(im, x, y, S, S); c.restore();
      c.fillStyle = 'rgba(12,25,35,.78)'; c.beginPath(); c.roundRect(x + 18, y + 18, 120, 54, 27); c.fill();
      c.fillStyle = '#fff'; c.font = `bold 34px ${F}`; c.fillText(lab, x + 38, y + 57);
    });
    [[T('新開發', 'New dev.'), h[0], '#ef4444'], [T('植被減少', 'Veg. loss'), h[1], '#eab308'], [T('植被增加', 'Veg. gain'), h[2], '#22c55e']].forEach(([label, v, col], i) => {
      const x = 60 + i * 330, yy = 800;
      c.fillStyle = col; c.fillRect(x, yy, 10, 150);
      c.fillStyle = '#8ea6b4'; c.font = `38px ${F}`; c.fillText(label, x + 30, yy + 48);
      c.fillStyle = '#e3ecf0'; c.font = `bold 76px ${F}`; c.fillText(num(v), x + 30, yy + 128);
      c.fillStyle = '#8ea6b4'; c.font = `32px ${F}`; c.fillText(T('公頃', 'hectares'), x + 30, yy + 172);
    });
    const g0 = g[0] * 100, g1 = g[1] * 100;
    c.fillStyle = '#8ea6b4'; c.font = `36px ${F}`; c.fillText(T('綠覆率', 'Green'), 60, 1062);
    c.fillStyle = '#203646'; c.beginPath(); c.roundRect(200, 1038, 460, 26, 13); c.fill();
    c.fillStyle = '#16a34a'; c.beginPath(); c.roundRect(200, 1038, Math.max(26, 460 * Math.min(1, g1 / 100)), 26, 13); c.fill();
    c.fillStyle = '#e3ecf0'; c.font = `bold 40px ${F}`; c.fillText(`${g0.toFixed(1)}% → ${g1.toFixed(1)}%`, 690, 1064);
    c.fillStyle = '#8ea6b4'; c.font = `32px ${F}`; c.fillText(T('Sentinel-2 衛星影像・自動分類初估，請以實地查證為準', 'Sentinel-2 imagery · automatic estimate, check on the ground'), 60, 1210);
    c.fillStyle = '#7cc4ff'; c.font = `bold 36px ${F}`; c.fillText('Earth Diff  black-tea666888.github.io/earth-diff', 60, 1270);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
    const file = new File([blob], `earth-diff-${tw.n}.png`, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: T(`${tw.k}${tw.n} 地表變化`, `${label(tw)}: land change`) }); return true; } catch (e) { /* cancelled: download instead */ } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return true;
  }
  window.ED = { YA: 2018, YB: 2025, T, EN, county, label, short, METRICS, esc, km, load, value, fmt, mapLink, townLink, watched, isWatched, toggleWatch, share, combo, photoCard };
})();
