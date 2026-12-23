// Interaction feedback across the page: press ripples, magnetic primary buttons,
// a light 3D tilt on cards, and a reading-progress line. Skipped for reduced motion.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;

const PRESS = 'button, .preset, .cat, .isle, .ptabs button, .place-open, .rank-list button, .town-list button, .splash-go, .hero-btn';
const MAGNET = '.splash-go, .hero-btn, #enterBtn, #tourPlay, #surprise, .tour-bar > button';
const TILT = '.region-demo, .mix-tile button';

if (!reduce) {
  // Press ripple: a ring of light from the finger or pointer.
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest?.(PRESS);
    if (!b || b.disabled) return;
    const r = b.getBoundingClientRect();
    // Buttons that are already placed (the × on the intro) must keep their place: making them relative threw them down the page mid-tap.
    if (!b.classList.contains('fx-rel') && getComputedStyle(b).position === 'static') b.classList.add('fx-rel');
    b.classList.add('fx-host');
    const s = document.createElement('span');
    s.className = 'fx-ripple';
    const size = Math.max(r.width, r.height) * 2;
    s.style.width = s.style.height = `${size}px`;
    s.style.left = `${e.clientX - r.left - size / 2}px`;
    s.style.top = `${e.clientY - r.top - size / 2}px`;
    b.append(s);
    s.addEventListener('animationend', () => s.remove());
  }, { passive: true });
}

if (!reduce && fine) {
  // Magnetic: primary buttons lean a few pixels toward the pointer.
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest?.(MAGNET);
    document.querySelectorAll('.fx-magnet').forEach((m) => { if (m !== el) { m.style.translate = ''; m.classList.remove('fx-magnet'); } });
    if (!el || el.disabled) return;
    el.classList.add('fx-magnet');
    const r = el.getBoundingClientRect();
    const dx = (e.clientX - (r.left + r.width / 2)) / r.width, dy = (e.clientY - (r.top + r.height / 2)) / r.height;
    el.style.translate = `${(dx * 6).toFixed(1)}px ${(dy * 4).toFixed(1)}px`;
  }, { passive: true });
  document.addEventListener('pointerleave', () => document.querySelectorAll('.fx-magnet').forEach((m) => { m.style.translate = ''; m.classList.remove('fx-magnet'); }), true);

  // Tilt: cards turn slightly toward the pointer.
  document.addEventListener('pointermove', (e) => {
    const c = e.target.closest?.(TILT);
    document.querySelectorAll('.fx-tilt').forEach((t) => { if (t !== c) { t.style.transform = ''; t.classList.remove('fx-tilt'); } });
    if (!c) return;
    c.classList.add('fx-tilt');
    const r = c.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    c.style.transform = `perspective(700px) rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 8).toFixed(2)}deg)`;
  }, { passive: true });
}

// Reading progress: a thin line along the top that fills as the page scrolls.
const bar = document.createElement('div');
bar.id = 'fxProgress';
document.body.append(bar);
const progress = () => {
  const max = document.documentElement.scrollHeight - innerHeight;
  bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
};
addEventListener('scroll', progress, { passive: true });
addEventListener('resize', progress);
progress();
