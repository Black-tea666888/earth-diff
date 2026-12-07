// Shared top navigation for the sub-pages, plus the brand fonts.
(function () {
  const here = location.pathname.split('/').pop() || 'index.html';
  const links = [
    ['find.html', '查我家'],
    ['town.html', '鄉鎮報告'],
    ['rank.html', '全台排行'],
    ['weekly.html', '本週變化'],
    ['hazard.html', '土石流'],
    ['alerts.html', '災害初篩'],
    ['verify.html', '驗證案例'],
  ];
  const head = document.head;
  if (!document.querySelector('link[href*="fonts.googleapis"]')) {
    head.insertAdjacentHTML('beforeend', '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
      + '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,500..800&family=Noto+Sans+TC:wght@400;500;700&display=swap">');
  }
  const st = document.createElement('style');
  st.textContent = `
  .ed-nav { position: sticky; top: 0; z-index: 50; background: color-mix(in srgb, var(--paper, #10212c) 88%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); border-bottom: 1px solid var(--rule, #25404f); }
  .ed-nav-in { max-width: 980px; margin: 0 auto; display: flex; align-items: center; gap: 2px; padding: 0 12px; overflow-x: auto; scrollbar-width: none; }
  .ed-nav-in::-webkit-scrollbar { display: none; }
  .ed-nav a { color: var(--ink-2, #8ea6b4); text-decoration: none; font: 500 14px/1 var(--sans, system-ui); padding: 15px 10px 13px; white-space: nowrap; border-bottom: 2px solid transparent; }
  .ed-nav a.brand { color: var(--ink, #e3ecf0); font: 800 17px/1 var(--wide, system-ui); font-stretch: 112%; margin-right: 10px; padding-left: 0; letter-spacing: .01em; }
  .ed-nav a[aria-current="page"] { color: var(--ink, #e3ecf0); border-bottom-color: var(--scan, #7cc4ff); }
  .ed-nav a:hover { color: var(--ink, #e3ecf0); }
  .ed-nav a:focus-visible { outline: 2px solid var(--scan, #7cc4ff); outline-offset: -2px; }
  h1 { font-family: var(--wide, inherit); }`;
  head.appendChild(st);
  const nav = document.createElement('nav');
  nav.className = 'ed-nav';
  nav.setAttribute('aria-label', '主要頁面');
  nav.innerHTML = `<div class="ed-nav-in"><a class="brand" href="index.html">Earth Diff</a>${links.map(([h, l]) =>
    `<a href="${h}"${h === here ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</div>`;
  document.body.prepend(nav);
  // Bring the current page's link into view only when it is off-screen, so the brand stays visible otherwise.
  const cur = nav.querySelector('[aria-current]'), box = nav.firstElementChild;
  if (cur && cur.offsetLeft + cur.offsetWidth > box.clientWidth) box.scrollLeft = cur.offsetLeft - box.clientWidth / 2 + cur.offsetWidth / 2;
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
