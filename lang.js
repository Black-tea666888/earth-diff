// Language for the sub-pages: same choice as the map (localStorage "earth-diff-lang").
// T(zh, en) picks a string; static text uses data-en / data-en-placeholder / data-en-aria, applied on load.
(function () {
  let en = false;
  try { en = localStorage.getItem('earth-diff-lang') === 'en'; } catch (e) { /* storage blocked */ }
  window.EN = en;
  window.T = (zh, en2) => (en ? en2 : zh);
  if (!en) return;
  document.documentElement.lang = 'en';
  const apply = (root) => {
    root.querySelectorAll('[data-en]').forEach((el) => { el.textContent = el.dataset.en; });
    root.querySelectorAll('[data-en-placeholder]').forEach((el) => { el.placeholder = el.dataset.enPlaceholder; });
    root.querySelectorAll('[data-en-aria]').forEach((el) => { el.setAttribute('aria-label', el.dataset.enAria); });
    root.querySelectorAll('[data-en-html]').forEach((el) => { el.innerHTML = el.dataset.enHtml; });
  };
  const t = document.querySelector('meta[name="en-title"]');
  if (t) document.title = t.content;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => apply(document));
  else apply(document);
  window.applyEN = apply;
})();
