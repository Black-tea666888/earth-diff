// Language switch: Traditional Chinese (default) or English.
// Static text lives in index.html as data-en / data-en-<attr> attributes; the
// original Chinese is kept in data-zh so either language can be restored.
// Dynamic strings in app.js call t(zh, en).

const KEY = 'earth-diff-lang';

function initialLang() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'en' || saved === 'zh') return saved;
  } catch { /* storage may be blocked */ }
  return 'zh';
}

export let lang = initialLang();

export const t = (zh, en) => (lang === 'en' ? en : zh);

// Attribute pairs: [English source attribute, attribute to set, Chinese backup key]
const ATTR_PAIRS = [
  ['data-en-placeholder', 'placeholder', 'zhPlaceholder'],
  ['data-en-aria', 'aria-label', 'zhAria'],
];

export function applyStatic(root = document) {
  document.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant';
  root.querySelectorAll('[data-en]').forEach((el) => {
    if (el.dataset.zh === undefined) el.dataset.zh = el.textContent;
    el.textContent = lang === 'en' ? el.dataset.en : el.dataset.zh;
  });
  for (const [enAttr, target, zhKey] of ATTR_PAIRS) {
    root.querySelectorAll(`[${enAttr}]`).forEach((el) => {
      if (el.dataset[zhKey] === undefined) el.dataset[zhKey] = el.getAttribute(target) || '';
      el.setAttribute(target, lang === 'en' ? el.getAttribute(enAttr) : el.dataset[zhKey]);
    });
  }
  const title = document.querySelector('meta[name="en-title"]');
  if (title) {
    if (title.dataset.zh === undefined) title.dataset.zh = document.title;
    document.title = lang === 'en' ? title.content : title.dataset.zh;
  }
  const btn = document.getElementById('langBtn');
  if (btn) btn.textContent = lang === 'en' ? '中文' : 'English';
}

export function setLang(next) {
  lang = next === 'en' ? 'en' : 'zh';
  try { localStorage.setItem(KEY, lang); } catch { /* ignore */ }
  applyStatic();
}
