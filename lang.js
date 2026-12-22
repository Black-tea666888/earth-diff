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
