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
  css.textContent = '.ev { display: block; margin-top: 3px; font-size: 12.5px; color: var(--warn-ink, #fcd34d); } .ev a { color: inherit; } .rows .name .farm { color: var(--ink-2); } .pics { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; width: 100%; max-width: 460px; margin: 4px 0 10px; padding: 0; border: 0; background: none; font: inherit; cursor: zoom-in; } .pics-dlg { width: min(94vw, max(280px, 100dvh - 250px), 640px); max-width: none; padding: 0; border: 0; border-radius: 14px; overflow: hidden; background: var(--surface); color: var(--ink); } .pics-dlg::backdrop { background: rgba(4, 12, 18, .82); } .pics-dlg .ba { border-radius: 0; } .pics-dlg .ba img { transition: opacity .2s; } .pics-dlg .ba.busy img:not(.cls) { opacity: .35; } .pics-dlg .ba.busy .cls { opacity: 0; } .pics-dlg .ba.show-cls:not(.busy) .cls { opacity: .62; } .pics-dlg .mark[aria-pressed=true] { background: var(--ink); color: var(--surface); border-color: var(--ink); } .pics-key { margin: 0; flex: 1 1 100%; font-size: 13px; line-height: 1.7; } .pics-key span { display: inline-flex; align-items: center; gap: 6px; margin-right: 12px; } .pics-key[hidden] { display: none; } .pics-key i { width: 12px; height: 12px; border-radius: 3px; } .pics-foot { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px 14px; padding: 12px 14px; font-size: 14px; color: var(--ink-2); } .pics-name { margin: 0; flex: 1 1 100%; display: flex; justify-content: space-between; align-items: baseline; gap: 10px; } .pics-name b { font-size: 17px; color: var(--ink); } .pics-nav, .pics-end { display: flex; align-items: center; gap: 8px; flex: 1 1 260px; } .pics-nav .btn, .pics-end .btn { flex: 1; justify-content: center; text-align: center; } .btn[hidden] { display: none; } .pics-nav[hidden] { display: none; } .pics-n { min-width: 52px; text-align: center; font-variant-numeric: tabular-nums; } .pics-foot .btn { padding-inline: 12px; } .pics-foot .btn:disabled { opacity: .4; cursor: default; } @media (max-height: 520px) and (orientation: landscape) { .pics-dlg { width: min(96vw, 760px); } .pics-dlg[open] { display: grid; grid-template-columns: min(88vh, 56%) 1fr; } .pics-foot { flex-direction: column; justify-content: center; align-items: stretch; } .pics-name { flex: none; flex-direction: column; gap: 2px; } .pics-key { flex: none; } .pics-nav, .pics-end { flex: none; } } .pics .pic { position: relative; display: block; } .pics img { display: block; width: 100%; height: auto; border-radius: 6px; background: var(--track); } .pics .cap { position: absolute; left: 8px; bottom: 8px; font-size: 12px; font-weight: 600; color: #fff; background: rgba(10, 22, 31, .72); border-radius: 6px; padding: 2px 8px; }';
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
  const seen = new Map(); // township key -> its entry in the viewer
  const entry = (a, dir, stamp) => {
    const v = String(stamp || '').slice(0, 10), src = (k) => `cache/spots/${dir}/${a.c}-${k}.jpg?v=${v}`;
    return { c: a.c, name: (window.EDEvents.spotName && window.EDEvents.spotName(a)) || (EN && a.en) || a.k + a.n, ha: Math.round(size(a)), a: src('a'), b: src('b'), m: a.img > 1 ? src('c').replace('.jpg?', '.png?') : null };
  };
  const spotPics = (a, dir, stamp) => {
    if (!a.img) return '';
    const v = String(stamp || '').slice(0, 10), src = (k) => `cache/spots/${dir}/${a.c}-${k}.jpg?v=${v}`;
    seen.set(`${dir}-${a.c}`, entry(a, dir, stamp));
    const before = EN ? 'A year earlier' : '一年前', now = EN ? 'Now' : '現在';
    return `<button type="button" class="pics" data-spot="${dir}-${a.c}" aria-label="${before} ${now}${EN ? ': enlarge and compare the most-changed spot' : '：放大比對變化最集中處'}">${[['a', before], ['b', now]].map(([k, l]) =>
      `<span class="pic"><img src="${src(k)}" width="420" height="420" loading="lazy" alt=""><span class="cap">${l}</span></span>`).join(' ')}</button>`;
  };
  // Full-size viewer: drag to compare one spot, step through the rest with the buttons.
  let dlg = null, set = [], at = 0, turn = 0;
  const load1 = (u) => new Promise((ok) => { const m = new Image(); m.onload = m.onerror = ok; m.src = u; });
  // Colour the pixels the screening counted. The choice stays on while stepping through places.
  let marked = false;
  const showMark = (on) => {
    dlg.querySelector('.ba').classList.toggle('show-cls', on);
    dlg.querySelector('.mark').setAttribute('aria-pressed', String(on));
    dlg.querySelector('.pics-key').hidden = !on;
  };
  const step = async (i) => {
    at = i;
    const x = set[i], t = ++turn, $ = (q) => dlg.querySelector(q);
    $('.pics-name').innerHTML = `<b>${esc(x.name)}</b><span>${x.ha} ${EN ? 'ha of concentrated change' : '公頃集中變化'}</span>`;
    $('.pics-n').textContent = `${i + 1} / ${set.length}`;
    $('.pics-nav').hidden = set.length < 2;
    $('.prev').disabled = !i; $('.next').disabled = i === set.length - 1;
    $('.report').href = `town.html?c=${x.c}#week`;
    $('.ba').classList.add('busy');
    $('.mark').hidden = !x.m;
    await Promise.all([load1(x.a), load1(x.b), x.m && load1(x.m)]); // swap both at once, never a mixed pair
    if (t !== turn) return;
    $('.before').src = x.a; $('.after').src = x.b;
    if (x.m) $('.cls').src = x.m; else $('.cls').removeAttribute('src');
    showMark(marked && !!x.m);
    $('input').value = 50; $('.ba').style.setProperty('--x', '50%');
    $('.ba').classList.remove('busy');
    if (set[i + 1]) { load1(set[i + 1].a); load1(set[i + 1].b); }
  };
  const openSpots = (list, i = 0) => {
    if (!list.length) return;
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.className = 'pics-dlg';
      dlg.setAttribute('aria-label', EN ? 'Before and after' : '前後比對');
      dlg.innerHTML = `<div class="ba"><img class="before" alt=""><img class="after" alt=""><img class="cls" alt=""><span class="handle"></span><span class="lab l">${EN ? 'A year earlier' : '一年前'}</span><span class="lab r">${EN ? 'Now' : '現在'}</span><input type="range" min="0" max="100" value="50" aria-label="${EN ? 'Drag to compare before and after' : '左右拖曳比較前後'}"></div>
        <div class="pics-foot"><p class="pics-name" aria-live="polite"></p><div class="pics-nav"><button type="button" class="btn ghost prev">${EN ? 'Previous' : '上一個'}</button><span class="pics-n"></span><button type="button" class="btn next">${EN ? 'Next' : '下一個'}</button></div>
        <p class="pics-key" hidden><span><i style="background:#ef4444"></i>${EN ? 'New bare ground' : '新裸露地'}</span><span><i style="background:#facc15"></i>${EN ? 'Vegetation loss' : '植被減少'}</span><span><i style="background:#22c55e"></i>${EN ? 'Vegetation gain' : '植被增加'}</span><span><i style="background:#3b82f6"></i>${EN ? 'New water' : '新增水面'}</span><span><i style="background:#d946ef"></i>${EN ? 'Water gone' : '水面消失'}</span></p>
        <div class="pics-end"><button type="button" class="btn ghost mark" aria-pressed="false">${EN ? 'Highlight' : '標出變化'}</button><a class="btn ghost report">${EN ? 'Report' : '看報告'}</a><button type="button" class="btn ghost shut">${EN ? 'Close' : '關閉'}</button></div></div>`;
      document.body.append(dlg);
      const ba = dlg.querySelector('.ba');
      dlg.querySelector('input').addEventListener('input', (ev) => ba.style.setProperty('--x', `${ev.target.value}%`));
      dlg.querySelector('.prev').onclick = () => step(at - 1);
      dlg.querySelector('.next').onclick = () => step(at + 1);
      dlg.querySelector('.mark').onclick = () => { marked = !marked; showMark(marked); };
      dlg.addEventListener('click', (ev) => { if (ev.target === dlg || ev.target.closest('.shut')) dlg.close(); });
    }
    set = list;
    dlg.showModal();
    step(Math.max(0, i));
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button.pics');
    if (!b) return;
    // The page may supply its full order; otherwise step through the pictures on the page.
    const own = seen.get(b.dataset.spot), page = window.EDEvents.spotOrder && window.EDEvents.spotOrder();
    let list = page && page.length ? page : [...document.querySelectorAll('button.pics')].map((x) => seen.get(x.dataset.spot));
    let i = list.findIndex((x) => x.a === own.a);
    if (i < 0) { list = [own]; i = 0; }
    openSpots(list, i);
  });
  window.EDEvents = { size, spotPics, spotEntry: entry, openSpots, load, match, line, reportUrl, farmShare, farmTag, farmLine };
})();
