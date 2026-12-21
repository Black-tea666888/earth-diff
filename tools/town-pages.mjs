// One small share page per township: r/<code>.html.
// town.html builds itself in the browser, so LINE, Facebook and other link previews only ever saw the
// generic "鄉鎮地表變化報告". These pages carry the township's own title, numbers and after image in
// their <meta> tags, then send people straight on to town.html?c=<code> (keeping ?vs= and #…).
// Run after data/towns-index.json or data/town-stats.json changes: node tools/town-pages.mjs
// node tools/town-pages.mjs --check  exits 1 when r/ is out of date (used by tools/check.mjs).
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.join(here, '..');
const SITE = 'https://black-tea666888.github.io/earth-diff/';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ha = (v) => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10);

export function townPages() {
  const towns = JSON.parse(fs.readFileSync(path.join(root, 'data/towns-index.json'), 'utf8'))
    .filter((t) => t.c && t.k !== '香港' && t.k !== '澳門');
  const stats = JSON.parse(fs.readFileSync(path.join(root, 'data/town-stats.json'), 'utf8'));
  const [ya, yb] = stats._y || [2018, 2025];
  const pages = new Map();
  for (const t of towns) {
    const name = t.k + t.n;
    const s = stats[String(t.c)];
    const target = `town.html?c=${t.c}`;
    const title = `${name} ${ya} → ${yb} 地表變化報告｜Earth Diff`;
    const desc = (s
      ? `${ya} 到 ${yb} 年，${name}周邊 5 公里：新開發／裸露地 ${ha(s.h[0])} 公頃、植被減少 ${ha(s.h[1])} 公頃、植被增加 ${ha(s.h[2])} 公頃。`
      : `${name}的衛星前後對照、全台排名、附近比較和土石流潛勢溪流。`)
      + `Sentinel-2 衛星影像自動比對${t.en ? `（${t.en}）` : ''}。`;
    const img = fs.existsSync(path.join(root, `cache/towns/${t.c}/b.jpg`)) ? `${SITE}cache/towns/${t.c}/b.jpg` : `${SITE}og.jpg`;
    const square = !img.endsWith('og.jpg');
    pages.set(`r/${t.c}.html`, `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="noindex, follow">
<link rel="canonical" href="${SITE}${target}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Earth Diff">
<meta property="og:locale" content="zh_TW">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${SITE}r/${t.c}.html">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="${square ? 500 : 1200}">
<meta property="og:image:height" content="${square ? 500 : 630}">
<meta property="og:image:alt" content="${esc(`${name} ${yb} 年衛星影像`)}">
<meta name="twitter:card" content="${square ? 'summary' : 'summary_large_image'}">
<meta http-equiv="refresh" content="0; url=../${target}">
<script>location.replace('../${target}' + location.search.replace(/^\\?/, '&') + location.hash);</script>
</head>
<body>
<p><a href="../${target}">${esc(name)}地表變化報告</a></p>
</body>
</html>
`);
  }
  return pages;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const pages = townPages();
  const dir = path.join(root, 'r');
  if (process.argv.includes('--check')) {
    const have = fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => `r/${f}`) : [];
    const stale = [...pages].filter(([f, html]) => !fs.existsSync(path.join(root, f)) || fs.readFileSync(path.join(root, f), 'utf8') !== html).map(([f]) => f);
    const extra = have.filter((f) => !pages.has(f));
    if (stale.length || extra.length) {
      console.error(`r/ is out of date (${stale.length} changed, ${extra.length} extra, e.g. ${[...stale, ...extra].slice(0, 3).join(', ')}). Run: node tools/town-pages.mjs`);
      process.exit(1);
    }
    console.log(`r/ is up to date (${pages.size} pages).`);
  } else {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir);
    for (const [f, html] of pages) fs.writeFileSync(path.join(root, f), html);
    console.log(`${pages.size} share pages written to r/`);
  }
}
