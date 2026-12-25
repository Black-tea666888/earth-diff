// 3D ground view: the two satellite pictures laid over the real relief, on a block cut out of the land.
// Plain WebGL2 without a library, so it opens quickly on a phone. It draws only when something changes.
//   const v = await createTerrain(host, { heights, a, b, marks, sizeKm, labels, en, reduced });
//   v.setTime(0..1)  how far the later picture has swept in from the west;  v.setMarks(on);  v.setImages({...});  v.dispose()
const VS = `#version 300 es
in vec3 aUvH; in vec3 aNormal; in vec2 aSide; // aSide: x = on a cut face, y = at its bottom
uniform mat4 uMvp; uniform float uScale, uRise, uBase;
out vec2 vUv; out vec3 vN; out float vCut, vDepth, vY;
void main() {
  float y = aUvH.z * uScale * uRise;
  vDepth = aSide.y; vCut = aSide.x; vUv = aUvH.xy; vY = y;
  vN = normalize(vec3(aNormal.x * uRise, aNormal.y, aNormal.z * uRise));
  gl_Position = uMvp * vec4((aUvH.x - .5) * 2., mix(y, uBase, aSide.y), (aUvH.y - .5) * 2., 1.);
}`;
const FS = `#version 300 es
precision highp float;
in vec2 vUv; in vec3 vN; in float vCut, vDepth, vY;
uniform sampler2D uA, uB, uM; uniform float uTime, uMarks, uClock, uScan, uGrid;
out vec4 o;
void main() {
  float edge = uTime * 1.02 - .01, now = step(vUv.x, edge);
  vec3 c = mix(texture(uA, vUv).rgb, texture(uB, vUv).rgb, now);
  float light = .8 + .46 * max(dot(normalize(vN), normalize(vec3(-.55, .75, -.45))), 0.);
  c *= mix(1., light, 1. - vCut);
  vec4 m = texture(uM, vUv);
  c = mix(c, m.rgb, m.a * uMarks * (.6 + .16 * sin(uClock * 3.)) * (1. - vCut));
  // While the ground rises, a fine survey grid shows on it.
  vec2 g = abs(fract(vUv * 20.) - .5) / fwidth(vUv * 20.);
  c = mix(c, vec3(.45, .95, .85), (1. - min(min(g.x, g.y), 1.)) * uGrid * .55 * (1. - vCut));
  // The line where the two dates meet.
  float d = abs(vUv.x - edge);
  c += vec3(.35, 1., .85) * (exp(-d * 260.) * 1.1 + exp(-d * 42.) * .22) * uScan;
  // Cut faces: the ground colour darkening with depth.
  c = mix(c, mix(c * .55, vec3(.035, .075, .085), smoothstep(0., .85, vDepth)), vCut);
  o = vec4(c, 1.);
}`;

const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const persp = (f, asp, n, z) => { const t = 1 / Math.tan(f / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0]); };
function look(eye, at) {
  const f = at.map((v, i) => v - eye[i]), fl = Math.hypot(...f); f.forEach((v, i) => { f[i] = v / fl; });
  const s = [-f[2], 0, f[0]], sl = Math.hypot(...s); s.forEach((v, i) => { s[i] = v / sl; });
  const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
  const dot = (a) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, dot(s), dot(u), -dot(f), 1]);
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => 1 - (1 - t) ** 3;

// Read dem.png (see heights.js).
export async function loadHeights(url) {
  const im = new Image(); im.src = url; await im.decode();
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const x = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' }); x.drawImage(im, 0, 0);
  const px = x.getImageData(0, 0, c.width, c.height).data, h = new Float32Array(px.length / 4);
  for (let i = 0; i < h.length; i++) h[i] = ((px[i * 4] << 8) | px[i * 4 + 1]) / 4 - 100;
  return { n: c.width, h };
}
// Change classes (cls.png: class × 40) as a coloured overlay.
export async function classMarks(url) {
  const im = new Image(); im.src = url; await im.decode();
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), P = [null, [239, 68, 68], [250, 204, 21], [34, 197, 94], [59, 130, 246], [217, 70, 239]];
  for (let i = 0; i < d.data.length; i += 4) { const k = P[Math.min(5, Math.round(d.data[i] / 40))]; if (k) { d.data[i] = k[0]; d.data[i + 1] = k[1]; d.data[i + 2] = k[2]; d.data[i + 3] = 235; } else d.data[i + 3] = 0; }
  x.putImageData(d, 0, 0); return c;
}
// Part of a box: left, top and size as fractions of it.
export function cropHeights({ n, h }, left, top, size, m = 96) {
  const o = new Float32Array(m * m);
  for (let r = 0; r < m; r++) for (let c = 0; c < m; c++) {
    const x = clamp((left + size * c / (m - 1)) * (n - 1), 0, n - 1.001), y = clamp((top + size * r / (m - 1)) * (n - 1), 0, n - 1.001);
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * n + x0;
    o[r * m + c] = (h[i] * (1 - fx) + h[i + 1] * fx) * (1 - fy) + (h[i + n] * (1 - fx) + h[i + n + 1] * fx) * fy;
  }
  return { n: m, h: o };
}

function mesh({ n, h }, sizeKm) {
  let lo = Infinity, hi = -Infinity, top = 0;
  h.forEach((v, i) => { if (v < lo) lo = v; if (v > hi) { hi = v; top = i; } });
  const half = sizeKm * 500, range = Math.max(1, hi - lo);
  // Gentle ground is raised more so it can be read, but never more than 4 times.
  const times = Math.round(clamp(half * .3 / range, 1.5, 4) * 2) / 2, scale = times / half;
  const v = [], idx = [], step = 2 * half / (n - 1);
  const put = (r, c, cut, bottom) => {
    const at = (a, b) => h[clamp(a, 0, n - 1) * n + clamp(b, 0, n - 1)];
    const nx = -(at(r, c + 1) - at(r, c - 1)) * times / (2 * step), nz = -(at(r + 1, c) - at(r - 1, c)) * times / (2 * step);
    v.push(c / (n - 1), r / (n - 1), h[r * n + c] - lo, nx, 1, nz, cut, bottom);
  };
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) put(r, c, 0, 0);
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) { const i = r * n + c; idx.push(i, i + n, i + 1, i + 1, i + n, i + n + 1); }
  for (const f of [(k) => [0, k], (k) => [n - 1, k], (k) => [k, 0], (k) => [k, n - 1]]) {
    const s = v.length / 8;
    for (let k = 0; k < n; k++) { const [r, c] = f(k); put(r, c, 1, 0); put(r, c, 1, 1); }
    for (let k = 0; k < n - 1; k++) { const i = s + k * 2; idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3); }
  }
  return { v: new Float32Array(v), idx: new Uint16Array(idx), lo, hi, scale, times, peak: [(top % n) / (n - 1), Math.floor(top / n) / (n - 1), hi - lo], north: h[n >> 1] - lo };
}

const picture = async (src) => { if (typeof src !== 'string') return src; const im = new Image(); im.src = src; await im.decode(); return im; };

export async function createTerrain(host, opt) {
  const { en = false, reduced = false } = opt;
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'low-power' });
  if (!gl) throw new Error('webgl2');
  cv.tabIndex = 0; cv.setAttribute('role', 'img');
  const tags = document.createElement('div'); tags.className = 'tr-tags';
  tags.innerHTML = `<span class="tr-peak"></span><span class="tr-north">${en ? 'N' : '北'}</span>`;
  host.append(cv, tags);

  const prog = gl.createProgram();
  for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog); gl.useProgram(prog);
  const U = (k) => gl.getUniformLocation(prog, k), loc = {};
  for (const k of ['uMvp', 'uScale', 'uRise', 'uBase', 'uTime', 'uMarks', 'uClock', 'uScan', 'uGrid']) loc[k] = U(k);
  ['uA', 'uB', 'uM'].forEach((k, i) => gl.uniform1i(U(k), i));
  const vb = gl.createBuffer(), ib = gl.createBuffer(), tex = [0, 1, 2].map(() => gl.createTexture());
  gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  [['aUvH', 3, 0], ['aNormal', 3, 12], ['aSide', 2, 24]].forEach(([k, n, off]) => { const l = gl.getAttribLocation(prog, k); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 32, off); });
  gl.enable(gl.DEPTH_TEST);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const upload = (i, src, sharp) => {
    gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[i]);
    if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, sharp ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, sharp ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
    if (!sharp) { gl.generateMipmap(gl.TEXTURE_2D); if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
  };

  let M = null, W = 0, H = 0, alive = true, queued = false, seen = true;
  const HOME = { az: -.62, el: .72, dist: 4.05 }, cam = { ...HOME, vaz: 0 };
  let settle = false, idleFrom = 0, pulseTo = 0, ratio = 0, slow = 0, still = 0;
  const st = { time: 0, marks: 0, wantMarks: 0, rise: 1, grid: 0, scan: 1 };
  let intro = null, sweep = null, touched = false, before = 0;
  const kick = () => { if (!queued && alive && seen) { queued = true; requestAnimationFrame(frame); } };
  const project = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * .5 + .5) * W, (.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * .5) * H]; };
  const peak = tags.querySelector('.tr-peak'), north = tags.querySelector('.tr-north');

  const full = () => Math.min(2, devicePixelRatio || 1);
  const size = (r) => { const w = Math.round(W * r), h = Math.round(H * r); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } };
  function frame(t) {
    queued = false;
    if (!alive || !M) return;
    const gapMs = t - before, dt = Math.min(.05, gapMs / 1000 || 0); before = t;
    // Fewer pixels while moving if the device cannot keep up; full sharpness at rest.
    if (gapMs < 400) { slow = slow * .85 + gapMs * .15; if (slow > 30 && ratio > .7) { ratio = Math.max(.7, ratio * .75); slow = 16; } }
    size(ratio || (ratio = full()));
    let busy = false;
    if (intro) { // flat map → grid → relief
      intro.t0 ??= t; const k = clamp((t - intro.t0) / 1500, 0, 1);
      st.rise = ease(k); st.grid = Math.sin(Math.PI * k); cam.el = 1.35 - (1.35 - .72) * ease(k); cam.az = -.15 - .47 * ease(k);
      busy = true; if (k === 1) { const done = intro.done; intro = null; done?.(); }
    }
    if (sweep) {
      sweep.t0 ??= t; const k = clamp((t - sweep.t0) / sweep.ms, 0, 1), e = k < .5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
      st.time = sweep.from + (sweep.to - sweep.from) * e; opt.onTime?.(st.time);
      busy = true; if (k === 1) { const done = sweep.done; sweep = null; done?.(); }
    }
    if (Math.abs(cam.vaz) > .02) { cam.az += cam.vaz * dt; cam.vaz *= Math.exp(-4.5 * dt); busy = true; }
    else if (settle) {
      const da = Math.atan2(Math.sin(HOME.az - cam.az), Math.cos(HOME.az - cam.az)), k = reduced ? 1 : Math.min(1, dt * 6);
      cam.az += da * k; cam.el += (HOME.el - cam.el) * k; cam.dist += (HOME.dist - cam.dist) * k; if (Math.abs(da) + Math.abs(HOME.el - cam.el) + Math.abs(HOME.dist - cam.dist) < .006) settle = false; busy = true;
    } else if (!touched && !intro && !reduced) { // a slow turn that comes to rest: an untouched view must not use the battery
      if (sweep || !idleFrom) idleFrom = t; const k = clamp(1 - (t - idleFrom) / 4000, 0, 1); if (k > 0) { cam.az += .09 * k * dt; busy = true; }
    }
    if (Math.abs(st.wantMarks - st.marks) > .01) { st.marks += (st.wantMarks - st.marks) * Math.min(1, dt * 8); busy = true; } else st.marks = st.wantMarks;
    if (st.marks && !reduced && t < pulseTo) busy = true; // glows for a few seconds, then stays lit
    draw(t < pulseTo ? t / 1000 : 0);
    clearTimeout(still);
    if (busy) kick(); else if (ratio < full()) still = setTimeout(() => { if (alive && !queued && W) { size(full()); draw(0); } }, 160);
  }
  function draw(clock) {
    const mid = M.peak[2] * M.scale * st.rise * .35, d = cam.dist * Math.max(1, 1.02 / (W / H));
    const eye = [Math.sin(cam.az) * Math.cos(cam.el) * d, mid + Math.sin(cam.el) * d, Math.cos(cam.az) * Math.cos(cam.el) * d];
    const m = mul(persp(.72, W / H, .05, 20), look(eye, [0, mid - .06, 0]));
    gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(loc.uMvp, false, m); gl.uniform1f(loc.uScale, M.scale); gl.uniform1f(loc.uRise, st.rise); gl.uniform1f(loc.uBase, -.13);
    gl.uniform1f(loc.uTime, st.time); gl.uniform1f(loc.uMarks, st.marks); gl.uniform1f(loc.uClock, reduced ? 0 : clock); gl.uniform1f(loc.uGrid, st.grid);
    gl.uniform1f(loc.uScan, st.time > .004 && st.time < .996 ? 1 : 0);
    gl.drawElements(gl.TRIANGLES, M.idx.length, gl.UNSIGNED_SHORT, 0);
    const [px, py] = project(m, (M.peak[0] - .5) * 2, M.peak[2] * M.scale * st.rise + .02, (M.peak[1] - .5) * 2), [nx, ny] = project(m, 0, M.north * M.scale * st.rise + .03, -1);
    peak.classList.toggle('left', px > W - 84); // near the right edge the height is written on the other side
    peak.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`; north.style.transform = `translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px)`;
    peak.style.opacity = st.rise > .9 ? 1 : 0;
    north.style.opacity = Math.abs(nx - px - 25) < 55 && Math.abs(ny - py) < 26 ? 0 : ''; // never over the height
  }
  const resize = () => {
    W = host.clientWidth; H = host.clientHeight; if (!W || !H) return;
    kick();
  };
  const ro = new ResizeObserver(resize); ro.observe(host);
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; before = performance.now(); kick(); }); io.observe(host);

  // One finger sideways turns the block; up and down still scrolls the page, except in the large view.
  const fingers = new Map(); let gap = 0;
  const big = () => host.closest('.tr-big');
  cv.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, [e.clientX, e.clientY]); cv.setPointerCapture(e.pointerId); touched = true; settle = false; opt.onTouch?.(); cam.vaz = 0; gap = 0; if (intro) { st.rise = 1; st.grid = 0; const d = intro.done; intro = null; d?.(); } });
  cv.addEventListener('pointermove', (e) => {
    const p = fingers.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1];
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (gap) cam.dist = clamp(cam.dist * gap / g, 1.3, 5);
      gap = g; cam.el = clamp(cam.el + dy * .003, .22, 1.45);
    } else {
      cam.az -= dx * .008; cam.vaz = clamp(-dx * .008 / .016, -4, 4) * .5 + cam.vaz * .5;
      if (e.pointerType === 'mouse' || big()) cam.el = clamp(cam.el + dy * .006, .22, 1.45);
    }
    kick();
  });
  const up = (e) => { fingers.delete(e.pointerId); gap = 0; if (reduced) cam.vaz = 0; kick(); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { if (!big() && !e.ctrlKey) return; e.preventDefault(); touched = true; cam.dist = clamp(cam.dist * Math.exp(e.deltaY * .0012), 1.3, 5); kick(); }, { passive: false });
  cv.addEventListener('keydown', (e) => {
    const f = { ArrowLeft: () => { cam.az -= .12; }, ArrowRight: () => { cam.az += .12; }, ArrowUp: () => { cam.el = clamp(cam.el + .08, .22, 1.45); }, ArrowDown: () => { cam.el = clamp(cam.el - .08, .22, 1.45); }, '+': () => { cam.dist = clamp(cam.dist * .88, 1.3, 5); }, '-': () => { cam.dist = clamp(cam.dist / .88, 1.3, 5); } }[e.key];
    if (f) { e.preventDefault(); e.stopPropagation(); touched = true; f(); kick(); }
  });
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); alive = false; opt.onLost?.(); });

  const api = {
    async setImages({ heights, a, b, marks, sizeKm, name = '' }) {
      const [A, B, C] = await Promise.all([picture(a), picture(b), marks ? picture(marks) : null]);
      if (!alive) return;
      M = mesh(heights, sizeKm);
      gl.bufferData(gl.ARRAY_BUFFER, M.v, gl.STATIC_DRAW); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M.idx, gl.STATIC_DRAW);
      upload(0, A); upload(1, B); upload(2, C, true);
      const m = Math.round(M.hi).toLocaleString();
      peak.textContent = en ? `${m} m` : `${m} 公尺`;
      cv.setAttribute('aria-label', en ? `3D ground view${name && ` of ${name}`}. Highest point ${m} m. Arrow keys turn it.` : `${name}立體地形，最高點 ${m} 公尺。方向鍵可以旋轉。`);
      api.info = { lo: M.lo, hi: M.hi, times: M.times };
      kick();
    },
    // Raise the ground, then sweep from the earlier picture to the later one.
    play({ rise = true } = {}) {
      sweep = null; st.time = 0; opt.onTime?.(0);
      const go = () => { sweep = { from: 0, to: 1, ms: 2600, done: () => opt.onEnd?.() }; kick(); };
      if (reduced) { st.time = 1; opt.onTime?.(1); opt.onEnd?.(); kick(); return; }
      if (rise) { st.rise = 0; intro = { done: () => setTimeout(go, 350) }; kick(); } else go();
    },
    stop() { sweep = null; },
    setTime(v) { sweep = null; st.time = clamp(v, 0, 1); kick(); },
    reset() { settle = true; cam.vaz = 0; kick(); },
    setMarks(on) { st.wantMarks = on ? 1 : 0; pulseTo = performance.now() + 4200; before = performance.now(); if (reduced) st.marks = st.wantMarks; kick(); },
    state: () => ({ ...st, ...cam, touched, busy: queued }),
    dispose() { alive = false; ro.disconnect(); io.disconnect(); gl.getExtension('WEBGL_lose_context')?.loseContext(); cv.remove(); tags.remove(); },
  };
  await api.setImages(opt);
  resize();
  return api;
}

// ---------- the stage: picture, timeline and buttons, used by the township report and the map ----------
const CSS = `.tr { position: relative; border-radius: 16px; overflow: hidden; color: #eaf6f3; background: radial-gradient(120% 90% at 50% 18%, #17424a 0%, #0b2229 48%, #061318 100%); isolation: isolate; }
.tr-view { position: relative; aspect-ratio: 1; max-height: min(64vh, 560px); width: 100%; } .tr-view canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: pan-y; cursor: grab; animation: tr-in .5s ease-out; } .tr-view canvas:active { cursor: grabbing; } .tr-view canvas:focus-visible { outline: 2px solid #5eead4; outline-offset: -3px; border-radius: 16px; }
@keyframes tr-in { from { opacity: 0; } }
.tr-tags { position: absolute; inset: 0; pointer-events: none; overflow: hidden; } .tr-tags span { position: absolute; left: 0; top: 0; will-change: transform; }
.tr-peak { transition: opacity .4s; opacity: 0; } .tr-peak, .tr-north { font-size: 12px; line-height: 1; font-weight: 600; text-shadow: 0 1px 4px #000c; white-space: nowrap; } .tr-peak { margin: -34px 0 0 -1px; padding: 0 0 22px 7px; border-left: 1px solid #ffffffb0; } .tr-peak.left { margin-left: 0; padding: 0 7px 22px 0; border-left: 0; border-right: 1px solid #ffffffb0; translate: -100% 0; } .tr-north { margin: -20px 0 0 -.5px; padding: 0 0 8px 5px; border-left: 1px solid #ffffff80; opacity: .85; }
.tr-wait { position: absolute; inset: 0; display: grid; place-content: center; font-size: 14px; } .tr-wait[hidden] { display: none; }
.tr-top { position: absolute; z-index: 2; inset: 10px 10px auto; display: flex; justify-content: flex-end; gap: 8px; pointer-events: none; } .tr-top button { pointer-events: auto; }
.tr button { font: inherit; font-size: 14px; font-weight: 600; min-height: 40px; padding: 0 14px; border-radius: 20px; border: 1px solid #ffffff2e; background: #04141ab8; color: #eaf6f3; cursor: pointer; } .tr button[hidden] { display: none; } .tr button:hover { background: #0c2c35; } .tr button[aria-pressed=true] { background: #eaf6f3; color: #0b2229; } .tr button:focus-visible, .tr input:focus-visible { outline: 2px solid #5eead4; outline-offset: 2px; }
.tr-bar { padding: 4px 14px 14px; } .tr-time { display: grid; grid-template-columns: auto 1fr auto; gap: 12px; align-items: center; font-size: 13px; font-variant-numeric: tabular-nums; } .tr-time span { opacity: .6; transition: opacity .3s; } .tr-time span.on { opacity: 1; font-weight: 700; }
.tr input[type=range] { -webkit-appearance: none; appearance: none; width: 100%; height: 40px; min-height: 0; margin: 0; padding: 0; border: 0; box-shadow: none; background: none; cursor: pointer; } .tr input::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, #5eead4 var(--v, 0%), #ffffff33 var(--v, 0%)); } .tr input::-moz-range-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, #5eead4 var(--v, 0%), #ffffff33 var(--v, 0%)); }
.tr input::-webkit-slider-thumb { -webkit-appearance: none; width: 24px; height: 24px; margin-top: -10px; border-radius: 50%; background: #fff; box-shadow: 0 1px 6px #0009; } .tr input::-moz-range-thumb { width: 24px; height: 24px; border: 0; border-radius: 50%; background: #fff; }
.tr-acts { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; } .tr-note { flex: 1 1 160px; margin: 0; font-size: 12.5px; line-height: 1.5; color: #b9d0cd; }
.tr-big { position: fixed; inset: 0; z-index: 9999; border-radius: 0; display: flex; flex-direction: column; } .tr-big .tr-view { max-height: none; flex: 1; aspect-ratio: auto; min-height: 0; } .tr-big canvas { touch-action: none; } .tr-big .tr-bar { padding-bottom: calc(14px + env(safe-area-inset-bottom)); width: min(100%, 720px); margin: 0 auto; box-sizing: border-box; } .tr-big .tr-top { top: calc(10px + env(safe-area-inset-top)); }
@media (prefers-reduced-motion: reduce) { .tr-view canvas { animation: none; } }`;

// load(): resolves to { heights, a, b, marks, sizeKm, name, labels: [before, after] }. Returns { el, reload, close }.
export function mountStage(place, { load, en = false, auto = false, onClose }) {
  const T = (zh, e) => (en ? e : zh), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.getElementById('tr-css')) document.head.insertAdjacentHTML('beforeend', `<style id="tr-css">${CSS}</style>`);
  const el = document.createElement('section');
  el.className = 'tr'; el.setAttribute('aria-label', T('立體地形', '3D ground view'));
  el.innerHTML = `<div class="tr-view"><p class="tr-wait" role="status">${T('正在立起地形…', 'Raising the ground…')}</p></div>
    <div class="tr-top"><button type="button" data-k="reset" hidden style="margin-right:auto">${T('重設視角', 'Reset view')}</button><button type="button" data-k="big">${T('放大', 'Enlarge')}</button><button type="button" data-k="close">${T('回到平面', 'Back to flat')}</button></div>
    <div class="tr-bar"><div class="tr-time"><span></span><input type="range" min="0" max="100" value="0" step="0.5" aria-label="${T('時間：從之前到之後', 'Time: from before to after')}"><span></span></div>
    <div class="tr-acts"><button type="button" data-k="play">${T('重播', 'Replay')}</button><button type="button" data-k="mark" aria-pressed="false">${T('標出變化', 'Highlight')}</button><p class="tr-note"></p></div></div>`;
  place.append(el);
  const $ = (q) => el.querySelector(q), wait = $('.tr-wait'), range = $('input'), [la, lb] = el.querySelectorAll('.tr-time span');
  let view = null, gone = false, turn = 0;
  const show = (v) => { range.value = v * 100; range.style.setProperty('--v', `${v * 100}%`); la.classList.toggle('on', v < .5); lb.classList.toggle('on', v >= .5); };
  // Opened by itself: fall back to the flat pictures without a message.
  const fail = () => { if (auto) { close(); return; } wait.hidden = false; wait.textContent = T('這台裝置或目前的網路無法顯示立體地形。', 'The 3D view cannot be shown on this device or connection.'); };
  const close = (user = false) => { if (gone) return; gone = true; if (el.classList.contains('tr-big')) enlarge(false); view?.dispose(); el.remove(); onClose?.(user); };
  const enlarge = (on) => {
    el.classList.toggle('tr-big', on); document.documentElement.style.overflow = on ? 'hidden' : '';
    $('[data-k=big]').textContent = on ? T('縮小', 'Shrink') : T('放大', 'Enlarge'); $('[data-k=close]').hidden = on;
    // Everything else is out of reach while it fills the screen.
    for (let n = el; n !== document.body && n.parentElement; n = n.parentElement) for (const x of n.parentElement.children) if (x !== n && !/^(STYLE|SCRIPT)$/.test(x.tagName)) x.inert = on;
  };
  el.addEventListener('click', (e) => {
    const k = e.target.closest('[data-k]')?.dataset.k;
    if (k === 'close') close(true);
    if (k === 'big') enlarge(!el.classList.contains('tr-big'));
    if (k === 'reset') { view?.reset(); e.target.hidden = true; }
    if (k === 'play') view?.play({ rise: false });
    if (k === 'mark') { const on = e.target.getAttribute('aria-pressed') !== 'true'; e.target.setAttribute('aria-pressed', String(on)); view?.setMarks(on); }
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el.classList.contains('tr-big')) { e.stopPropagation(); enlarge(false); } else if (e.target === range) e.stopPropagation(); });
  range.addEventListener('input', () => { view?.setTime(range.value / 100); show(range.value / 100); });
  async function reload() {
    const t = ++turn;
    try {
      const d = await load();
      if (gone || t !== turn) return;
      la.textContent = d.labels[0]; lb.textContent = d.labels[1];
      if (view) await view.setImages(d);
      else {
        const v = await createTerrain($('.tr-view'), { ...d, en, reduced, onTime: show, onLost: fail, onTouch: () => { $('[data-k=reset]').hidden = false; } });
        if (gone) { v.dispose(); return; }
        view = v;
      }
      if (t !== turn) return;
      wait.hidden = true; $('[data-k=mark]').hidden = !d.marks;
      $('.tr-note').textContent = T(`高低放大 ${view.info.times} 倍。高度含建物和樹頂。`, `Heights shown ×${view.info.times}, including roofs and treetops.`);
      view.play();
    } catch (err) { console.warn('3D view', err); if (!gone) fail(); }
  }
  show(0); reload();
  return { el, reload, close, get view() { return view; } };
}
