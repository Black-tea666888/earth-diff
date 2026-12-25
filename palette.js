// Command palette: Ctrl/⌘+K or "/" anywhere. Jump to any township, county ranking, page, known event or typhoon.
// Loaded on first use by nav.js, so pages pay nothing until someone opens it.
(function () {
  if (window.EDPalette) return;
  let en = false;
  try { en = localStorage.getItem('earth-diff-lang') === 'en'; } catch (e) { /* storage blocked */ }
  const T = (zh, e) => (en ? e : zh);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().replace(/台/g, '臺').replace(/[\s'’\-]/g, '');
  const RKEY = 'earth-diff-palette-recent';

  const PAGES = [
    ['index.html', '地圖', 'Map', '任選地點、任兩個時間比對', 'Pick any place and compare two dates', 'ditu map'],
    ['find.html', '查我家', 'Near me', '輸入地址或用定位', 'Type an address or use your location', 'address home gps'],
    ['town.html', '鄉鎮報告', 'Township report', '排名、前後對照、比較', 'Rankings, before and after, compare', 'report'],
    ['rank.html', '全台排行', 'Rankings', '鄉鎮與縣市比一比', 'Townships and counties side by side', 'ranking top'],
    ['weekly.html', '本週變化', 'This week', '最近 120 天變最多', 'Most change in the last 120 days', 'weekly new'],
    ['hazard.html', '土石流', 'Debris flows', '家附近潛勢溪流、坡地變動', 'Debris-flow streams near you', 'landslide slope'],
    ['agri.html', '颱風農損', 'Crop damage', '災前災後農地植生、受損面積', 'Farmland before and after storms', 'typhoon farm crop flood'],
    ['alerts.html', '災害初篩', 'Hazard screening', '花蓮、南投疑似變化', 'Possible change in Hualien and Nantou', 'alert'],
    ['verify.html', '驗證案例', 'Validation', '抓得到真的崩塌嗎', 'Does it catch real landslides?', 'accuracy'],
    ['hk.html', '香港', 'Hong Kong', '香港各區變化', 'Change across Hong Kong districts', 'hongkong'],
    ['explain.html', '原理說明', 'How it works', '指標與方法說明', 'What the numbers mean', 'help method'],
    ['legal.html', '授權與隱私', 'Licences and privacy', '資料來源、授權、隱私', 'Data sources, licences, privacy', 'legal license'],
  ];

  const county = (k) => (window.ED?.county || window.EDCounty || ((x) => x))(k);
  let data = null;
  async function load() {
    if (data) return data;
    const get = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [towns, ev, agri, hk] = await Promise.all([get('data/towns-index.json'), get('data/events.json'), get('data/agri/index.json'), get('data/hk-index.json')]);
    const items = [];
    items.push({ kind: 'action', title: T('切換深色／淺色', 'Switch dark / light'), sub: T('再按一次回到跟隨系統', 'Again to follow the system'), key: norm('配色 深色 淺色 主題 夜間 dark light theme night mode'), run: () => { window.EDTheme?.cycle(); } });
    items.push({ kind: 'action', title: en ? '切換成中文' : 'Switch to English', sub: en ? 'Chinese' : 'English', key: norm('語言 中文 英文 english chinese language lang'), run: () => { try { localStorage.setItem('earth-diff-lang', en ? 'zh' : 'en'); } catch { /* ignore */ } location.reload(); } });
    for (const [h, zh, e, dz, de, kw] of PAGES) items.push({ kind: 'page', href: h, title: T(zh, e), sub: T(dz, de), key: norm(`${zh} ${e} ${kw}`) });
    for (const t of hk || []) items.push({ kind: 'hk', href: `index.html#${t.lat.toFixed(4)},${t.lon.toFixed(4)},5,year,2018,2025`, title: en ? t.en : `${t.k}${t.n}`, sub: T('香港', 'Hong Kong'), key: norm(`${t.k}${t.n} ${t.n} ${t.en}`), pic: `cache/hk/${t.c}/thumb.jpg` });
    const counties = new Map();
    for (const t of towns || []) {
      const ce = county(t.k);
      items.push({ kind: 'town', href: `town.html?c=${t.c}`, title: en ? `${t.en || t.n}` : `${t.k}${t.n}`, sub: en ? ce : T('鄉鎮報告', ''), key: norm(`${t.k}${t.n} ${t.n} ${t.en || ''}`), c: t.c });
      if (!counties.has(t.k)) counties.set(t.k, t);
    }
    for (const [k] of counties) items.push({ kind: 'county', href: `rank.html?k=${encodeURIComponent(k)}`, title: en ? county(k) : k, sub: T('縣市排行', 'County ranking'), key: norm(`${k} ${county(k)}`) });
    for (const e of ev?.events || []) {
      const t = (towns || []).find((x) => (e.towns || []).includes(x.n) || (e.towns || []).includes(x.k + x.n));
      const k0 = (e.counties || [])[0];
      items.push({ kind: 'event', href: t ? `town.html?c=${t.c}` : k0 ? `rank.html?k=${encodeURIComponent(k0)}` : 'verify.html', title: en ? e.title_en || e.title : e.title, sub: `${e.date || ''}${t ? '・' + (en ? t.en || t.n : t.k + t.n) : ''}`, key: norm(`${e.title} ${e.title_en || ''} ${(e.towns || []).join(' ')} ${(e.counties || []).join(' ')}`) });
    }
    for (const a of agri || []) items.push({ kind: 'agri', href: `agri.html#${encodeURIComponent(a.id)}`, title: en ? a.name_en || a.name : a.name, sub: `${a.start}・${T('颱風農損', 'Crop damage')}`, key: norm(`${a.name} ${a.name_en || ''} 農損 typhoon`) });
    data = items;
    return items;
  }

  const HERE = { kind: 'near', href: 'find.html?gps=1', title: T('用我現在的位置', 'Use my current location'), sub: T('直接看你家附近', 'Straight to what changed around you') };
  const KIND = { near: ['定位', 'Locate'], find: ['地址', 'Address'], hk: ['香港', 'Hong Kong'], action: ['操作', 'Action'], page: ['頁面', 'Page'], town: ['鄉鎮', 'Township'], county: ['縣市', 'County'], event: ['事件', 'Event'], agri: ['農損', 'Crop'] };
  function score(it, q) {
    if (!q) return 0;
    const i = it.key.indexOf(q);
    if (i < 0) {
      // all characters in order (lets "hlfl" find 花蓮縣富里鄉 by its English initials, "富里" etc.)
      // Letters in order within a short span (typo-tolerant, e.g. "hualen" → Hualien); no loose matches.
      if (q.length < 3) return -1;
      let best = -1;
      for (let st = it.key.indexOf(q[0]); st >= 0; st = it.key.indexOf(q[0], st + 1)) {
        let p = st + 1, ok = true;
        for (const ch of q.slice(1)) { p = it.key.indexOf(ch, p); if (p < 0) { ok = false; break; } p++; }
        if (ok && p - st <= q.length + 2) { best = 40 + (p - st) + it.key.length / 10; break; }
      }
      return best;
    }
    return i + (it.kind === 'page' ? -2 : it.kind === 'county' ? -1 : it.kind === 'town' ? 0 : 1) + it.key.length / 50;
  }

  const css = `
  .edp-scrim { position: fixed; inset: 0; z-index: 3000; background: rgba(4,10,14,.55); backdrop-filter: blur(2px); -webkit-backdrop-filter: blur(2px); display: flex; justify-content: center; align-items: flex-start; padding: min(12vh, 90px) 12px 12px; animation: edpIn .14s ease-out; }
  .edp { width: min(620px, 100%); background: var(--paper, #10212c); color: var(--ink, #e8f0f2); border: 1px solid var(--rule, #25404f); border-radius: 16px; box-shadow: 0 24px 60px rgba(0,0,0,.45); overflow: hidden; display: flex; flex-direction: column; max-height: min(70vh, 560px); font-family: var(--sans, system-ui, "Noto Sans TC", sans-serif); }
  .edp-in { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--rule, #25404f); }
  .edp-in svg { flex: none; color: var(--ink-2, #9fb3bd); }
  .edp-in input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: inherit; font: 500 17px/1.3 inherit; padding: 4px 0; }
  .edp-in kbd, .edp-foot kbd { font: 600 11px/1 ui-monospace, monospace; border: 1px solid var(--rule, #25404f); border-radius: 5px; padding: 3px 5px; color: var(--ink-2, #9fb3bd); }
  .edp-x { background: none; border: 0; padding: 0; cursor: pointer; color: var(--ink-2, #9fb3bd); font: 500 15px/1 inherit; }
  .edp-x span { display: none; }
  .edp-in input::-webkit-search-cancel-button { display: none; }
  .edp-list { overflow-y: auto; padding: 6px; margin: 0; list-style: none; overscroll-behavior: contain; }
  .edp-list li { display: flex; align-items: center; gap: 10px; padding: 10px 10px; border-radius: 10px; cursor: pointer; }
  .edp-list li[aria-selected="true"] { background: var(--track, #1d3646); }
  .edp-list .k { flex: none; font-size: 11.5px; padding: 2px 7px; border-radius: 999px; background: var(--surface-2, #1d3646); color: var(--ink-2, #9fb3bd); min-width: 38px; text-align: center; }
  .edp-list li[aria-selected="true"] .k { background: var(--scan, #4fd1c5); color: var(--on-scan, #04141a); }
  .edp-list b { font-weight: 600; font-size: 15px; }
  .edp-list span.s { color: var(--ink-2, #9fb3bd); font-size: 13px; margin-left: auto; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 45%; }
  @media (max-width: 560px) { .edp-list li:not(.edp-h):not(.edp-empty) { display: grid; grid-template-columns: auto 1fr; gap: 1px 12px; min-height: 52px; align-content: center; } .edp-list li .k { display: none; } .edp-list li img { grid-row: 1 / 3; } .edp-list li b, .edp-list span.s { grid-column: 2; margin: 0; text-align: left; max-width: none; } .edp-list li:not(:has(img)) b, .edp-list li:not(:has(img)) .s { grid-column: 1 / 3; } }
  .edp-list mark { background: none; color: var(--scan, #4fd1c5); font-weight: 700; }
  .edp-h { font-size: 12px; color: var(--ink-2, #9fb3bd); padding: 8px 10px 4px; }
  .edp-empty { padding: 18px 14px; color: var(--ink-2, #9fb3bd); font-size: 14px; }
  .edp-foot { display: flex; gap: 14px; padding: 8px 14px; border-top: 1px solid var(--rule, #25404f); font-size: 12px; color: var(--ink-2, #9fb3bd); }
  @media (max-width: 720px) { .edp-x kbd { display: none; } .edp-x span { display: inline; color: var(--scan, #4fd1c5); } .edp-scrim { padding-top: 10px; align-items: flex-start; } .edp { max-height: 75vh; } .edp-foot { display: none; } }
  @keyframes edpIn { from { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .edp-scrim { animation: none; } }`;

  let root = null, last = null;
  function recent() { try { return JSON.parse(localStorage.getItem(RKEY) || '[]'); } catch { return []; } }
  function remember(it) {
    try { const r = recent().filter((x) => x.href !== it.href); r.unshift({ kind: it.kind, href: it.href, title: it.title, sub: it.sub }); localStorage.setItem(RKEY, JSON.stringify(r.slice(0, 6))); } catch { /* ignore */ }
  }
  function hilite(text, q) {
    if (!q) return esc(text);
    const n = norm(text), i = n.indexOf(q);
    if (i < 0 || n.length !== text.replace(/[\s'’\-]/g, '').length) return esc(text);
    // map normalized index back (only spaces/dashes were removed; usually none in Chinese names)
    return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length));
  }

  function open() {
    if (root) return;
    if (!document.getElementById('edp-css')) { const s = document.createElement('style'); s.id = 'edp-css'; s.textContent = css; document.head.appendChild(s); }
    last = document.activeElement;
    root = document.createElement('div');
    root.className = 'edp-scrim';
    root.innerHTML = `<div class="edp" role="dialog" aria-modal="true" aria-label="${T('搜尋與跳轉', 'Search and jump')}">
      <div class="edp-in"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" role="combobox" aria-expanded="true" aria-controls="edpList" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="${T('地址、鄉鎮、颱風或功能…', 'Address, township, typhoon or page…')}"><button type="button" class="edp-x"><kbd>Esc</kbd><span>${T('取消', 'Cancel')}</span></button></div>
      <ul class="edp-list" id="edpList" role="listbox"></ul>
      <div class="edp-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> ${T('選擇', 'move')}</span><span><kbd>Enter</kbd> ${T('前往', 'open')}</span><span><kbd>Ctrl</kbd> <kbd>K</kbd> ${T('隨時開啟', 'open anytime')}</span></div></div>`;
    document.body.appendChild(root);
    document.documentElement.style.overflow = 'hidden';
    const input = root.querySelector('input'), list = root.querySelector('ul');
    let shown = [], sel = 0;
    const render = async () => {
      const q = norm(input.value);
      let html = '';
      if (!q) {
        const r = recent();
        shown = [HERE, ...(r.length ? r : (await load()).filter((x) => x.kind === 'page').slice(0, 8))];
        html = `<li class="edp-h" role="presentation">${r.length ? T('最近', 'Recent') : T('頁面', 'Pages')}</li>`;
      } else {
        const items = await load();
        shown = items.map((it) => [it, score(it, q)]).filter(([, s]) => s >= 0).sort((a, b) => a[1] - b[1]).slice(0, 30).map(([it]) => it);
        const raw = input.value.trim(); // anything else may be an address or a landmark
        if (raw.length > 1) shown.splice(shown.some((it) => it.key.includes(q)) ? Math.min(shown.length, 5) : 0, 0, { kind: 'find', href: `find.html?q=${encodeURIComponent(raw)}`, title: T(`查「${raw}」附近`, `Look up “${raw}”`), sub: T('當成地址或地標找', 'As an address or landmark') });
      }
      if (q !== norm(input.value)) return; // typed on meanwhile
      sel = Math.min(sel, Math.max(0, shown.length - 1));
      const badge = q || recent().length;
      list.innerHTML = html + (shown.length ? shown.map((it, i) => `<li role="option" id="edp-o${i}" data-i="${i}" aria-selected="${i === sel}">${badge ? `<span class="k">${T(...KIND[it.kind])}</span>` : ''}${it.c || it.pic ? `<img src="${it.pic || `cache/towns/${it.c}/thumb.jpg`}" alt="" width="36" height="36" loading="lazy" style="border-radius:8px;object-fit:cover;flex:none">` : ''}<b>${hilite(it.title, q)}</b><span class="s">${esc(it.sub)}</span></li>`).join('')
        : `<li class="edp-empty" role="presentation">${T('找不到。試試鄉鎮名、縣市或「農損」。', 'Nothing found. Try a township, a county or "crop".')}</li>`);
      input.setAttribute('aria-activedescendant', shown.length ? `edp-o${sel}` : '');
    };
    const move = (d) => {
      if (!shown.length) return;
      sel = (sel + d + shown.length) % shown.length;
      list.querySelectorAll('[role=option]').forEach((li) => li.setAttribute('aria-selected', String(+li.dataset.i === sel)));
      list.querySelector(`#edp-o${sel}`)?.scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', `edp-o${sel}`);
    };
    const go = (it, newTab) => {
      if (!it) return;
      if (it.run) { close(); it.run(); return; }
      if (it.kind !== 'near' && it.kind !== 'find') remember(it); // addresses are never stored
      if (newTab) { window.open(it.href, '_blank', 'noopener'); return; }
      close(false);
      location.href = it.href;
    };
    input.addEventListener('input', () => { sel = 0; render(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); go(shown[sel], e.metaKey || e.ctrlKey); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') { e.preventDefault(); move(e.shiftKey ? -1 : 1); }
    });
    list.addEventListener('mousemove', (e) => { const li = e.target.closest('[role=option]'); if (li && +li.dataset.i !== sel) { sel = +li.dataset.i; move(0); } });
    list.addEventListener('click', (e) => { const li = e.target.closest('[role=option]'); if (li) go(shown[+li.dataset.i], e.metaKey || e.ctrlKey); });
    root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
    root.querySelector('.edp-x').onclick = () => close();
    input.focus();
    render();
  }
  function close(restore = true) {
    if (!root) return;
    root.remove(); root = null;
    document.documentElement.style.overflow = '';
    if (restore) last?.focus?.();
  }
  window.EDPalette = { open, close, load };
})();
