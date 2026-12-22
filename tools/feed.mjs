// Writes data/feed.xml (Atom): one entry per weekly ranking and per hazard screening,
// so people can subscribe in a feed reader (or forward it to email with a feed service).
// Keeps the newest 30 entries; entries are rebuilt from data/weekly-history and the current files.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const SITE = 'https://black-tea666888.github.io/earth-diff/';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
// Concentrated loss since 23 December 2026; older weeks only have net change.
const net = (a) => a.haConc ?? (a.haBare || 0) + (a.haLoss || 0) - (a.haGain || 0);
const read = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
const entries = [];

// Weekly rankings: one entry per archived week.
const idx = read('data/weekly-history/index.json') || [];
const names = new Map((read('data/towns-index.json') || []).map((t) => [String(t.c), t.k + t.n]));
for (const day of idx.slice(-20)) {
  const w = read(`data/weekly-history/${day}.json`);
  if (!w) continue;
  const rows = w.rows.map(([c, haBare, haLoss, haGain, haConc]) => ({ c, haBare, haLoss, haGain, haConc })).filter((r) => r.haBare != null);
  rows.sort((a, b) => net(b) - net(a));
  const above = rows.filter((r) => net(r) >= 8).length;
  const what = rows.some((r) => r.haConc != null) ? '集中變化' : '淨變化';
  const top = rows.slice(0, 10).map((r, i) => `<li>${i + 1}. <a href="${SITE}town.html?c=${r.c}">${esc(names.get(String(r.c)) || r.c)}</a>：${what} ${net(r).toFixed(1)} 公頃</li>`).join('');
  entries.push({
    id: `${SITE}weekly.html#${day}`, updated: `${day}T12:00:00Z`, link: `${SITE}weekly.html`,
    title: `本週台灣地表變化榜（${day}）：${above} 個鄉鎮${what}達 8 公頃`,
    html: `<p>最近 120 天和一年前同期比，${what}最大的鄉鎮：</p><ol>${top}</ol><p>衛星初篩，請以實地查證為準。</p>`,
  });
}

// Hazard screening (Hualien, Nantou): the current run.
const al = read('data/alerts.json');
if (al && al.generated) {
  const items = al.items || [];
  const list = items.map((it) => `<li><a href="${SITE}town.html?c=${it.c}">${esc(it.k + it.n)}</a>：集中變化 ${net(it).toFixed(1)} 公頃</li>`).join('');
  entries.push({
    id: `${SITE}alerts.html#${al.generated.slice(0, 10)}`, updated: al.generated, link: `${SITE}alerts.html`,
    title: `災害初篩（${al.generated.slice(0, 10)}）：${items.length ? `${items.length} 個鄉鎮有標示` : '沒有超過門檻的地區'}`,
    html: `${items.length ? `<ul>${list}</ul>` : '<p>本次沒有超過門檻的地區。</p>'}<p>${esc(al.note || '')}</p>`,
  });
}

entries.sort((a, b) => b.updated.localeCompare(a.updated));
const top = entries.slice(0, 30);
const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="zh-Hant">
  <title>Earth Diff：台灣地表變化</title>
  <subtitle>每週地表變化榜與花蓮、南投災害初篩</subtitle>
  <link href="${SITE}"/>
  <link rel="self" href="${SITE}data/feed.xml"/>
  <id>${SITE}</id>
  <updated>${top[0] ? top[0].updated : new Date().toISOString()}</updated>
  <author><name>Earth Diff</name></author>
${top.map((e) => `  <entry>
    <title>${esc(e.title)}</title>
    <link href="${e.link}"/>
    <id>${esc(e.id)}</id>
    <updated>${e.updated}</updated>
    <content type="html">${esc(e.html)}</content>
  </entry>`).join('\n')}
</feed>
`;
writeFileSync('data/feed.xml', xml);
console.log('feed entries', top.length);
