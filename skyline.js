import { addGuide, TURN, ZOOM } from './guide.js?v=2';
// 3D ranking map: every township stands as high as its number. Same calls as EDView.map (edview.js), so a page can swap one for the other.
//   const m = createSkyline(el, { shapes, name, onPick, aria, en });  m.paint({ value, fmt, color, neg, diverging, only });  m.focus(codes);  m.select(code)
// Plain WebGL2. Heights are in true proportion: twice the number is twice the height.
// Light: a low sun from the west casts real shadows (a depth picture taken from the sun, redrawn only while columns move),
// and the sea mirrors the coast. Neither changes a height or the order of the colours.
const VS = `#version 300 es
layout(location = 0) in vec4 aPos; layout(location = 1) in vec3 aNormal; // aPos: x, y on the map, z = 1 at the top, w = township number
uniform highp sampler2D uFrom, uTo; uniform mat4 uMvp, uSun; uniform float uT, uFlip; uniform vec2 uSize;
out vec3 vC, vN, vW, vL; out float vZ, vH; flat out float vId;
void main() {
  ivec2 i = ivec2(int(aPos.w), 0);
  // A wave runs from north to south: each place starts moving a little after the one above it.
  float k = clamp(uT * 1.7 - aPos.y / uSize.y * .7, 0., 1.); k = 1. - pow(1. - k, 3.);
  vec4 a = texelFetch(uFrom, i, 0), b = texelFetch(uTo, i, 0), v = mix(a, b, k);
  vC = v.rgb; vN = aNormal; vZ = aPos.z; vH = v.a; vId = aPos.w;
  vW = vec3((aPos.x - uSize.x * .5) / uSize.y * 2., aPos.z * v.a, (aPos.y - uSize.y * .5) / uSize.y * 2.);
  vL = (uSun * vec4(vW, 1.)).xyz * .5 + .5;
  gl_Position = uMvp * vec4(vW.x, vW.y * uFlip, vW.z, 1.);
}`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vC, vN, vW, vL; in float vZ, vH; flat in float vId; uniform float uMode, uPicked; uniform vec3 uEye, uSunDir; uniform sampler2DShadow uShade; out vec4 o;
float sun() {
  const vec2 e = vec2(1.1, .4) / 1536.; vec3 p = vec3(vL.xy, vL.z - .0015); // each read already blends four neighbours
  return (texture(uShade, p + vec3(e.x, e.y, 0.)) + texture(uShade, p + vec3(-e.y, e.x, 0.)) + texture(uShade, p + vec3(-e.x, -e.y, 0.)) + texture(uShade, p + vec3(e.y, -e.x, 0.))) * .25;
}
void main() {
  if (uMode > 1.5 && uMode < 2.5) { float n = vId + 1.; o = vec4(mod(n, 256.) / 255., floor(n / 256.) / 255., 0., 1.); return; }
  if (uMode > 2.5 && uMode < 3.5) { // the sea: a faint chart grid and the shadow of the land
    float far = 1. - smoothstep(.7, 2.1, length(vW.xz));
    vec2 g = abs(fract(vW.xz * 5.) - .5) / fwidth(vW.xz * 5.); float line = (1. - min(min(g.x, g.y), 1.)) * .13 * far, dark = (1. - sun()) * .5 * far;
    o = vec4(vec3(.45, .9, .88) * line / max(line + dark, 1e-4), line + dark); return;
  }
  vec3 c = vC; bool on = abs(vId - uPicked) < .5;
  if (uMode > .5 && uMode < 1.5) { o = vec4(on ? vec3(1.) : mix(c, vec3(.8, 1., .96), .4), on ? 1. : .4 + .25 * smoothstep(.02, .2, vH)); return; }
  if (on) c = mix(c, vec3(1.), .38);
  vec3 n = normalize(vN), e = normalize(uEye - vW); float tall = smoothstep(.02, .09, vH), lit = max(dot(n, uSunDir), 0.);
  if (uMode > 3.5) { // mirrored in the sea, fading with height
    if (vN.y > .5) discard;
    o = vec4(c * (.35 + .5 * lit) * mix(.7, 1.1, vZ), .4 * exp(-max(vW.y, 0.) * 9.) * smoothstep(.0, .03, vH)); return;
  }
  float s = sun();
  if (vN.y > .5) c *= mix(.66, 1.06, s) + .1 * tall;
  else {
    c *= (.24 + .8 * lit * s) * mix(.5, 1.1, vZ);
    c += vC * tall * exp(-max(1. - vZ, 0.) * vH * 95.) * .85; // the upper edge glows
    c += vec3(.10, .26, .28) * pow(1. - abs(dot(n, e)), 3.) * (.35 + .65 * vZ);
  }
  o = vec4(c, 1.);
}`;
const DEPTH = `#version 300 es
precision mediump float; void main() {}`;
const SUN = [-.66, .56, .5].map((v) => v / Math.hypot(.66, .56, .5));
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const persp = (f, asp, n, z) => { const t = 1 / Math.tan(f / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0]); };
function look(eye, at) {
  const f = at.map((v, i) => v - eye[i]), fl = Math.hypot(...f); f.forEach((v, i) => { f[i] = v / fl; });
  const s = [-f[2], 0, f[0]], sl = Math.hypot(...s); s.forEach((v, i) => { s[i] = v / sl; });
  const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]], dot = (a) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, dot(s), dot(u), -dot(f), 1]);
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// "M x y l dx dy dx dy … z", one ring per M.
function rings(d) {
  return d.split('M').filter(Boolean).map((s) => {
    const n = s.match(/-?\d+(?:\.\d+)?/g).map(Number), p = [[n[0], n[1]]];
    for (let i = 2; i + 1 < n.length; i += 2) { const q = p[p.length - 1], x = [q[0] + n[i], q[1] + n[i + 1]]; if (x[0] !== q[0] || x[1] !== q[1]) p.push(x); }
    if (p.length > 1 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop();
    return p;
  }).filter((p) => p.length > 2);
}
// Ear clipping; rings here have a few dozen points and no holes.
function triangles(p) {
  const area = p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
  const ix = p.map((_, i) => i); if (area < 0) ix.reverse();
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), out = [];
  let guard = 0;
  while (ix.length > 3 && guard < ix.length) {
    let cut = false;
    for (let i = 0; i < ix.length; i++) {
      const ia = ix[(i + ix.length - 1) % ix.length], ib = ix[i], ic = ix[(i + 1) % ix.length], a = p[ia], b = p[ib], c = p[ic];
      const w = cross(a, b, c);
      if (w < 0) continue;
      if (w > 0 && ix.some((j) => { if (j === ia || j === ib || j === ic) return false; const q = p[j]; return cross(a, b, q) > 0 && cross(b, c, q) > 0 && cross(c, a, q) > 0; })) continue;
      if (w > 0) out.push(ia, ib, ic);
      ix.splice(i, 1); cut = true; break;
    }
    guard = cut ? 0 : guard + 1; if (!cut) break;
  }
  if (ix.length === 3) out.push(...ix);
  return out;
}

const CSS = `.sky { position: relative; height: min(68vh, 560px); border-radius: 16px; overflow: hidden; color: #eaf6f3; background: radial-gradient(110% 80% at 50% 30%, #143c45 0%, #0a1f26 55%, #061318 100%); }
.sky canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: pan-y; cursor: grab; } .sky canvas:active { cursor: grabbing; } .sky canvas:focus-visible { outline: 2px solid #5eead4; outline-offset: -3px; border-radius: 16px; }
.sky-tags { position: absolute; inset: 0; pointer-events: none; overflow: hidden; } .sky-tags span { position: absolute; left: 0; top: 0; margin: -36px 0 0 -1px; padding: 0 0 18px 6px; border-left: 1px solid #ffffff90; font-size: 12px; line-height: 1.25; white-space: nowrap; text-shadow: 0 1px 4px #000d; will-change: transform; } .sky-tags b { display: block; font-weight: 700; } .sky-tags span.l { margin-left: 1px; padding: 0 6px 18px 0; border-left: 0; border-right: 1px solid #ffffff90; text-align: right; } .sky-tags span.on { z-index: 2; border-color: #fff; }
.sky-key { position: absolute; left: 14px; top: 14px; z-index: 2; margin: 0; display: grid; gap: 5px; font-size: 13px; line-height: 1.3; color: #eaf6f3; text-shadow: 0 1px 4px #000c; pointer-events: none; } .sky-key[hidden] { display: none; } .sky-key span::before { content: ""; display: inline-block; width: 11px; height: 11px; margin-right: 7px; border-radius: 3px; background: var(--c); vertical-align: -1px; }
.sky-reset { position: absolute; top: 10px; right: 10px; z-index: 3; min-height: 40px; padding: 0 14px; border-radius: 20px; border: 1px solid #ffffff2e; background: #04141ab8; color: #eaf6f3; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; } .sky-reset:hover { background: #0c2c35; } .sky-reset[hidden] { display: none; }`;

export function createSkyline(el, { shapes, name, onPick, aria = '', en = false, keepOut = null }) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cv = document.createElement('canvas'), gl = cv.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'low-power' });
  if (!gl) throw new Error('webgl2');
  if (!document.getElementById('sky-css')) document.head.insertAdjacentHTML('beforeend', `<style id="sky-css">${CSS}</style>`);
  el.className = 'sky'; el.replaceChildren(cv);
  el.insertAdjacentHTML('beforeend', `<div class="sky-tags"></div><p class="sky-key" hidden></p><button type="button" class="sky-reset" data-zh="重設視角" data-en="Reset view" hidden>${en ? 'Reset view' : '重設視角'}</button>`);
  addGuide(el, { root: el.closest('.sky-wrap') || el, en, rows: [TURN, ZOOM, [['點柱子', 'Tap a column'], ['打開那個鄉鎮', 'Open that township']], [['柱子高度', 'Height'], ['越高代表數值越大，等比例', 'Shows the number, in true proportion']]] });
  const again = el.querySelector('.sky-reset'), key = el.querySelector('.sky-key');
  cv.tabIndex = 0; cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', `${aria}${en ? '. Arrow keys turn it. The list has the same numbers.' : '（立體）。方向鍵可以旋轉，清單有相同的數字。'}`);
  const tags = el.querySelector('.sky-tags'), codes = Object.keys(shapes.shapes), N = codes.length, num = new Map(codes.map((c, i) => [c, i]));

  const v = [], tri = [], line = [], boxes = [];
  codes.forEach((c, id) => {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of rings(shapes.shapes[c][0])) {
      const s = v.length / 7;
      for (const [x, y] of p) { v.push(x, y, 1, id, 0, 1, 0); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
      for (const i of triangles(p)) tri.push(s + i);
      const turn = Math.sign(p.reduce((q, a, i) => { const z = p[(i + 1) % p.length]; return q + a[0] * z[1] - z[0] * a[1]; }, 0)) || 1;
      p.forEach((a, i) => {
        const z = p[(i + 1) % p.length], j = (i + 1) % p.length, dx = z[0] - a[0], dy = z[1] - a[1], l = Math.hypot(dx, dy) || 1, k = v.length / 7;
        line.push(s + i, s + j);
        for (const [q, t] of [[a, 0], [z, 0], [a, 1], [z, 1]]) v.push(q[0], q[1], t, id, turn * dy / l, 0, -turn * dx / l);
        tri.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      });
    }
    boxes.push(b);
  });

  const sea = v.length / 7, flat = tri.length; // the last two triangles: a wide sheet at sea level
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) v.push(shapes.w / 2 + x * shapes.h * 1.4, shapes.h / 2 + y * shapes.h * 1.4, 0, 0, 0, 1, 0);
  tri.push(sea, sea + 1, sea + 2, sea + 2, sea + 1, sea + 3);

  const build = (fs) => {
    const p = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p); return p;
  };
  const dark = build(DEPTH), prog = build(FS), D = Object.fromEntries(['uFrom', 'uTo', 'uMvp', 'uT', 'uFlip', 'uSize'].map((k) => [k, gl.getUniformLocation(dark, k)]));
  gl.useProgram(prog);
  const U = Object.fromEntries(['uFrom', 'uTo', 'uMvp', 'uT', 'uSize', 'uMode', 'uPicked', 'uSun', 'uFlip', 'uEye', 'uSunDir', 'uShade'].map((k) => [k, gl.getUniformLocation(prog, k)]));
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
  const mkIx = (a) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(a), gl.STATIC_DRAW); return b; };
  const triB = mkIx(tri), lineB = mkIx(line);
  [[0, 4, 0], [1, 3, 16]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 28, o); });
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const from = new Float32Array(N * 4), to = new Float32Array(N * 4), tex = [gl.createTexture(), gl.createTexture()];
  const put = (i, d) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[i]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, N, 1, 0, gl.RGBA, gl.FLOAT, d); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); };
  put(0, from); put(1, to); gl.uniform1i(U.uFrom, 0); gl.uniform1i(U.uTo, 1); gl.uniform2f(U.uSize, shapes.w, shapes.h);

  // The sun's view of the columns.
  const SM = Math.min(innerWidth, innerHeight) < 600 ? 1024 : 1536, sunTex = gl.createTexture(), sunFb = gl.createFramebuffer(), R = 1.3 * Math.max(1, shapes.w / shapes.h);
  const sunM = mul(new Float32Array([1 / R, 0, 0, 0, 0, 1 / R, 0, 0, 0, 0, -.4, 0, 0, 0, -1.2, 1]), look(SUN.map((q) => q * 3), [0, 0, 0]));
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, sunTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SM, SM);
  for (const [k, q] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, q);
  gl.bindFramebuffer(gl.FRAMEBUFFER, sunFb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, sunTex, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.uniform1i(U.uShade, 2); gl.uniformMatrix4fv(U.uSun, false, sunM); gl.uniform3fv(U.uSunDir, SUN); gl.uniform1f(U.uFlip, 1);
  gl.useProgram(dark); gl.uniform1i(D.uFrom, 0); gl.uniform1i(D.uTo, 1); gl.uniform2f(D.uSize, shapes.w, shapes.h); gl.uniformMatrix4fv(D.uMvp, false, sunM); gl.uniform1f(D.uFlip, 1); gl.useProgram(prog);
  let shadeAt = -1; // the moment of the wave the shadows were drawn for
  let lite = false;
  function shade() {
    if (shadeAt === T || (lite && T < 1 && T - shadeAt < .3 && shadeAt >= 0)) return; shadeAt = T;
    gl.useProgram(dark); gl.uniform1f(D.uT, T); gl.bindFramebuffer(gl.FRAMEBUFFER, sunFb); gl.viewport(0, 0, SM, SM); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(2, 4); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triB); gl.drawElements(gl.TRIANGLES, flat, gl.UNSIGNED_INT, 0);
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(prog);
  }

  const world = (x, y) => [(x - shapes.w / 2) / shapes.h * 2, (y - shapes.h / 2) / shapes.h * 2];
  const HOME = { az: -.24, el: .82 };
  const cam = { az: -.89, el: .82, dist: 3.42, x: 0, z: 0, vaz: 0 }, goal = { dist: 3.42, x: 0, z: 0 };
  let W = 0, H = 0, T = 1, t0 = null, st = null, picked = -1, tagged = [], alive = true, queued = false, seen = true, before = 0, touched = false, mvp = null, over = -1, settle = false, born = null, ratio = 0, slow = 0, still = 0;
  const kick = () => { if (!queued && alive && seen) { queued = true; requestAnimationFrame(frame); } };
  const wave = (i) => { const k = clamp(T * 1.7 - (boxes[i][1] + boxes[i][3]) / 2 / shapes.h * .7, 0, 1); return 1 - (1 - k) ** 3; };
  const height = (i) => from[i * 4 + 3] + (to[i * 4 + 3] - from[i * 4 + 3]) * wave(i);

  function scene(mode, plain = false) { // plain: no mirror image, for a slow device while things move
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triB);
    if (mode === 0) {
      gl.depthMask(false); gl.uniform1f(U.uMode, 3); gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_INT, flat * 4); gl.depthMask(true);
      if (!plain) { gl.uniform1f(U.uMode, 4); gl.uniform1f(U.uFlip, -1); gl.drawElements(gl.TRIANGLES, flat, gl.UNSIGNED_INT, 0); gl.uniform1f(U.uFlip, 1); gl.clear(gl.DEPTH_BUFFER_BIT); }
    }
    gl.uniform1f(U.uMode, mode);
    gl.drawElements(gl.TRIANGLES, flat, gl.UNSIGNED_INT, 0);
    if (mode === 0) { gl.uniform1f(U.uMode, 1); gl.depthFunc(gl.LEQUAL); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, lineB); gl.drawElements(gl.LINES, line.length, gl.UNSIGNED_INT, 0); gl.depthFunc(gl.LESS); }
  }
  function view() {
    const d = cam.dist * Math.max(1, shapes.w / shapes.h * 1.02 / (W / H)), eye = [cam.x + Math.sin(cam.az) * Math.cos(cam.el) * d, Math.sin(cam.el) * d, cam.z + Math.cos(cam.az) * Math.cos(cam.el) * d];
    mvp = mul(persp(.72, W / H, .05, 20), look(eye, [cam.x, .13, cam.z]));
    gl.uniformMatrix4fv(U.uMvp, false, mvp); gl.uniform3fv(U.uEye, eye); gl.uniform1f(U.uT, T); gl.uniform1f(U.uPicked, over >= 0 ? over : picked);
  }
  // Full sharpness at rest; fewer pixels while moving if the device cannot keep up.
  const full = () => Math.min(2, devicePixelRatio || 1);
  const size = (r) => { const w = Math.round(W * r), h = Math.round(H * r); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } };
  function frame(t) {
    queued = false; if (!alive || !W) return;
    const gapMs = t - before, dt = Math.min(.05, gapMs / 1000 || 0); before = t;
    if (gapMs < 400) { slow = slow * .85 + gapMs * .15; if (slow > 26) lite = true; if (slow > 30 && ratio > .7) { ratio = Math.max(.7, ratio * .75); slow = 16; } }
    size(ratio || (ratio = full()));
    let busy = false;
    if (T < 1) { t0 ??= t; T = reduced ? 1 : Math.min(1, (t - t0) / 1500); busy = T < 1; }
    if (Math.abs(cam.vaz) > .02) { cam.az += cam.vaz * dt; cam.vaz *= Math.exp(-4.5 * dt); busy = true; }
    else if (settle) { // back to the starting view
      const da = Math.atan2(Math.sin(HOME.az - cam.az), Math.cos(HOME.az - cam.az)), k = reduced ? 1 : Math.min(1, dt * 6);
      cam.az += da * k; cam.el += (HOME.el - cam.el) * k; if (Math.abs(da) < .003 && Math.abs(HOME.el - cam.el) < .003) settle = false; busy = true;
    } else if (!touched) { // turns into place once, then rests: a view nobody touches must not use the battery
      born ??= t; const k = reduced ? 1 : clamp((t - born) / 5000, 0, 1); cam.az = HOME.az - .65 * (1 - k) ** 3; if (k < 1) busy = true;
    }
    for (const k of ['dist', 'x', 'z']) { const g = goal[k] - cam[k]; if (Math.abs(g) > .002) { cam[k] += reduced ? g : g * Math.min(1, dt * 6); busy = true; } }
    shade(); view();
    gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    scene(0, lite && busy); place();
    clearTimeout(still);
    if (busy) kick(); else if (ratio < full()) still = setTimeout(() => { if (alive && !queued && W) { size(full()); view(); gl.viewport(0, 0, cv.width, cv.height); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); scene(0); } }, 160);
  }
  function place() {
    const used = [];
    for (const tag of tagged) {
      const { i, node } = tag;
      const [, cx, cy] = shapes.shapes[codes[i]], b = boxes[i], [x, z] = world(cx ?? (b[0] + b[2]) / 2, cy ?? (b[1] + b[3]) / 2), y = height(i), m = mvp;
      const w = m[3] * x + m[7] * y + m[11] * z + m[15], sx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * .5 + .5) * W, sy = (.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * .5) * H;
      // Names that would sit on top of a more important one wait until there is room.
      // A name that does not fit on the right of its column goes on the left.
      const wd = tag.w ||= node.offsetWidth, corner = (right) => !!keepOut && right > W - keepOut[0] && sy - 36 < (again.hidden ? 54 : keepOut[1]), left = (sx + wd > W || corner(sx + wd)) && sx - wd >= 0, x0 = left ? sx - wd : sx;
      const hit = corner(x0 + wd) || used.some((u) => x0 < u[0] + u[2] + 4 && u[0] < x0 + wd + 4 && Math.abs(sy - u[1]) < 34) || x0 + wd > W || x0 < 0 || sy < 36;
      node.classList.toggle('l', left);
      node.style.visibility = hit && i !== picked && i !== over ? 'hidden' : ''; if (!hit) used.push([x0, sy, wd]);
      node.style.transform = `translate(${x0.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    }
  }
  function label() {
    if (!st) return;
    const vals = codes.map((c, i) => ({ i, v: st.value(c) })).filter((x) => x.v != null && (!st.only || st.only(codes[x.i]))).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 5).map((x) => x.i);
    for (const p of new Set([picked, over])) if (p >= 0) { const at = vals.indexOf(p); if (at >= 0) vals.splice(at, 1); vals.unshift(p); }
    // "Dapu Township, Chiayi County": the county goes on the second line, so long English names take less width.
    tags.innerHTML = vals.map((i) => {
      const [town, county] = name(codes[i]).split(', '), v = st.value(codes[i]);
      return `<span class="${i === picked || i === over ? 'on' : ''}"><b>${esc(town)}</b>${esc([county, v == null ? '' : st.fmt(v)].filter(Boolean).join(' · '))}</span>`;
    }).join('');
    tagged = vals.map((i, k) => ({ i, node: tags.children[k] }));
  }

  // Which township is under a point: draw the numbers instead of the colours, read one pixel.
  const fb = gl.createFramebuffer(), rc = gl.createRenderbuffer(), rd = gl.createRenderbuffer();
  function hit(x, y) {
    if (!mvp) return -1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rc); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, W, H); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rc);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rd); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, W, H); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rd);
    gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND);
    view(); scene(2);
    const px = new Uint8Array(4); gl.readPixels(Math.round(x), Math.round(H - y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.enable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return px[0] + px[1] * 256 - 1;
  }

  // A mouse over a column lights it up and names it.
  let hoverAt = 0, homeDist = goal.dist;
  const hover = (e) => {
    if (e.timeStamp - hoverAt < 50 || T < 1) return; hoverAt = e.timeStamp;
    const r = cv.getBoundingClientRect(), h = hit(e.clientX - r.left, e.clientY - r.top), i = h >= 0 && h < N && st?.value(codes[h]) != null ? h : -1;
    cv.style.cursor = i >= 0 ? 'pointer' : ''; if (i !== over) { over = i; label(); } kick();
  };
  cv.addEventListener('pointerleave', () => { if (over >= 0) { over = -1; label(); kick(); } });
  again.addEventListener('click', () => { again.hidden = true; settle = true; cam.vaz = 0; goal.dist = homeDist; kick(); cv.focus({ preventScroll: true }); });
  const fingers = new Map(); let gap = 0, moved = 0;
  cv.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, [e.clientX, e.clientY]); cv.setPointerCapture(e.pointerId); touched = true; settle = false; cam.vaz = 0; gap = 0; moved = fingers.size > 1 ? 99 : 0; });
  cv.addEventListener('pointermove', (e) => {
    const p = fingers.get(e.pointerId); if (!p) { if (e.pointerType === 'mouse') hover(e); return; }
    if (over >= 0) { over = -1; label(); }
    if (moved > 6) again.hidden = false;
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy); fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) { const [a, b] = [...fingers.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) goal.dist = cam.dist = clamp(cam.dist * gap / g, .9, 4); gap = g; }
    else if (moved > 6) { cam.az -= dx * .008; cam.vaz = clamp(-dx * .5, -4, 4) * .5 + cam.vaz * .5; if (e.pointerType === 'mouse') cam.el = clamp(cam.el + dy * .006, .3, 1.45); }
    kick();
  });
  cv.addEventListener('pointerup', (e) => {
    fingers.delete(e.pointerId); gap = 0; if (reduced) cam.vaz = 0;
    if (moved < 7) { const r = cv.getBoundingClientRect(), i = hit(e.clientX - r.left, e.clientY - r.top); if (i >= 0 && i < N && st?.value(codes[i]) != null) onPick?.(codes[i]); }
    kick();
  });
  cv.addEventListener('pointercancel', (e) => { fingers.delete(e.pointerId); gap = 0; kick(); });
  cv.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); touched = true; goal.dist = clamp(goal.dist * Math.exp(e.deltaY * .004), .9, 4); kick(); }, { passive: false });
  cv.addEventListener('keydown', (e) => {
    const f = { ArrowLeft: () => { cam.az -= .12; }, ArrowRight: () => { cam.az += .12; }, ArrowUp: () => { cam.el = clamp(cam.el + .08, .3, 1.45); }, ArrowDown: () => { cam.el = clamp(cam.el - .08, .3, 1.45); }, '+': () => { goal.dist = clamp(goal.dist * .85, .9, 4); }, '-': () => { goal.dist = clamp(goal.dist / .85, .9, 4); } }[e.key];
    if (f) { e.preventDefault(); e.stopPropagation(); touched = true; f(); kick(); }
  });
  const ro = new ResizeObserver(() => { W = el.clientWidth; H = el.clientHeight; if (!W || !H) return; for (const x of tagged) x.w = 0; kick(); }); ro.observe(el);
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; before = performance.now(); kick(); }); io.observe(el);

  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), ground = [.09, .22, .25];
  return {
    paint({ value, fmt, color, neg = '#b45309', diverging = false, only = null }) {
      for (let i = 0; i < N; i++) { const k = wave(i); for (let j = 0; j < 4; j++) from[i * 4 + j] += (to[i * 4 + j] - from[i * 4 + j]) * k; } // start from wherever it stands now
      st = { value, fmt, only };
      key.hidden = !diverging; // two directions need a key: both stand up, the colour says which way
      if (diverging) key.innerHTML = [[color, '增加', 'Up'], [neg, '減少', 'Down']].map(([c, zh, e]) => `<span style="--c:${c}" data-zh="${zh}" data-en="${e}">${document.documentElement.lang === 'en' ? e : zh}</span>`).join('');
      const vals = codes.map((c) => (only && !only(c) ? null : value(c))), top = Math.max(1e-9, ...vals.filter((x) => x != null).map(Math.abs)), c1 = rgb(color), c2 = rgb(neg);
      vals.forEach((x, i) => {
        const s = x == null ? 0 : Math.abs(x) / top, c = diverging && x < 0 ? c2 : c1, a = x == null ? 0 : .12 + .88 * Math.sqrt(s), dim = x == null ? .55 : 1;
        for (let j = 0; j < 3; j++) to[i * 4 + j] = (ground[j] * (1 - a) + Math.min(1, c[j] * 1.12 + .06) * a) * dim;
        to[i * 4 + 3] = .012 + s * (only ? .3 : .62);
      });
      put(0, from); put(1, to); T = 0; shadeAt = -1; t0 = null; label(); kick();
    },
    focus(list) {
      const bs = (list || []).map((c) => boxes[num.get(String(c))]).filter(Boolean);
      if (!bs.length) Object.assign(goal, { x: 0, z: 0, dist: 3.42 });
      else {
        const x0 = Math.min(...bs.map((b) => b[0])), y0 = Math.min(...bs.map((b) => b[1])), x1 = Math.max(...bs.map((b) => b[2])), y1 = Math.max(...bs.map((b) => b[3])), [x, z] = world((x0 + x1) / 2, (y0 + y1) / 2);
        Object.assign(goal, { x, z, dist: clamp(Math.max((x1 - x0) * 1.35, y1 - y0) / shapes.h * 3.3 + .45, .6, 3.1) });
      }
      homeDist = goal.dist;
      kick();
    },
    select(c) { picked = c == null ? -1 : num.get(String(c)) ?? -1; label(); kick(); },
    where(c) { const i = num.get(String(c)), [, cx, cy] = shapes.shapes[c], [x, z] = world(cx, cy), y = height(i), m = mvp, w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * .5 + .5) * W, (.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * .5) * H]; },
    hold() { touched = true; },
    dispose() { alive = false; ro.disconnect(); io.disconnect(); gl.getExtension('WEBGL_lose_context')?.loseContext(); el.replaceChildren(); el.className = ''; },
  };
}
