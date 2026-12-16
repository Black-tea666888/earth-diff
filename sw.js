// Earth Diff service worker.
// Pages, scripts and data: network first, so updates show at once; the cached copy is used only when offline.
// Precomputed township images (cache/towns/…) and vendor files never change: cache first.
const VERSION = 'ed-v16';
const SHELL = ['./', 'index.html', 'style.css', 'sub.css', 'nav.js', 'edlib.js', 'favicon.svg', 'manifest.webmanifest', 'lang.js', 'events.js',
  'find.html', 'town.html', 'rank.html', 'weekly.html', 'hazard.html', 'alerts.html', 'verify.html', 'agri.html', 'agri-about.html', 'palette.js', 'theme.js'];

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
  const immutable = url.pathname.includes('/cache/') || url.pathname.includes('/vendor/');
  if (immutable) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req, { ignoreSearch: url.pathname.endsWith('.html') || url.pathname.endsWith('/') })
    .then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
