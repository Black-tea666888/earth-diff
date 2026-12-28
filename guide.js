// The "how to use" button on every 3D view: explains the gestures, and can clear all words and buttons off the picture.
// One button stays behind and says how to bring them back.
const CSS = `.gd-b { position: absolute; left: 10px; bottom: 10px; z-index: 5; min-height: 40px; min-width: 40px; padding: 0 14px; border-radius: 20px; border: 1px solid #ffffff2e; background: #04141ad9; color: #eaf6f3; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; } .gd-b:hover { background: #0c2c35; }
.gd-b:focus-visible, .gd button:focus-visible { outline: 2px solid #5eead4; outline-offset: 2px; }
.gd { position: absolute; left: 10px; bottom: 58px; z-index: 6; width: min(290px, calc(100% - 20px)); max-height: calc(100% - 68px); overflow-y: auto; box-sizing: border-box; padding: 14px 16px; border-radius: 16px; background: #06181ff5; border: 1px solid #ffffff2e; color: #eaf6f3; box-shadow: 0 14px 40px #0009; } .gd[hidden] { display: none; }
.gd dl { margin: 0 0 12px; display: grid; grid-template-columns: auto 1fr; gap: 9px 14px; font-size: 14px; line-height: 1.45; } .gd dt { font-weight: 700; white-space: nowrap; } .gd dd { margin: 0; color: #c3d8d5; }
.gd button { position: sticky; bottom: 0; width: 100%; min-height: 44px; border: 0; border-radius: 12px; background: #eaf6f3; color: #0b2229; font: inherit; font-size: 14.5px; font-weight: 700; cursor: pointer; }
.gd-clean .sky-tags, .gd-clean .sky-chips, .gd-clean .sky-flat, .gd-clean .sky-reset, .gd-clean .sky-key, .gd-clean .tr-tags, .gd-clean .tr-top, .gd-clean .tr-bar { display: none !important; }`;
const KEY = 'earth-diff-guide';

// spot: where the button goes; root: what is cleared; rows: [[zh, en], [zh, en]] pairs of gesture and result.
export function addGuide(spot, { root = spot, en = false, rows }) {
  if (!document.getElementById('gd-css')) document.head.insertAdjacentHTML('beforeend', `<style id="gd-css">${CSS}</style>`);
  root.classList.remove('gd-clean');
  const text = (el, zh, e) => { el.dataset.zh = zh; el.dataset.en = e; el.textContent = document.documentElement.lang === 'en' || (en && document.documentElement.lang !== 'zh-Hant') ? e : zh; };
  const b = document.createElement('button'), box = document.createElement('div'), dl = document.createElement('dl'), clear = document.createElement('button');
  b.type = clear.type = 'button'; b.className = 'gd-b'; box.className = 'gd'; box.hidden = true;
  for (const [k, v] of rows) { const dt = document.createElement('dt'), dd = document.createElement('dd'); text(dt, ...k); text(dd, ...v); dl.append(dt, dd); }
  text(clear, '只看圖，收起文字和按鈕', 'Picture only: hide words and buttons');
  box.append(dl, clear);
  let seen = false; try { seen = !!localStorage.getItem(KEY); } catch { /* storage blocked */ }
  const face = () => {
    const clean = root.classList.contains('gd-clean');
    if (clean) text(b, '顯示文字和按鈕', 'Show words and buttons'); else if (!box.hidden) text(b, '關閉說明', 'Close'); else if (seen) text(b, '說明', 'Help'); else text(b, '怎麼操作', 'How to use');
    b.setAttribute('aria-expanded', String(!box.hidden));
  };
  const open = (on) => { box.hidden = !on; if (on && !seen) { seen = true; try { localStorage.setItem(KEY, '1'); } catch { /* storage blocked */ } } face(); };
  b.onclick = () => { if (root.classList.contains('gd-clean')) { root.classList.remove('gd-clean'); face(); } else open(box.hidden); };
  clear.onclick = () => { box.hidden = true; root.classList.add('gd-clean'); face(); b.focus({ preventScroll: true }); };
  spot.addEventListener('pointerdown', (e) => { if (!box.hidden && !box.contains(e.target) && e.target !== b) open(false); });
  spot.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !box.hidden) { e.stopPropagation(); open(false); b.focus({ preventScroll: true }); } });
  face(); spot.append(b, box);
}
const touch = matchMedia('(pointer: coarse)').matches;
export const TURN = touch ? [['左右滑', 'Swipe sideways'], ['轉動', 'Turn it']] : [['拖曳', 'Drag'], ['轉動', 'Turn it']];
export const ZOOM = touch ? [['兩指開合', 'Pinch'], ['放大、縮小', 'Zoom in and out']] : [['Ctrl＋滾輪', 'Ctrl + wheel'], ['放大、縮小', 'Zoom in and out']];
