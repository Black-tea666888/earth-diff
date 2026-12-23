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
  css.textContent = '.ev { display: block; margin-top: 3px; font-size: 12.5px; color: var(--warn-ink, #fcd34d); } .ev a { color: inherit; } .rows .name .farm { color: var(--ink-2); } .pics { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; width: 100%; max-width: 460px; margin: 4px 0 10px; padding: 0; border: 0; background: none; font: inherit; cursor: zoom-in; } .pics-dlg { width: min(94vw, 80vh, 640px); max-width: none; padding: 0; border: 0; border-radius: 14px; overflow: hidden; background: var(--surface); color: var(--ink); } .pics-dlg::backdrop { background: rgba(4, 12, 18, .82); } .pics-dlg .ba { border-radius: 0; } .pics-foot { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 14px; font-size: 14px; color: var(--ink-2); } .pics .pic { position: relative; display: block; } .pics img { display: block; width: 100%; height: auto; border-radius: 6px; background: var(--track); } .pics .cap { position: absolute; left: 8px; bottom: 8px; font-size: 12px; font-weight: 600; color: #fff; background: rgba(10, 22, 31, .72); border-radius: 6px; padding: 2px 8px; }';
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
  const spotPics = (a, dir, stamp) => {
    if (!a.img) return '';
    const v = String(stamp || '').slice(0, 10), src = (k) => `cache/spots/${dir}/${a.c}-${k}.jpg?v=${v}`;
    const before = EN ? 'A year earlier' : '一年前', now = EN ? 'Now' : '現在';
    return `<button type="button" class="pics" data-a="${src('a')}" data-b="${src('b')}" aria-label="${EN ? 'Enlarge and compare the most-changed spot' : '放大比對變化最集中處'}">${[['a', before], ['b', now]].map(([k, l]) =>
      `<span class="pic"><img src="${src(k)}" width="420" height="420" loading="lazy" alt="${l}"><span class="cap">${l}</span></span>`).join('')}</button>`;
  };
  // Tap a pair to compare the two pictures full size with a slider.
  let dlg = null;
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button.pics');
    if (!b) return;
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.className = 'pics-dlg';
      dlg.setAttribute('aria-label', EN ? 'Before and after' : '前後比對');
      dlg.innerHTML = `<div class="ba"><img class="before" alt=""><img class="after" alt=""><span class="handle"></span><span class="lab l">${EN ? 'A year earlier' : '一年前'}</span><span class="lab r">${EN ? 'Now' : '現在'}</span><input type="range" min="0" max="100" value="50" aria-label="${EN ? 'Drag to compare before and after' : '左右拖曳比較前後'}"></div>
        <div class="pics-foot"><span>${EN ? 'About 1.4 km across. Drag to compare.' : '範圍約 1.4 公里，左右拖曳比較。'}</span><button type="button" class="btn">${EN ? 'Close' : '關閉'}</button></div>`;
      document.body.append(dlg);
      const ba = dlg.querySelector('.ba');
      dlg.querySelector('input').addEventListener('input', (ev) => ba.style.setProperty('--x', `${ev.target.value}%`));
      dlg.addEventListener('click', (ev) => { if (ev.target === dlg || ev.target.closest('.btn')) dlg.close(); });
    }
    dlg.querySelector('.before').src = b.dataset.a;
    dlg.querySelector('.after').src = b.dataset.b;
    dlg.querySelector('input').value = 50;
    dlg.querySelector('.ba').style.setProperty('--x', '50%');
    dlg.showModal();
  });
  window.EDEvents = { size, spotPics, load, match, line, reportUrl, farmShare, farmTag, farmLine };
})();
