// Shared data helpers for the sub-pages. Exposes window.ED.
(function () {
  const METRICS = [
    { id: 'built', i: 0, zh: '新開發／裸露地', short: '新開發', color: '#dc2626', desc: '從植被變成建地或裸露地' },
    { id: 'vegloss', i: 1, zh: '植被減少', short: '植被減少', color: '#ca8a04', desc: '植被明顯變少' },
    { id: 'veggain', i: 2, zh: '植被增加', short: '植被增加', color: '#16a34a', desc: '重新長出植被' },
    { id: 'watergain', i: 3, zh: '新增水體', short: '新增水體', color: '#2563eb', desc: '多出水面' },
    { id: 'waterloss', i: 4, zh: '水體消失（含光電板）', short: '水體消失', color: '#c026d3', desc: '水面消失，可能是填土或水面光電' },
    { id: 'green', zh: '綠覆率變化', short: '綠覆率', color: '#0f766e', desc: '2018 到 2025 年綠覆率的百分點變化' },
  ];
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
      const towns = t.filter((x) => x.c && String(x.c).length === 7 && s[String(x.c)])
        .map((x) => ({ ...x, s: s[String(x.c)] }));
      return { towns, stats: s };
    });
    return cache;
  }
  const value = (tw, m) => (m.id === 'green' ? (tw.s.g[1] - tw.s.g[0]) * 100 : tw.s.h[m.i]);
  const fmt = (v, m) => (v == null ? '–'
    : m.id === 'green' ? `${v > 0 ? '+' : ''}${v.toFixed(1)} 個百分點`
    : `${v >= 100 ? Math.round(v).toLocaleString() : (+v).toFixed(1)} 公頃`);
  const mapLink = (tw) => `index.html#${[(+tw.lat).toFixed(4), (+tw.lon).toFixed(4), 5, 'year', 2018, 2025].join(',')}`;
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
  window.ED = { METRICS, esc, km, load, value, fmt, mapLink, townLink, watched, isWatched, toggleWatch, share };
})();
