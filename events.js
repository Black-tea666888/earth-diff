// Known events that may explain a township's change (data/events.json). Exposes window.EDEvents.
(function () {
  let p = null;
  const load = () => (p ??= fetch('data/events.json').then((r) => r.json()).then((d) => d.events || []).catch(() => []));
  // Events in this county or township whose date falls inside [from, to] (ISO dates; either may be omitted).
  const match = (events, k, n, from, to) => events.filter((e) =>
    (e.counties.includes(k) || e.towns.includes(k + n)) && (!from || e.date >= from) && (!to || e.date <= to));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // A short line such as "可能相關：2026-10 薔琵颱風強風農損（中央社）".
  const EN = !!window.EN;
  const line = (list) => (list.length ? `<span class="ev">${EN ? 'Possibly related: ' : '可能相關：'}${list.map((e) =>
    `<a href="${esc(e.url)}" rel="noopener" title="${esc(EN && e.detail_en || e.detail)}">${esc(e.date.slice(0, 7))} ${esc(EN && e.title_en || e.title)}</a>`).join(EN ? '; ' : '、')}</span>` : '');
  const css = document.createElement('style');
  css.textContent = '.ev { display: block; margin-top: 3px; font-size: 12.5px; color: var(--warn-ink, #fcd34d); } .ev a { color: inherit; } .rows .name .farm { color: var(--ink-2); } .pics { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; max-width: 460px; margin: 4px 0 10px; } .pics figure { position: relative; margin: 0; } .pics img { display: block; width: 100%; height: auto; border-radius: 6px; background: var(--track); } .pics figcaption { position: absolute; left: 8px; bottom: 8px; font-size: 12px; font-weight: 600; color: #fff; background: rgba(10, 22, 31, .72); border-radius: 6px; padding: 2px 8px; }';
  document.head.appendChild(css);
  const reportUrl = (k, n) => {
    const title = `回報事件：${k || ''}${n || ''}`;
    const body = `鄉鎮：${k || ''}${n || ''}\n日期（大約即可）：\n發生了什麼（例如崩塌、淹水、施工、整地、光電）：\n出處連結（新聞、公告）：\n\n（回報內容會公開在 GitHub。請不要填寫個人資料。）`;
    return `https://github.com/Black-tea666888/earth-diff/issues/new?labels=event&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  };
  // The figure places are ranked by: concentrated loss (500 m cells that each lost 3 ha or more); net change in older data.
  const size = (a) => a.haConc ?? (a.haBare || 0) + (a.haLoss || 0) - (a.haGain || 0);
  // How much of the loss is on farmland (screening data `haFarm`, ESA WorldCover 2021). Null when not measured.
  const farmShare = (a) => { const loss = a.haBare + a.haLoss; return a.haFarm == null || loss < 1 ? null : Math.min(100, Math.round((a.haFarm / loss) * 100)); };
  const MOSTLY = 70;
  const farmTag = (a) => (farmShare(a) >= MOSTLY ? `<span class="rel farm">${EN ? 'Mostly farmland' : '多在農地'}</span>` : '');
  const farmLine = (a) => {
    const p = farmShare(a);
    return p == null ? '' : `<p class="facts">${EN ? `On farmland <b>${p}%</b>` : `在農地上 <b>${p}%</b>`}${p >= MOSTLY ? (EN ? '. This may be fallow fields or harvest, but flooding and land clearing look the same.' : '，可能是休耕或收割，但淹水、整地看起來也一樣。') : ''}</p>`;
  };
  // Before and after pictures of the most-changed spot, saved by the screening for flagged townships.
  const spotPics = (a, dir, stamp) => (a.img ? `<div class="pics">${[['a', EN ? 'A year earlier' : '一年前'], ['b', EN ? 'Now' : '現在']].map(([k, l]) =>
    `<figure><img src="cache/spots/${dir}/${a.c}-${k}.jpg?v=${String(stamp || '').slice(0, 10)}" width="420" height="420" loading="lazy" alt="${EN ? 'Most-changed spot, ' : '變化最集中處，'}${l}"><figcaption>${l}</figcaption></figure>`).join('')}</div>` : '');
  window.EDEvents = { size, spotPics, load, match, line, reportUrl, farmShare, farmTag, farmLine };
})();
