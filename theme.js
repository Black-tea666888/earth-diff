// Day/night: dark unless the visitor picks light (localStorage "earth-diff-theme" = light | dark).
// Loaded first in <head> so the page never flashes the wrong colours.
(function () {
  const KEY = 'earth-diff-theme';
  let pick = null;
  try { pick = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
  const root = document.documentElement;
  if (pick !== 'light') pick = 'dark';
  const apply = () => { root.dataset.theme = pick; };
  apply();
  const isLight = () => pick === 'light';
  const fire = () => {
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = isLight() ? '#eaf0ef' : '#0c1923';
    dispatchEvent(new CustomEvent('ed-theme', { detail: { light: isLight() } }));
  };
  window.EDTheme = {
    isLight,
    mode: () => pick,
    set(mode) {
      pick = mode === 'light' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, pick); } catch (e) { /* ignore */ }
      apply(); fire();
    },
    cycle() { this.set(pick === 'light' ? 'dark' : 'light'); },
  };
  if (pick) document.addEventListener('DOMContentLoaded', fire);
})();
