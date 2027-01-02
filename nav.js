// Shared navigation for the sub-pages, plus the brand fonts.
// Wide screens: one top bar with every page. Phones: a slim top bar and a bottom tab bar with a "more" sheet.
(function () {
  const here = location.pathname.split('/').pop() || 'index.html';
  const tabsOnly = document.body.dataset.nav === 'tabs';
  let en = false;
  try { en = localStorage.getItem('earth-diff-lang') === 'en'; } catch (e) { /* storage blocked */ }
  const EN = { '查我家': 'Near me', '鄉鎮報告': 'Township report', '全台排行': 'Rankings', '本週變化': 'This week', '土石流': 'Debris flows',
    '災害初篩': 'Hazard screening', '驗證案例': 'Validation', '颱風農損': 'Crop damage', '香港': 'Hong Kong', '地圖': 'Map', '排行': 'Rankings', '更多': 'More', '回到地圖': 'Back to the map', '自己比對': 'Compare anywhere' };
  const L = (zh) => (en && EN[zh]) || zh;
  // Both languages on the element, so the map's language button (i18n.js) can switch it without reloading.
  const D = (zh, e = EN[zh] || zh) => `data-zh="${zh}" data-en="${e}"`;
  const I = {
    map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Z"/><path d="M9 4v14M15 6v14"/>',
    home: '<path d="M4 11 12 4l8 7"/><path d="M6 10v10h12V10"/><circle cx="12" cy="14" r="2"/>',
    rank: '<path d="M5 20V11M12 20V5M19 20v-6"/>',
    hazard: '<path d="M3 19c3-1 4-5 7-6s4 2 7 1 3-4 4-6"/><path d="M3 15c2-1 3-3 5-3"/><circle cx="17" cy="18" r="1.5"/>',
    more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    auto: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;
  const links = [
    ['find.html', '查我家', '輸入地址或用定位', 'Type an address or use your location'],
    ['town.html', '鄉鎮報告', '排名、前後對照、比較', 'Rankings, before and after, compare'],
    ['rank.html', '全台排行', '鄉鎮與縣市比一比', 'Townships and counties side by side'],
    ['weekly.html', '本週變化', '最近 120 天變最多', 'Most change in the last 120 days'],
    ['hazard.html', '土石流', '家附近潛勢溪流、坡地變動', 'Debris-flow streams near you, slope change'],
    ['agri.html', '颱風農損', '災前災後農地植生、受損面積', 'Farmland before and after storms, hectares damaged'],
    ['alerts.html', '災害初篩', '花蓮、南投疑似變化', 'Possible change in Hualien and Nantou'],
    ['verify.html', '驗證案例', '抓得到真的崩塌嗎', 'Does it catch real landslides?'],
    ['hk.html', '香港', '18 區地表變化', 'Change in all 18 districts'],
  ];
  // Every feature as a card: a real picture of it, its name, and the question it answers. Live figures replace the question when loaded.
  const CARDS = {
    find: ['find.html', '查我家', '我家附近變了什麼？', 'What changed near my home?'],
    hazard: ['hazard.html', '土石流', '家附近有潛勢溪流嗎？', 'Any debris-flow streams near me?'],
    weekly: ['weekly.html', '本週變化', '最近哪裡變最多？', 'Where is changing most right now?'],
    rank: ['rank.html', '全台排行', '哪裡開發最多？', 'Which places were built up most?'],
    agri: ['agri.html', '颱風農損', '颱風傷了哪些農田？', 'Which farmland did storms hit?'],
    town: ['town.html', '鄉鎮報告', '一個鄉鎮的完整變化', 'One township in full'],
    alerts: ['alerts.html', '災害初篩', '花蓮、南投有疑似崩塌嗎？', 'Possible slides in Hualien or Nantou?'],
    verify: ['verify.html', '驗證案例', '判讀準不準？', 'How well does it work?'],
    hk: ['hk.html', '香港', '18 區哪裡變了？', 'What changed in the 18 districts?'],
    custom: ['index.html#compare', '自己比對', '任選地點和兩個時間', 'Any place, any two dates'],
  };
  const card = (k) => { const [h, zh, q, qe] = CARDS[k]; return `<a class="ed-card" data-f="${k}" href="${h}"${h === here ? ' aria-current="page"' : ''}><img src="img/f-${k}.webp?v=2" alt="" width="360" height="225" loading="lazy" decoding="async"><b ${D(zh)}>${L(zh)}</b><span ${D(q, qe)}>${en ? qe : q}</span></a>`; };
  let factsP = null;
  const facts = () => {
    const get = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    factsP ||= Promise.all([get('data/weekly.json'), get('data/alerts.json'), get('data/agri/index.json')]).then(([w, al, ag]) => {
      const f = {}, top = (w?.items || []).slice().sort((a, b) => b.haConc - a.haConc)[0]; // each: [zh, en]
      if (top) f.weekly = [`最多：${top.n} ${Math.round(top.haConc)} 公頃`, `Most now: ${(top.en || top.n).replace(/ (Township|District|City)$/, '')}, ${Math.round(top.haConc)} ha`];
      if (al?.items) f.alerts = al.items.length ? [`目前 ${al.items.length} 處疑似變化`, `${al.items.length} flagged now`] : ['目前沒有疑似變化', 'Nothing flagged now'];
      const a = (ag || []).slice().sort((x, y) => (x.start < y.start ? 1 : -1))[0];
      if (a) f.agri = [`最近：${a.name}`, `Latest: ${a.name_en || a.name}`];
      return f;
    });
    return factsP;
  };
  const cards = (box, keys) => {
    box.classList.add('ed-cards'); box.innerHTML = keys.map(card).join('');
    return () => facts().then((f) => box.querySelectorAll('[data-f]').forEach((a) => { const v = f[a.dataset.f]; if (v) { const el = a.querySelector('span'); [el.dataset.zh, el.dataset.en] = v; el.textContent = v[en ? 1 : 0]; } }));
  };
  window.EDCards = cards;

  const tabs = [['index.html', '地圖', 'map'], ['find.html', '查我家', 'home'], ['rank.html', '排行', 'rank'], ['hazard.html', '土石流', 'hazard']];
  const inTabs = tabs.some((t) => t[0] === here);

  const head = document.head;
  if (!document.querySelector('link[href*="fonts.googleapis"]')) {
    head.insertAdjacentHTML('beforeend', '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
      + '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,500..800&family=Noto+Sans+TC:wght@400;500;700&display=swap">');
  }
  const st = document.createElement('style');
  st.textContent = `
  @view-transition { navigation: auto; }
  ::view-transition-old(root), ::view-transition-new(root) { animation-duration: .18s; }
  @media (prefers-reduced-motion: reduce) { ::view-transition-old(root), ::view-transition-new(root) { animation: none; } }
  .ed-nav { position: sticky; top: 0; z-index: 50; background: color-mix(in srgb, var(--paper, #10212c) 88%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); border-bottom: 1px solid var(--rule, #25404f); }
  .ed-nav-in { max-width: 1240px; margin: 0 auto; display: flex; align-items: center; gap: 2px; padding: 0 12px; }
  .ed-nav-in > * { flex: none; }
  /* Only the page links scroll when they do not fit: search, theme and language always stay visible. */
  .ed-nav .pgs { flex: 1 1 auto; min-width: 0; display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; padding-right: 26px; -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 26px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 26px), transparent); }
  .ed-nav .pgs::-webkit-scrollbar { display: none; }
  .ed-nav a { color: var(--ink-2); text-decoration: none; font: 500 14px/1 var(--sans, system-ui); padding: 15px 10px 13px; white-space: nowrap; border-bottom: 2px solid transparent; }
  .ed-nav a.brand { color: var(--ink); font: 800 17px/1 var(--wide, system-ui); font-stretch: 112%; margin-right: 10px; padding-left: 0; letter-spacing: .01em; }
  .ed-nav a[aria-current="page"] { color: var(--ink); border-bottom-color: var(--scan); }
  .ed-nav a:hover { color: var(--ink); }
  .ed-nav a:focus-visible, .ed-tabs a:focus-visible, .ed-tabs button:focus-visible, .ed-sheet a:focus-visible { outline: 2px solid var(--scan); outline-offset: -2px; }
  .ed-find { margin-left: auto; display: inline-flex; align-items: center; gap: 8px; font: 500 13px/1 var(--sans, system-ui); color: var(--ink-2); background: var(--surface, transparent); border: 1px solid var(--rule); border-radius: 999px; padding: 6px 8px 6px 10px; cursor: pointer; white-space: nowrap; margin-right: 8px; }
  .ed-find:hover { color: var(--ink); border-color: var(--scan); }
  .ed-find kbd { font: 600 11px/1 ui-monospace, monospace; border: 1px solid var(--rule); border-radius: 5px; padding: 2px 4px; }
  .ed-find svg { width: 16px; height: 16px; }
  .ed-theme { display: inline-grid; place-items: center; width: 32px; height: 32px; margin-right: 8px; color: var(--ink-2); background: transparent; border: 1px solid var(--rule); border-radius: 50%; cursor: pointer; }
  .ed-theme:hover { color: var(--ink); border-color: var(--scan); }
  .ed-theme svg { width: 16px; height: 16px; }
  .ed-lang { font: 600 13px/1 var(--sans, system-ui); color: var(--ink-2); background: transparent; border: 1px solid var(--rule); border-radius: 999px; padding: 6px 10px; cursor: pointer; white-space: nowrap; }
  .ed-lang:hover { color: var(--ink); border-color: var(--scan); }
  .ed-lang-sheet { display: none; }
  .ed-nav .here { display: none; color: var(--ink-2); font-size: 14px; margin-left: auto; white-space: nowrap; }
  .ed-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 10px; }
  .ed-card { display: grid; align-content: start; color: var(--ink); text-decoration: none; border-radius: 12px; -webkit-tap-highlight-color: transparent; }
  .ed-card img { width: 100%; height: auto; aspect-ratio: 16 / 10; object-fit: cover; display: block; border-radius: 12px; background: #0a1f26; margin-bottom: 7px; transition: transform .18s ease, box-shadow .18s ease; }
  .ed-card b { font: 700 15.5px/1.3 var(--sans); } .ed-card span { font: 13px/1.4 var(--sans); color: var(--ink-2); }
  .ed-card[aria-current="page"] img { box-shadow: 0 0 0 2px var(--scan); }
  @media (hover: hover) { .ed-card:hover img { transform: translateY(-2px); box-shadow: 0 0 0 1px var(--scan), 0 8px 20px rgba(0,0,0,.3); } }
  .ed-card:active img { transform: scale(.97); } .ed-card:focus-visible { outline: 2px solid var(--scan); outline-offset: 3px; }
  @media (prefers-reduced-motion: reduce) { .ed-card img { transition: none; } }
  h1 { font-family: var(--wide, inherit); }
  .leaflet-container { isolation: isolate; }
  .ed-credit { max-width: 980px; margin: 32px auto 12px; padding: 12px 16px 0; border-top: 1px solid var(--rule, #25404f); color: var(--ink-2); font: 12px/1.6 var(--sans, system-ui); text-align: center; }
  .ed-credit a { color: inherit; }
  .ed-tabs, .ed-sheet, .ed-scrim { display: none; }
  @media (max-width: 720px) {
    .ed-nav .pgs { display: none; }
    .ed-nav .here + .ed-find { margin-left: 10px; }
    .ed-find .lbl, .ed-find kbd { display: none; }
    .ed-find { padding: 0; width: 40px; height: 40px; justify-content: center; margin-right: 0; }
    .ed-find svg { width: 18px; height: 18px; }
    .ed-nav .here { display: block; }
    body { padding-bottom: calc(64px + env(safe-area-inset-bottom)); }
    .ed-tabs { display: grid; grid-template-columns: repeat(5, 1fr); position: fixed; left: 0; right: 0; bottom: 0; z-index: 1000; padding: 4px 4px env(safe-area-inset-bottom);
      background: color-mix(in srgb, var(--paper) 92%, transparent); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border-top: 1px solid var(--rule); }
    .ed-tabs a, .ed-tabs button { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 7px 0 6px; color: var(--ink-2); text-decoration: none; font: 500 11.5px/1.2 var(--sans); background: none; border: 0; cursor: pointer; border-radius: 10px; }
    .ed-tabs [aria-current="page"], .ed-tabs button[aria-expanded="true"] { color: var(--scan); }
    .ed-tabs a:active, .ed-tabs button:active { background: var(--track); }
    .ed-scrim { display: block; position: fixed; inset: 0; z-index: 1001; background: rgba(0,0,0,.45); opacity: 0; pointer-events: none; transition: opacity .2s; }
    .ed-sheet { display: block; position: fixed; left: 0; right: 0; bottom: 0; z-index: 1002; background: var(--paper); border-radius: 18px 18px 0 0; border-top: 1px solid var(--rule);
      padding: 8px 12px calc(16px + env(safe-area-inset-bottom)); transform: translateY(105%); visibility: hidden; transition: transform .24s cubic-bezier(.2,.8,.2,1), visibility 0s linear .24s; max-height: 86vh; overflow-y: auto; overscroll-behavior: contain; }
    .ed-sheet::before { content: ""; display: block; width: 40px; height: 4px; border-radius: 2px; background: var(--rule); margin: 4px auto 10px; }
    .ed-open .ed-scrim { opacity: 1; pointer-events: auto; }
    .ed-open .ed-sheet { transform: none; visibility: visible; transition-delay: 0s; }
    .ed-sheet .ed-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 0 0 12px; }
    .ed-sheet .ed-row a, .ed-sheet .ed-row button { display: grid; place-content: center; min-height: 44px; padding: 6px; border: 1px solid var(--rule); border-radius: 12px; background: var(--surface); color: var(--ink); font: 600 14px/1.2 var(--sans); text-align: center; text-decoration: none; cursor: pointer; }
    .ed-nav .ed-lang, .ed-nav .ed-theme { display: none; }
    .ed-sheet .ed-row :active { background: var(--track); }
    .toast { bottom: calc(76px + env(safe-area-inset-bottom)); }
    body:has(#splash:not([hidden])) .ed-tabs { display: none; }
    body:has(#splash:not([hidden])) { padding-bottom: 0; }
  }
  .ed-top { position: fixed; right: 16px; bottom: 20px; z-index: 900; width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--rule); background: color-mix(in srgb, var(--paper) 92%, transparent); color: var(--ink); box-shadow: 0 6px 18px rgba(0,0,0,.25); cursor: pointer; display: grid; place-items: center; opacity: 0; transform: translateY(8px); pointer-events: none; transition: opacity .2s, transform .2s; backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
  .ed-peek { display: none; }
  @media (max-width: 720px) {
    .ed-tabs, .ed-nav { transition: transform .22s cubic-bezier(.2,.8,.2,1); } .jump { transition: top .22s cubic-bezier(.2,.8,.2,1); }
    .ed-tuck .ed-tabs { transform: translateY(102%); visibility: hidden; transition: transform .22s, visibility 0s linear .22s; } .ed-tuck .ed-nav { transform: translateY(-102%); } .ed-tuck .jump { top: 0; }
    .ed-peek { display: flex; align-items: center; gap: 8px; position: fixed; left: 50%; bottom: calc(6px + env(safe-area-inset-bottom)); z-index: 999; min-height: 40px; padding: 0 16px; border-radius: 20px; border: 1px solid var(--rule); background: color-mix(in srgb, var(--paper) 94%, transparent); color: var(--ink); font: 600 13.5px/1 var(--sans); box-shadow: 0 6px 18px rgba(0,0,0,.3); cursor: pointer; white-space: nowrap; opacity: 0; visibility: hidden; transform: translate(-50%, 60px); transition: transform .22s, opacity .22s, visibility 0s linear .22s; }
    .ed-peek::before { content: ""; width: 8px; height: 8px; border: solid var(--scan); border-width: 2px 2px 0 0; transform: translateY(2px) rotate(-45deg); }
    .ed-tuck:not(.ed-open) .ed-peek { opacity: 1; visibility: visible; transform: translate(-50%, 0); transition-delay: .06s, .06s, 0s; }
    .ed-tuck .ed-top { display: none; }
  }
  @media (max-width: 720px) and (prefers-reduced-motion: reduce) { .ed-tabs, .ed-nav, .jump, .ed-peek, .ed-tuck .ed-tabs { transition: none; } }
  .ed-top.on { opacity: 1; transform: none; pointer-events: auto; }
  .ed-top:hover { border-color: var(--scan); }
  .ed-top:focus-visible { outline: 2px solid var(--scan); outline-offset: 2px; }
  @media (max-width: 720px) { .ed-top { bottom: calc(76px + env(safe-area-inset-bottom)); right: auto; left: 12px; } }
  @media (prefers-reduced-motion: reduce) { .ed-top { transition: none; } }
  @media (max-width: 720px) and (prefers-reduced-motion: reduce) { .ed-sheet, .ed-scrim { transition: none; } }`;
  head.appendChild(st);

  const cur = links.find((l) => l[0] === here);
  if (!tabsOnly) {
  const nav = document.createElement('nav');
  nav.className = 'ed-nav';
  nav.setAttribute('aria-label', en ? 'Main pages' : '主要頁面');
  nav.innerHTML = `<div class="ed-nav-in"><a class="brand" href="index.html">Earth Diff</a><div class="pgs">${links.map(([h, l]) =>
    `<a class="pg" href="${h}"${h === here ? ' aria-current="page"' : ''}>${L(l)}</a>`).join('')}</div>${cur ? `<span class="here">${L(cur[1])}</span>` : ''}<button type="button" class="ed-find" aria-label="${en ? 'Search' : '搜尋'} ${/Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl'} K" aria-keyshortcuts="Control+K Meta+K">${svg('search')}<span class="lbl">${en ? 'Search' : '搜尋'}</span> <kbd>${/Mac|iP/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button><button type="button" class="ed-theme"></button><button type="button" class="ed-lang" lang="${en ? 'zh-Hant' : 'en'}">${en ? '中文' : 'EN'}</button></div>`;
  document.body.prepend(nav);
  const box = nav.querySelector('.pgs'), curA = nav.querySelector('.pg[aria-current]');
  if (curA && curA.offsetParent && box.scrollWidth > box.clientWidth) box.scrollLeft = curA.offsetLeft - box.offsetLeft - box.clientWidth / 2 + curA.offsetWidth / 2;
  }

  const bar = document.createElement('nav');
  bar.className = 'ed-tabs';
  const label = (el, zh, e) => { el.dataset.zhAria = zh; el.dataset.enAria = e; el.setAttribute('aria-label', en ? e : zh); };
  label(bar, '快速切換', 'Quick switch');
  bar.innerHTML = tabs.map(([h, l, k]) => `<a href="${h}"${h === here ? ' aria-current="page"' : ''}>${svg(k)}<span ${D(l)}>${L(l)}</span></a>`).join('')
    + `<button type="button" aria-expanded="false" aria-controls="edSheet"${!inTabs ? ' aria-current="page"' : ''}>${svg('more')}<span ${D('更多')}>${L('更多')}</span></button>`;
  const scrim = document.createElement('div'); scrim.className = 'ed-scrim';
  const sheet = document.createElement('div'); sheet.className = 'ed-sheet'; sheet.id = 'edSheet';
  sheet.setAttribute('role', 'dialog'); label(sheet, '所有功能', 'All pages');
  sheet.innerHTML = `<div class="ed-row"><button type="button" class="ed-find-sheet" ${D('搜尋', 'Search')}>${en ? 'Search' : '搜尋'}</button><button type="button" class="ed-lang" lang="${en ? 'zh-Hant' : 'en'}" ${D('English', '中文')}>${en ? '中文' : 'English'}</button><button type="button" class="ed-theme-sheet"></button></div><div></div>`;
  const fillSheet = cards(sheet.lastElementChild, ['find', 'hazard', 'weekly', 'rank', 'agri', 'town', 'custom', 'alerts', 'verify', 'hk']);
  document.body.append(bar, scrim, sheet);
  const btn = bar.querySelector('button');
  const setOpen = (on) => {
    document.documentElement.classList.toggle('ed-open', on);
    btn.setAttribute('aria-expanded', String(on));
    sheet.inert = !on;
    if (on) { fillSheet(); sheet.querySelector('button, a')?.focus({ preventScroll: true }); }
  };
  sheet.inert = true;
  btn.onclick = () => setOpen(!document.documentElement.classList.contains('ed-open'));
  scrim.onclick = () => setOpen(false);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  // Swipe the sheet down to close it.
  let y0 = null;
  sheet.addEventListener('touchstart', (e) => { y0 = sheet.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  sheet.addEventListener('touchend', (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 60) setOpen(false); y0 = null; }, { passive: true });

  // English visitors: sub-pages are still Chinese only, so say so plainly and offer the browser's translation.
  let hideNote = false;
  try { hideNote = sessionStorage.getItem('ed-en-note') === '1'; } catch (e) { /* storage blocked */ }
  const main = document.querySelector('main');
  if (en && !tabsOnly && main && !hideNote && !document.querySelector('meta[name="en-ready"]')) {
    const note = document.createElement('div');
    note.className = 'card'; note.lang = 'en';
    note.style.cssText = 'margin:0 0 16px;font-size:14px;display:flex;gap:10px;align-items:flex-start';
    note.innerHTML = '<span style="flex:1">This page is only in Traditional Chinese for now. Your browser can translate it: in Chrome, right-click and choose <b>Translate</b>; in Safari, tap <b>aA</b> then <b>Translate</b>. The <a href="index.html">map</a> is fully in English.</span>'
      + '<button type="button" class="btn ghost" style="padding:6px 10px;font-size:13px">OK</button>';
    note.querySelector('button').onclick = () => { note.remove(); try { sessionStorage.setItem('ed-en-note', '1'); } catch (e) { /* ignore */ } };
    main.prepend(note);
  }

  // Command palette (palette.js), loaded on first use.
  const openPalette = () => {
    setOpen(false);
    if (window.EDPalette) return window.EDPalette.open();
    const sc = document.createElement('script');
    sc.src = 'palette.js?v=3';
    sc.onload = () => window.EDPalette?.open();
    document.head.appendChild(sc);
  };
  document.querySelectorAll('.ed-find, .ed-find-sheet, [data-palette]').forEach((b) => { b.onclick = openPalette; });
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey) && !e.altKey) { e.preventDefault(); openPalette(); }
    else if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) { e.preventDefault(); openPalette(); }
  });
  window.EDOpenPalette = openPalette;

  // Day / night / follow system.
  const TH = { light: ['淺色', 'Light', 'sun'], dark: ['深色', 'Dark', 'moon'], system: ['跟隨系統', 'System', 'auto'] };
  const paintTheme = () => {
    const m = window.EDTheme ? window.EDTheme.mode() : 'system', [zh, e, ic] = TH[m];
    const next = en ? 'tap to switch' : '點一下切換';
    document.querySelectorAll('.ed-theme').forEach((b) => { b.innerHTML = svg(ic); b.setAttribute('aria-label', en ? `Theme: ${e} (${next})` : `配色：${zh}（${next}）`); b.title = en ? `Theme: ${e}` : `配色：${zh}`; });
    document.querySelectorAll('.ed-theme-sheet').forEach((b) => { b.textContent = en ? `${e} theme` : `配色：${zh}`; });
  };
  document.querySelectorAll('.ed-theme, .ed-theme-sheet').forEach((b) => { b.onclick = () => { window.EDTheme?.cycle(); paintTheme(); }; });
  addEventListener('ed-theme', paintTheme);
  addEventListener('ed-lang', () => {
    en = document.documentElement.lang === 'en';
    sheet.querySelector('.ed-lang').lang = en ? 'zh-Hant' : 'en';
    paintTheme();
  });
  paintTheme();

  // Offline notice: pages already visited still open from the cache, but new data cannot load.
  const off = document.createElement('div');
  off.setAttribute('role', 'status');
  off.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:3100;background:#7c2d12;color:#fff;font:500 13.5px/1.3 system-ui,"Noto Sans TC",sans-serif;padding:8px 14px;border-radius:999px;box-shadow:0 6px 18px rgba(0,0,0,.3);display:none;max-width:92vw;text-align:center';
  [off.dataset.zh, off.dataset.en] = ['目前離線。看過的頁面仍可開啟，新資料要等恢復連線後才會載入。', 'You are offline. Pages you opened before still work; new data will load when you are back online.'];
  off.textContent = en ? off.dataset.en : off.dataset.zh;
  document.body.appendChild(off);
  const net = () => { off.style.display = navigator.onLine ? 'none' : 'block'; };
  addEventListener('online', net); addEventListener('offline', net); net();

  // Source notice. Copernicus asks for it wherever modified Sentinel data is shown, and every page here
  // shows Sentinel-derived images or numbers; pages that already carry it (the map, the licence page) are skipped.
  if (!/Copernicus Sentinel data/.test(document.body.textContent)) {
    const f = document.createElement('footer');
    f.className = 'ed-credit';
    f.innerHTML = `Contains modified Copernicus Sentinel data 2017–${new Date().getFullYear()} · ${en ? 'Landsat imagery courtesy of USGS' : 'Landsat 影像由 USGS 提供'} · `
      + `<a href="legal.html">${en ? 'Copyright, licences and privacy' : '版權、授權與隱私'}</a>`;
    const main = document.querySelector('main');
    if (main) main.after(f); else document.body.append(f);
  }

  // Phones: the bars leave while you read down and return when you scroll up, reach an end, or tap the button left behind.
  {
    const root = document.documentElement, peek = document.createElement('button'), small = matchMedia('(max-width: 720px)');
    const word = (zh, e) => { peek.dataset.zh = zh; peek.dataset.en = e; peek.textContent = root.lang === 'en' ? e : zh; };
    peek.type = 'button'; peek.className = 'ed-peek'; word('選單', 'Menu'); document.body.append(peek);
    let last = scrollY, turn = scrollY, told = false; try { told = !!localStorage.getItem('earth-diff-peek'); } catch (e) { /* storage blocked */ }
    const tuck = (on) => {
      if (on === root.classList.contains('ed-tuck')) return;
      root.classList.toggle('ed-tuck', on); turn = scrollY;
      if (on && !told) { // the first time, say where the menu went
        told = true; try { localStorage.setItem('earth-diff-peek', '1'); } catch (e) { /* storage blocked */ }
        word('選單收在這裡，往上滑也會出現', 'Menu is here, or scroll up'); setTimeout(() => word('選單', 'Menu'), 6000);
      }
    };
    addEventListener('scroll', () => {
      const y = Math.max(0, scrollY); if (!small.matches || root.classList.contains('ed-open')) return;
      if ((y > last) !== (last > turn)) turn = last; // changed direction
      if (y < 90 || y + innerHeight > root.scrollHeight - 60) tuck(false); else if (y - turn > 48) tuck(true); else if (turn - y > 20) tuck(false);
      last = y;
    }, { passive: true });
    peek.onclick = () => { tuck(false); turn = last = scrollY; bar.querySelector('a, button')?.focus({ preventScroll: true }); };
    document.addEventListener('focusin', (e) => { if (e.target.closest?.('.ed-nav, .ed-tabs')) tuck(false); });
    small.addEventListener('change', () => tuck(false));
  }

  // Back to top on long pages.
  if (!tabsOnly) {
    const top = document.createElement('button');
    top.type = 'button'; top.className = 'ed-top';
    top.setAttribute('aria-label', en ? 'Back to top' : '回到頂端');
    top.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    top.tabIndex = -1;
    document.body.appendChild(top);
    let shown = false;
    const tick = () => { const on = scrollY > innerHeight * 1.5; if (on !== shown) { shown = on; top.classList.toggle('on', on); top.tabIndex = on ? 0 : -1; } };
    addEventListener('scroll', tick, { passive: true });
    top.onclick = () => { scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); document.querySelector('main h1, h1')?.focus?.({ preventScroll: true }); };
  }

  document.querySelectorAll('.ed-lang').forEach((b) => { b.onclick = () => {
    try { localStorage.setItem('earth-diff-lang', en ? 'zh' : 'en'); } catch (e) { /* storage blocked */ }
    location.reload();
  }; });

  // Tapping the tab of the page you are on goes back to its top instead of reloading it (which would drop an open result).
  document.querySelector('.ed-tabs')?.addEventListener('click', (e) => {
    const a = e.target.closest('a[aria-current="page"]');
    if (!a || e.metaKey || e.ctrlKey || new URL(a.href).pathname.replace(/index\.html$/, '') !== location.pathname.replace(/index\.html$/, '')) return;
    e.preventDefault();
    scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });

  // Before/after pictures: drag from anywhere on the picture. The range input stays for the keyboard and screen readers;
  // on its own it only moves on iPhone when the finger starts exactly on its hidden thumb.
  const slide = (box, e) => {
    const input = box.querySelector('input[type=range]'), r = box.getBoundingClientRect();
    input.step = '0.1';
    input.value = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  let held = null;
  document.addEventListener('pointerdown', (e) => {
    const box = e.button === 0 && e.target.closest?.('.ba');
    if (!box || !box.querySelector('input[type=range]')) return;
    // A finger may be about to scroll the page: the line follows only once it moves sideways, or on a plain tap.
    held = { box, x: e.clientX, y: e.clientY, on: e.pointerType === 'mouse' };
    box.setPointerCapture(e.pointerId);
    if (held.on) slide(box, e);
  });
  document.addEventListener('pointermove', (e) => {
    if (!held) return;
    const dx = Math.abs(e.clientX - held.x), dy = Math.abs(e.clientY - held.y);
    if (!held.on && dx > 5 && dx > dy) held.on = true;
    if (held.on) slide(held.box, e);
  });
  document.addEventListener('pointerup', (e) => {
    if (!held) return;
    const { box, x, y, on } = held; held = null;
    if (on || Math.hypot(e.clientX - x, e.clientY - y) < 8) slide(box, e);
    box.querySelector('input[type=range]').step = '1'; // arrow keys move a whole step
  });
  document.addEventListener('pointercancel', () => { held = null; }); // the page took the gesture for scrolling

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
