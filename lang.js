// A weak connection: the site's own data is asked for three times before giving up. If it still fails, a bar at the
// bottom offers another try, and the page loads again by itself when the connection returns.
(function () {
  const real = window.fetch; if (!real) return;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let bar = null;
  const say = () => {
    if (bar) return;
    const en = document.documentElement.lang === 'en';
    bar = document.createElement('div'); bar.className = 'ed-retry'; bar.setAttribute('role', 'alert');
    bar.innerHTML = `<style>.ed-retry { position: fixed; z-index: 1002; left: 12px; right: 12px; bottom: calc(72px + env(safe-area-inset-bottom)); margin: 0 auto; width: fit-content; max-width: calc(100% - 24px); box-sizing: border-box; display: flex; align-items: center; gap: 12px; padding: 10px 10px 10px 16px; border-radius: 16px; background: #fff; color: #10212c; font: 500 15px/1.4 system-ui, sans-serif; box-shadow: 0 10px 34px #0008; } .ed-retry button { flex: none; min-height: 44px; padding: 0 16px; border: 0; border-radius: 12px; background: #0b5c8a; color: #fff; font: inherit; font-weight: 700; cursor: pointer; } .ed-retry button:focus-visible { outline: 3px solid #7cc4ff; outline-offset: 2px; }</style><span></span><button type="button"></button>`;
    bar.querySelector('span').textContent = en ? 'Some data did not load. Check your connection.' : '有些資料沒載入，請檢查網路。';
    const b = bar.querySelector('button'); b.textContent = en ? 'Try again' : '再試一次'; b.onclick = () => location.reload();
    const put = () => document.body.append(bar); if (document.body) put(); else addEventListener('DOMContentLoaded', put);
    addEventListener('online', () => location.reload());
  };
  window.fetch = async function (input, init) {
    const own = typeof input === 'string' && /^(\.\/)?data\//.test(input) && (!init || !init.method || init.method === 'GET');
    if (!own) return real.call(window, input, init);
    for (const pause of [700, 1800, 0]) {
      try { const r = await real.call(window, input, init); if (r.status < 500 || !pause) return r; }
      catch (e) { if (e && e.name === 'AbortError') throw e; if (!pause) { say(); throw e; } }
      await wait(pause);
    }
  };
})();

// Language for the sub-pages: same choice as the map (localStorage "earth-diff-lang").
// T(zh, en) picks a string; static text uses data-en / data-en-placeholder / data-en-aria, applied on load.
(function () {
  let en = false;
  try { en = localStorage.getItem('earth-diff-lang') === 'en'; } catch (e) { /* storage blocked */ }
  window.EN = en;
  window.T = (zh, en2) => (en ? en2 : zh);
  if (!en) return;
  document.documentElement.lang = 'en';
  // The Chinese original is kept in data-zh… so the map page (i18n.js) can switch back without reloading.
  const ATTRS = [['enPlaceholder', 'placeholder', 'zhPlaceholder'], ['enAria', 'aria-label', 'zhAria']];
  const SEL = '[data-en],[data-en-placeholder],[data-en-aria],[data-en-html]';
  const one = (el) => {
    const d = el.dataset;
    if (d.en !== undefined && el.textContent !== d.en) { if (d.zh === undefined) d.zh = el.textContent; el.textContent = d.en; }
    for (const [from, attr, zh] of ATTRS) if (d[from] !== undefined) { if (d[zh] === undefined) d[zh] = el.getAttribute(attr) || ''; el.setAttribute(attr, d[from]); }
    if (d.enHtml !== undefined) el.innerHTML = d.enHtml;
  };
  const apply = (root) => root.querySelectorAll(SEL).forEach(one);
  // While the page is still loading, translate each part as it arrives, before it is painted:
  // no flash of Chinese, and nothing moves when the longer English text replaces it.
  if (document.readyState === 'loading') {
    const mo = new MutationObserver((list) => {
      for (const m of list) {
        const at = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        const el = at && at.closest(SEL);
        if (el) one(el);
        m.addedNodes.forEach((n) => { if (n.nodeType === 1 && n.isConnected) { if (n.matches(SEL)) one(n); apply(n); } });
      }
      mo.takeRecords(); // our own changes
    });
    mo.observe(document, { childList: true, subtree: true, characterData: true });
    document.addEventListener('DOMContentLoaded', () => mo.disconnect());
  }
  const t = document.querySelector('meta[name="en-title"]');
  if (t) { t.dataset.zh = document.title; document.title = t.content; }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => apply(document));
  else apply(document);
  window.applyEN = apply;
})();
