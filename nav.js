// Shared top navigation for the sub-pages (find, rank, weekly, alerts, town).
(function () {
  const here = location.pathname.split('/').pop() || 'index.html';
  const links = [
    ['index.html', '地圖'],
    ['find.html', '查我家'],
    ['rank.html', '全台排行'],
    ['weekly.html', '本週變化'],
    ['hazard.html', '土石流'],
    ['alerts.html', '災害初篩'],
    ['verify.html', '驗證案例'],
  ];
  const css = `
  .ed-nav { position: sticky; top: 0; z-index: 50; background: rgba(21,32,43,.94); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); }
  .ed-nav-in { max-width: 960px; margin: 0 auto; display: flex; align-items: center; gap: 4px; padding: 0 12px; overflow-x: auto; scrollbar-width: none; }
  .ed-nav-in::-webkit-scrollbar { display: none; }
  .ed-nav a { color: #c9d6e2; text-decoration: none; font: 500 14px/1 system-ui, "Noto Sans TC", sans-serif; padding: 14px 10px; white-space: nowrap; border-bottom: 2px solid transparent; }
  .ed-nav a.brand { color: #fff; font-weight: 700; margin-right: 8px; padding-left: 0; }
  .ed-nav a[aria-current="page"] { color: #fff; border-bottom-color: #7cc4ff; }
  .ed-nav a:hover { color: #fff; }
  .ed-nav a:focus-visible { outline: 2px solid #7cc4ff; outline-offset: -2px; }`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);
  const nav = document.createElement('nav');
  nav.className = 'ed-nav';
  nav.setAttribute('aria-label', '主要頁面');
  nav.innerHTML = `<div class="ed-nav-in"><a class="brand" href="index.html">Earth Diff</a>${links.slice(1).map(([h, l]) =>
    `<a href="${h}"${h === here ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</div>`;
  document.body.prepend(nav);
})();
