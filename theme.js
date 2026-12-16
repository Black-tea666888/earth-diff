// Day/night: follows the system unless the visitor picks one (localStorage "earth-diff-theme" = light | dark).
// Loaded first in <head> so the page never flashes the wrong colours.
(function () {
  const KEY = 'earth-diff-theme', mq = matchMedia('(prefers-color-scheme: light)');
  let pick = null;
  try { pick = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
  const root = document.documentElement;
  const apply = () => { if (pick === 'light' || pick === 'dark') root.dataset.theme = pick; else delete root.dataset.theme; };
  apply();
  const isLight = () => (pick ? pick === 'light' : mq.matches);
  const fire = () => {
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = isLight() ? '#eaf0ef' : '#0c1923';
    dispatchEvent(new CustomEvent('ed-theme', { detail: { light: isLight() } }));
  };
  mq.addEventListener('change', () => { if (!pick) fire(); });
  window.EDTheme = {
    isLight,
    mode: () => pick || 'system',
    set(mode) {
      pick = mode === 'light' || mode === 'dark' ? mode : null;
      try { pick ? localStorage.setItem(KEY, pick) : localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
      apply(); fire();
    },
    // One tap shows the other look; the next tap goes back to following the system.
    cycle() { this.set(pick ? null : (mq.matches ? 'dark' : 'light')); },
  };
  if (pick) document.addEventListener('DOMContentLoaded', fire);
})();
