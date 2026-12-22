// Earth Diff service worker.
// Pages (every one is pre-cached, so each opens offline), scripts and data: network first, so updates show at once; the cached copy is used only when offline.
// Vendor libraries (vendor/…, versioned with ?v=) never change: cache first.
// Precomputed images (cache/…) are rebuilt by GitHub Actions now and then: the cached copy shows at once,
// and a fresh copy is fetched in the background for next time (stale-while-revalidate).
const VERSION = 'ed-v34';
const SHELL = ['./', 'index.html', 'style.css', 'sub.css', 'nav.js', 'edlib.js', 'favicon.svg', 'manifest.webmanifest', 'lang.js', 'events.js',
  'find.html', 'town.html', 'rank.html', 'weekly.html', 'hazard.html', 'alerts.html', 'verify.html', 'agri.html', 'agri-about.html', 'hk.html', 'explain.html', 'legal.html', 'palette.js', 'theme.js', 'edview.js', 'data/shapes-hk.json', 'data/shapes-tw.json',
  'vendor/leaflet/leaflet.js?v=1.9.4', 'vendor/leaflet/leaflet.css?v=1.9.4'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL).catch(() => {})).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // map tiles, satellite APIs, fonts: browser handles them
  const put = (res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return res;
  };
  if (url.pathname.includes('/vendor/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then(put)));
    return;
  }
  if (url.pathname.includes('/cache/')) {
    const net = fetch(req);
    const store = net.then((res) => {
      if (!res.ok) return;
      const copy = res.clone();
      return caches.open(VERSION).then((c) => c.put(req, copy));
    }).catch(() => {});
    e.respondWith(caches.match(req).then((hit) => hit || net));
    e.waitUntil(store);
    return;
  }
  e.respondWith(fetch(req).then(put).catch(() => caches.match(req, { ignoreSearch: url.pathname.endsWith('.html') || url.pathname.endsWith('/') })
    .then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
