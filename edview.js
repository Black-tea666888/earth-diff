// Two shared views for the sub-pages (window.EDView):
//   map(el, opts)    – SVG choropleth from data/shapes-*.json: hover or tap shows the value, arrow keys walk the ranking
//   slider(el, opts) – before/after satellite slider with the change classes drawn on top
(function () {
  const T = window.T || ((zh) => zh);
  const esc = window.ED.esc, METRICS = window.ED.METRICS;
  const css = `
  .evm { position: relative; }
  .evm svg { display: block; width: 100%; height: auto; max-height: var(--evm-h, 70vh); margin: 0 auto; touch-action: manipulation; }
  .evm path { stroke: var(--ground); stroke-width: 1; vector-effect: non-scaling-stroke; cursor: pointer; transition: fill-opacity .25s, fill .25s, opacity .2s; }
  .evm path.dim { opacity: .18; }
  .evm path.none { fill: var(--track); cursor: default; }
  .evm .cur { fill: none; stroke: var(--ink); stroke-width: 2.5; pointer-events: none; }
  .evm-tip { position: absolute; z-index: 5; pointer-events: none; background: var(--ink); color: var(--ground); border-radius: 9px; padding: 6px 10px; font-size: 13px; line-height: 1.35; white-space: nowrap; transform: translate(-50%, calc(-100% - 12px)); box-shadow: 0 6px 18px rgba(0,0,0,.3); }
  .evm-tip b { display: block; font-size: 14px; }
  .evm-leg { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--ink-2); margin-top: 8px; font-variant-numeric: tabular-nums; }
  .evm-leg i { flex: 0 1 180px; height: 10px; border-radius: 5px; border: 1px solid var(--rule); }
  @media (prefers-reduced-motion: reduce) { .evm path { transition: none; } }`;
  let styled = false;
  const style = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = css; document.head.append(s); };

  // opts: shapes {w,h,shapes}, name(c), onPick(c)
  function map(el, { shapes, name, onPick, aria }) {
    style();
    el.classList.add('evm');
    const codes = Object.keys(shapes.shapes);
    el.innerHTML = `<svg viewBox="-4 -4 ${shapes.w + 8} ${shapes.h + 8}" role="img" aria-label="${esc(aria || '')}"><g>${codes.map((c) => `<path data-c="${c}" d="${shapes.shapes[c][0]}"/>`).join('')}</g><path class="cur" d=""/></svg><div class="evm-tip" hidden></div><div class="evm-leg"></div>`;
    const svg = el.querySelector('svg'), tip = el.querySelector('.evm-tip'), cur = el.querySelector('.cur'), leg = el.querySelector('.evm-leg');
    const paths = new Map([...svg.querySelectorAll('path[data-c]')].map((p) => [p.dataset.c, p]));
    let st = null;
    const showTip = (c, x, y) => {
      if (!st || !paths.has(c)) { tip.hidden = true; return; }
      const v = st.value(c);
      tip.innerHTML = `<b>${esc(name(c))}</b>${v == null ? T('沒有資料', 'No data') : esc(st.fmt(v))}`;
      tip.hidden = false;
      const half = tip.offsetWidth / 2 + 4;
      tip.style.left = `${Math.min(el.clientWidth - half, Math.max(half, x))}px`;
      tip.style.top = `${Math.max(tip.offsetHeight + 12, y)}px`;
    };
    svg.addEventListener('pointermove', (e) => {
      const p = e.target.closest('path[data-c]');
      if (!p) { tip.hidden = true; return; }
      const r = el.getBoundingClientRect();
      showTip(p.dataset.c, e.clientX - r.left, e.clientY - r.top);
    });
    svg.addEventListener('pointerleave', () => { tip.hidden = true; });
    svg.addEventListener('click', (e) => { const p = e.target.closest('path[data-c]'); if (p && st?.value(p.dataset.c) != null) onPick?.(p.dataset.c); });
    return {
      // metric colouring: strength follows the square root, topped out at the 97th percentile so one giant does not flatten the rest
      paint({ value, fmt, color, neg = '#b45309', diverging = false, only = null }) {
        st = { value, fmt };
        const vals = codes.map(value).filter((v) => v != null).map(Math.abs).sort((a, b) => a - b);
        const top = vals[Math.floor((vals.length - 1) * (vals.length > 40 ? 0.97 : 1))] || 1;
        for (const [c, p] of paths) {
          const v = value(c);
          p.classList.toggle('none', v == null);
          p.classList.toggle('dim', !!only && !only(c));
          if (v == null) { p.style.fill = ''; p.style.fillOpacity = ''; continue; }
          p.style.fill = diverging && v < 0 ? neg : color;
          p.style.fillOpacity = (0.07 + 0.93 * Math.sqrt(Math.min(1, Math.abs(v) / top))).toFixed(3);
        }
        const mix = (c, a) => `color-mix(in srgb, ${c} ${a}%, transparent)`;
        leg.innerHTML = diverging
          ? `<span>${esc(fmt(-top))}</span><i style="background:linear-gradient(90deg,${neg},${mix(neg, 7)} 50%,${mix(color, 7)} 50%,${color})"></i><span>${esc(fmt(top))}</span>`
          : `<span>0</span><i style="background:linear-gradient(90deg,${mix(color, 7)},${mix(color, 73)} 50%,${color})"></i><span>${esc(fmt(top))}${vals.length > 40 ? T(' 以上', ' or more') : ''}</span>`;
      },
      // Zoom to some codes (a county), or back out with null.
      focus(list) {
        let box = [-4, -4, shapes.w + 8, shapes.h + 8];
        const bs = (list || []).map((c) => paths.get(String(c))?.getBBox()).filter((b) => b && b.width);
        if (bs.length) {
          const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y)), x1 = Math.max(...bs.map((b) => b.x + b.width)), y1 = Math.max(...bs.map((b) => b.y + b.height));
          let w = x1 - x0, h = y1 - y0; const ar = (shapes.w + 8) / (shapes.h + 8), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
          w = Math.max(w * 1.15, h * 1.15 * ar); h = w / ar; box = [cx - w / 2, cy - h / 2, w, h];
        }
        const from = svg.getAttribute('viewBox').split(' ').map(Number), t0 = performance.now(), quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const id = (this.run = {});
        const step = (t) => { if (this.run !== id) return; const k = quick ? 1 : Math.min(1, (t - t0) / 380), e = 1 - (1 - k) ** 3; svg.setAttribute('viewBox', box.map((v, i) => (from[i] + (v - from[i]) * e).toFixed(1)).join(' ')); if (k < 1) requestAnimationFrame(step); };
        requestAnimationFrame(step);
      },
      select(c) { cur.setAttribute('d', (c != null && shapes.shapes[c]?.[0]) || ''); },
    };
  }

  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  // opts: base ("cache/hk/810100/"), a, b (years), name
  function slider(el, { base, a, b, name }) {
    el.className = 'ba'; el.style.setProperty('--x', '50%');
    el.innerHTML = `<img src="${base}a.jpg" alt="${esc(name)} ${a}"><img class="after" src="${base}b.jpg" alt="${esc(name)} ${b}">
      <canvas class="cls" width="500" height="500" aria-hidden="true"></canvas><span class="lab l">${a}</span><span class="lab r">${b}</span><div class="handle"></div>
      <input type="range" min="0" max="100" value="50" aria-label="${esc(T(`左右拖曳比較 ${a} 和 ${b} 年`, `Drag to compare ${a} and ${b}`))}">`;
    el.querySelector('input').oninput = (e) => el.style.setProperty('--x', `${e.target.value}%`);
    let px = null;
    const load = () => new Promise((res) => {
      if (px) { res(); return; }
      const im = new Image();
      im.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 500; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 500, 500); px = x.getImageData(0, 0, 500, 500).data; res(); };
      im.onerror = () => res();
      im.src = `${base}cls.png`;
    });
    // only: null = every kind of change, or one metric id
    async function changes(on, only = null) {
      if (on) {
        await load();
        if (px) {
          const ctx = el.querySelector('canvas').getContext('2d'), out = ctx.createImageData(500, 500);
          const cols = METRICS.filter((m) => m.i != null).map((m) => (only && only !== m.id ? null : rgb(m.color)));
          for (let i = 0; i < out.data.length; i += 4) { const k = Math.min(5, Math.round(px[i] / 40)), c = k && cols[k - 1]; if (c) { out.data[i] = c[0]; out.data[i + 1] = c[1]; out.data[i + 2] = c[2]; out.data[i + 3] = 235; } }
          ctx.putImageData(out, 0, 0);
        }
      }
      el.classList.toggle('show-cls', on);
    }
    return { changes };
  }
  window.EDView = { map, slider };
})();
