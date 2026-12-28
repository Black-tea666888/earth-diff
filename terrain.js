import { addGuide, TURN, ZOOM } from './guide.js?v=1';
// 3D ground view: the two satellite pictures laid over the real relief, on a block cut out of the land.
// Plain WebGL2 without a library, so it opens quickly on a phone. It draws only when something changes.
//   const v = await createTerrain(host, { heights, a, b, marks, sizeKm, labels, en, reduced });
//   v.setTime(0..1)  how far the later picture has swept in from the west;  v.setMarks(on);  v.setImages({...});  v.dispose()
const VS = `#version 300 es
in vec3 aUvH; in vec3 aNormal; in vec2 aSide; // aSide: x = on a cut face, y = at its bottom
uniform mat4 uMvp; uniform float uScale, uRise, uBase, uFlip;
out vec2 vUv; out vec3 vN; out float vCut, vGap, vY;
void main() {
  float y = aUvH.z * uScale * uRise;
  vCut = aSide.x; vUv = aUvH.xy;
  vN = normalize(vec3(aNormal.x * uRise, aNormal.y, aNormal.z * uRise));
  vY = mix(y, uBase, aSide.y); vGap = y - vY; // depth below the surface, on the cut faces
  gl_Position = uMvp * vec4((aUvH.x - .5) * 2., uFlip > .5 ? 2. * uBase - vY : vY, (aUvH.y - .5) * 2., 1.);
}`;
const FS = `#version 300 es
precision highp float;
in vec2 vUv; in vec3 vN; in float vCut, vGap, vY;
uniform sampler2D uA, uB, uM, uL; uniform highp float uRise, uBase, uFlip; uniform float uSolo; uniform float uTime, uMarks, uClock, uScan, uGrid;
out vec4 o;
void main() {
  if (vCut > 1.5) { // the floor: the block's soft shadow and a faint grid that fades out
    vec2 p = (vUv - .5) * 2., q = max(abs(p - vec2(.07, .07)) - 1., 0.); float far = 1. - smoothstep(1.1, 2.7, length(p));
    vec2 g = abs(fract(p * 2.5) - .5) / fwidth(p * 2.5); float line = (1. - min(min(g.x, g.y), 1.)) * .12 * far, dark = .62 * exp(-length(q) * 5.5);
    o = vec4(vec3(.45, .9, .88) * line, clamp(line + dark, 0., 1.)); return;
  }
  float edge = uTime * 1.02 - .01, now = step(vUv.x, edge);
  vec3 c = mix(texture(uA, vUv).rgb, texture(uB, vUv).rgb, now);
  // Sun from the north-west, as on printed relief maps. uL: how much of it reaches the ground, and how open the sky is above.
  vec2 l = texture(uL, vUv).rg;
  float light = (.6 + .76 * max(dot(normalize(vN), normalize(vec3(-.55, .45, -.45))), 0.) * l.r) * mix(.7, 1., l.g);
  c *= mix(1., light, (1. - vCut) * uRise);
  vec4 m = texture(uM, vUv);
  // One kind of change singled out: the rest goes dark and grey, so even green on green can be seen.
  float solo = uSolo * uMarks * (1. - vCut); c = mix(c, vec3(dot(c, vec3(.3, .55, .15))) * vec3(.36, .44, .47), solo * .92);
  c = mix(c, m.rgb * 1.15 + .12, m.a * solo * (.86 + .14 * sin(uClock * 3.)));
  c = mix(c, m.rgb, m.a * uMarks * (1. - uSolo) * (.6 + .16 * sin(uClock * 3.)) * (1. - vCut));
  // While the ground rises, a fine survey grid shows on it.
  vec2 g = abs(fract(vUv * 20.) - .5) / fwidth(vUv * 20.);
  c = mix(c, vec3(.45, .95, .85), (1. - min(min(g.x, g.y), 1.)) * uGrid * .55 * (1. - vCut));
  // The line where the two dates meet.
  float d = abs(vUv.x - edge);
  c += vec3(.35, 1., .85) * (exp(-d * 260.) * 1.1 + exp(-d * 42.) * .22) * uScan;
  // Cut faces: the ground colour darkening with depth.
  if (vCut > .5) {
    float gap = max(vGap, 0.), bend = sin(vUv.x * 7. + vUv.y * 5.) * .012;
    float bed = .5 + .5 * sin((vY + bend) * 95.) * sin((vY + bend) * 37. + 1.);
    vec3 rock = mix(vec3(.16, .23, .24), vec3(.27, .34, .33), bed) * mix(1., .38, smoothstep(0., .3, gap));
    c = mix(c * .8, rock, smoothstep(.0, .03, gap)) * (abs(vUv.x - .5) > .4999 ? .78 : 1.1);
    c += vec3(.4, .95, .85) * exp(-gap * 210.) * .5; // a lit rim along the cut
  }
  if (uFlip > .5) { if (vCut < .5) discard; float a = .42 * exp(min(uBase - vY, 0.) * 9.); o = vec4(c * a, a); return; }
  o = vec4(c, 1.);
}`;

// Streams: ribbons a few pixels wide laid on the ground, with light running downhill.
const LVS = `#version 300 es
in vec3 aP; in vec3 aQ; in vec2 aS; in vec3 aC; in float aI; // aP → aQ along the stream; aS: side, distance
uniform mat4 uMvp; uniform float uScale, uRise, uPx, uPick; uniform vec2 uView;
out float vSide, vS, vDim; out vec3 vC;
vec4 at(vec3 p) { return uMvp * vec4((p.x - .5) * 2., p.y * uScale * uRise + .012, (p.z - .5) * 2., 1.); }
void main() {
  vec4 c = at(aP), d = at(aQ);
  vec2 dir = (d.xy / d.w - c.xy / c.w) * uView; dir = length(dir) > 1e-5 ? normalize(dir) : vec2(1., 0.);
  float on = uPick < 0. ? .5 : (abs(aI - uPick) < .5 ? 1. : 0.);
  vSide = aS.x; vS = aS.y; vC = aC; vDim = on;
  c.xy += vec2(-dir.y, dir.x) * aS.x * uPx * (.8 + .5 * on) / uView * 2. * c.w; c.z -= .004 * c.w;
  gl_Position = c;
}`;
const LFS = `#version 300 es
precision highp float;
in float vSide, vS, vDim; in vec3 vC; uniform float uFlow, uShow; out vec4 o;
void main() {
  float d = abs(vSide), core = 1. - smoothstep(.34, .5, d), halo = exp(-d * d * 5.) * .4;
  float run = pow(fract(vS * 9. - uFlow), 3.); // brightest at the downhill end of each streak
  float a = clamp(core + halo, 0., 1.) * uShow * mix(.3, 1., smoothstep(0., .5, vDim));
  o = vec4(mix(vC, vec3(1.), run * core * .85) * a, a);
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

// Official debris-flow streams in a township's 5 km box (tools/streams3d.mjs), as lines for the view.
export const RISKS = [['高風險', 'High risk', '#ef4444'], ['中風險', 'Medium risk', '#fb923c'], ['低風險', 'Low risk', '#facc15'], ['持續觀察', 'Watch', '#b8c4cf']];
let streamsP = null;
export async function townStreams(code, en = false) {
  streamsP ||= fetch('data/streams3d.json?v=1').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch((e) => { streamsP = null; throw e; });
  return ((await streamsP).towns[code] || []).map(([r, id, name, village, homes, mark, parts]) => ({ risk: r, id, name, village, homes, mark, parts, color: RISKS[r][2], text: `${name || (en ? 'Unnamed stream' : '未命名野溪')} ${RISKS[r][en ? 1 : 0]}` }));
}

// Worked out once per place: r = sun reaching the ground past the ridges, g = open sky above it.
function skyLight({ n, h }, scale) {
  const out = new Uint8Array(n * n * 4), cell = 2 / (n - 1), y = (r, c) => h[clamp(Math.round(r), 0, n - 1) * n + clamp(Math.round(c), 0, n - 1)];
  const sun = [-.55, -.45].map((q) => q / Math.hypot(.55, .45)), climb = .45 / Math.hypot(.55, .45), dirs = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)]);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const at = h[r * n + c]; let lit = 1, shut = 0;
    for (let s = 1.5; s < 40; s *= 1.22) lit = Math.min(lit, .5 + ((climb * s * cell) - (y(r + sun[1] * s, c + sun[0] * s) - at) * scale) / (s * cell) * 2.6);
    for (const [dx, dz] of dirs) { let up = 0; for (const s of [1.5, 3, 6, 11]) up = Math.max(up, (y(r + dz * s, c + dx * s) - at) * scale / (s * cell)); shut += up / Math.hypot(1, up); }
    const i = (r * n + c) * 4; out[i] = clamp(lit, .12, 1) * 255; out[i + 1] = clamp(1 - shut / 8 * 1.5, 0, 1) * 255; out[i + 3] = 255;
  }
  return out;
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
  const block = idx.length, f = v.length / 8;
  for (const [x, y] of [[-1.5, -1.5], [2.5, -1.5], [-1.5, 2.5], [2.5, 2.5]]) v.push(x, y, 0, 0, 1, 0, 2, 1);
  idx.push(f, f + 1, f + 2, f + 2, f + 1, f + 3);
  return { n, h, block, sky: skyLight({ n, h }, scale), v: new Float32Array(v), idx: new Uint16Array(idx), lo, hi, scale, times, peak: [(top % n) / (n - 1), Math.floor(top / n) / (n - 1), hi - lo], north: h[n >> 1] - lo };
}

const picture = async (src) => { if (typeof src !== 'string') return src; const im = new Image(); im.src = src; await im.decode(); return im; };

export async function createTerrain(host, opt) {
  const { en = false, reduced = false } = opt;
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'low-power' });
  if (!gl) throw new Error('webgl2');
  cv.tabIndex = 0; cv.setAttribute('role', 'img');
  const tags = document.createElement('div'); tags.className = 'tr-tags';
  tags.innerHTML = `<span class="tr-peak"></span><span class="tr-north">${en ? 'N' : '北'}</span><span class="tr-pin" hidden></span><span class="tr-name" hidden></span>`;
  host.append(cv, tags);

  const prog = gl.createProgram();
  for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog); gl.useProgram(prog);
  const U = (k) => gl.getUniformLocation(prog, k), loc = {};
  for (const k of ['uMvp', 'uScale', 'uRise', 'uBase', 'uTime', 'uMarks', 'uClock', 'uScan', 'uGrid', 'uFlip', 'uSolo']) loc[k] = U(k);
  ['uA', 'uB', 'uM', 'uL'].forEach((k, i) => gl.uniform1i(U(k), i));
  const vb = gl.createBuffer(), ib = gl.createBuffer(), tex = [0, 1, 2, 3].map(() => gl.createTexture());
  gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  [['aUvH', 3, 0], ['aNormal', 3, 12], ['aSide', 2, 24]].forEach(([k, n, off]) => { const l = gl.getAttribLocation(prog, k); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 32, off); });
  gl.enable(gl.DEPTH_TEST);
  let S = null; // streams: { gl objects, n, list }, made only when a place has some
  function streams(list) {
    if (!list?.length) { if (S) S.n = 0, S.list = []; return; }
    if (!S) {
      const p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, LVS], [gl.FRAGMENT_SHADER, LFS]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader'); gl.attachShader(p, s); }
      gl.linkProgram(p);
      S = { p, vao: gl.createVertexArray(), vb: gl.createBuffer(), u: {} };
      for (const k of ['uMvp', 'uScale', 'uRise', 'uPx', 'uPick', 'uView', 'uFlow', 'uShow']) S.u[k] = gl.getUniformLocation(p, k);
      gl.bindVertexArray(S.vao); gl.bindBuffer(gl.ARRAY_BUFFER, S.vb);
      [['aP', 3, 0], ['aQ', 3, 12], ['aS', 2, 24], ['aC', 3, 32], ['aI', 1, 44]].forEach(([k, n, off]) => { const l = gl.getAttribLocation(p, k); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 48, off); });
      gl.bindVertexArray(null);
    }
    const v = [], { n, h, lo } = M, high = (x, y) => {
      const a = clamp(x, 0, 1) * (n - 1.001), b = clamp(y, 0, 1) * (n - 1.001), c = a | 0, r = b | 0, fx = a - c, fy = b - r, i = r * n + c;
      return (h[i] * (1 - fx) + h[i + 1] * fx) * (1 - fy) + (h[i + n] * (1 - fx) + h[i + n + 1] * fx) * fy - lo;
    };
    S.list = list.map((l, id) => {
      const path = [];
      for (const part of l.parts) {
        let pts = [];
        for (let i = 0; i + 3 < part.length; i += 2) { // short steps, so the line follows the ground
          const [x0, y0, x1, y1] = part.slice(i, i + 4).map((q) => q / 1000), k = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * n));
          for (let j = i ? 1 : 0; j <= k; j++) { const x = x0 + (x1 - x0) * j / k, y = y0 + (y1 - y0) * j / k; pts.push([x, high(x, y), y]); }
        }
        if (pts[0][1] < pts[pts.length - 1][1]) pts.reverse(); // water runs down
        let s = 0; const c = l.color.match(/\w\w/g).map((q) => parseInt(q, 16) / 255);
        const row = pts.map((p, i) => { if (i) s += Math.hypot(p[0] - pts[i - 1][0], p[2] - pts[i - 1][2]); return { p, q: pts[i + 1] || p.map((e, j) => 2 * e - pts[i - 1][j]), s }; });
        const put = (a, side) => v.push(...a.p, ...a.q, side, a.s, ...c, id);
        for (let i = 1; i < row.length; i++) { const a = row[i - 1], b = row[i]; put(a, -1); put(a, 1); put(b, -1); put(b, -1); put(a, 1); put(b, 1); }
        path.push(pts);
      }
      return { path, text: l.text };
    });
    S.n = v.length / 12; gl.bindBuffer(gl.ARRAY_BUFFER, S.vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  }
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
  let goal = HOME, pick = -1, pin = null, flow = 0, flowTo = 0;
  let settle = false, idleFrom = 0, pulseTo = 0, ratio = 0, slow = 0, still = 0;
  const st = { time: 0, marks: 0, wantMarks: 0, solo: 0, lines: 0, wantLines: 0, rise: 1, grid: 0, scan: 1 };
  let last = null, press = null, lite = false;
  let intro = null, sweep = null, touched = false, before = 0;
  const kick = () => { if (!queued && alive && seen) { queued = true; requestAnimationFrame(frame); } };
  const project = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * .5 + .5) * W, (.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * .5) * H]; };
  const peak = tags.querySelector('.tr-peak'), north = tags.querySelector('.tr-north'), pinEl = tags.querySelector('.tr-pin'), nameEl = tags.querySelector('.tr-name');

  const full = () => Math.min(2, devicePixelRatio || 1);
  const size = (r) => { const w = Math.round(W * r), h = Math.round(H * r); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } };
  function frame(t) {
    queued = false;
    if (!alive || !M) return;
    const gapMs = t - before, dt = Math.min(.05, gapMs / 1000 || 0); before = t;
    // Fewer pixels while moving if the device cannot keep up; full sharpness at rest.
    if (gapMs < 400) { slow = slow * .85 + gapMs * .15; if (slow > 26) lite = true; if (slow > 30 && ratio > .7) { ratio = Math.max(.7, ratio * .75); slow = 16; } }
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
      const da = Math.atan2(Math.sin(goal.az - cam.az), Math.cos(goal.az - cam.az)), k = reduced ? 1 : Math.min(1, dt * 6);
      cam.az += da * k; cam.el += (goal.el - cam.el) * k; cam.dist += (goal.dist - cam.dist) * k; if (Math.abs(da) + Math.abs(goal.el - cam.el) + Math.abs(goal.dist - cam.dist) < .006) settle = false; busy = true;
    } else if (!touched && !intro && !reduced) { // a slow turn that comes to rest: an untouched view must not use the battery
      if (sweep || !idleFrom) idleFrom = t; const k = clamp(1 - (t - idleFrom) / 4000, 0, 1); if (k > 0) { cam.az += .09 * k * dt; busy = true; }
    }
    if (Math.abs(st.wantMarks - st.marks) > .01) { st.marks += (st.wantMarks - st.marks) * Math.min(1, dt * 8); busy = true; } else st.marks = st.wantMarks;
    if (Math.abs(st.wantLines - st.lines) > .01) { st.lines += (st.wantLines - st.lines) * Math.min(1, dt * 6); busy = true; } else st.lines = st.wantLines;
    if (S?.n && st.lines && !reduced) { flow += dt * .9; if (t < flowTo) busy = true; } // runs for a few seconds and whenever the view moves
    if (st.marks && !reduced && t < pulseTo) busy = true; // glows for a few seconds, then stays lit
    draw(t < pulseTo ? t / 1000 : 0, lite && busy);
    clearTimeout(still);
    if (busy) kick(); else if (ratio < full()) still = setTimeout(() => { if (alive && !queued && W) { size(full()); draw(0); } }, 160);
  }
  function draw(clock, plain = false) { // plain: no mirror image, for a slow device while things move
    const mid = M.peak[2] * M.scale * st.rise * .35, d = cam.dist * Math.max(1, 1.02 / (W / H));
    const eye = [Math.sin(cam.az) * Math.cos(cam.el) * d, mid + Math.sin(cam.el) * d, Math.cos(cam.az) * Math.cos(cam.el) * d];
    const m = mul(persp(.72, W / H, .05, 20), look(eye, [0, mid - .06, 0]));
    gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(loc.uMvp, false, m); gl.uniform1f(loc.uScale, M.scale); gl.uniform1f(loc.uRise, st.rise); gl.uniform1f(loc.uBase, -.13);
    gl.uniform1f(loc.uTime, st.time); gl.uniform1f(loc.uMarks, st.marks); gl.uniform1f(loc.uSolo, st.solo); gl.uniform1f(loc.uClock, reduced ? 0 : clock); gl.uniform1f(loc.uGrid, st.grid);
    gl.uniform1f(loc.uScan, st.time > .004 && st.time < .996 ? 1 : 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.uniform1f(loc.uFlip, 0);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, M.block * 2); gl.depthMask(true);
    if (!plain) { gl.uniform1f(loc.uFlip, 1); gl.drawElements(gl.TRIANGLES, M.block, gl.UNSIGNED_SHORT, 0); gl.uniform1f(loc.uFlip, 0); gl.clear(gl.DEPTH_BUFFER_BIT); } // mirrored in the floor
    gl.disable(gl.BLEND);
    gl.drawElements(gl.TRIANGLES, M.block, gl.UNSIGNED_SHORT, 0);
    if (S?.n && st.lines > .01 && st.rise > .5) {
      const u = S.u;
      gl.useProgram(S.p); gl.bindVertexArray(S.vao); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.uniformMatrix4fv(u.uMvp, false, m); gl.uniform1f(u.uScale, M.scale); gl.uniform1f(u.uRise, st.rise); gl.uniform1f(u.uPx, clamp(W / 70, 5.5, 9)); gl.uniform1f(u.uPick, pick);
      gl.uniform2f(u.uView, W, H); gl.uniform1f(u.uFlow, flow); gl.uniform1f(u.uShow, st.lines * (st.rise * 2 - 1));
      gl.drawArrays(gl.TRIANGLES, 0, S.n);
      gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null); gl.useProgram(prog);
    }
    last = m;
    const put = (node, on, p, up) => {
      node.hidden = !on; if (!on) return;
      const [x, y] = project(m, (p[0] - .5) * 2, p[1] * M.scale * st.rise + up, (p[2] - .5) * 2), w = node.offsetWidth;
      node.style.transform = `translate(${clamp(x - w / 2, 4, Math.max(4, W - w - 4)).toFixed(1)}px, ${Math.max(56, y - node.offsetHeight).toFixed(1)}px)`;
    };
    put(pinEl, !!pin && st.rise > .9, pin, .02);
    const chosen = pick >= 0 && st.lines > .3 && S?.list?.[pick];
    put(nameEl, !!chosen, chosen && chosen.path[0][chosen.path[0].length >> 1], .05);
    const [px, py] = project(m, (M.peak[0] - .5) * 2, M.peak[2] * M.scale * st.rise + .02, (M.peak[1] - .5) * 2), [nx, ny] = project(m, 0, M.north * M.scale * st.rise + .03, -1);
    peak.classList.toggle('left', px > W - 84); // near the right edge the height is written on the other side
    peak.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`; north.style.transform = `translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px)`;
    peak.style.opacity = st.rise > .9 ? 1 : 0;
    north.style.opacity = Math.abs(nx - px - 25) < 55 && Math.abs(ny - py) < 26 || chosen ? 0 : ''; // never over the height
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
  cv.addEventListener('pointerdown', (e) => { press = fingers.size ? null : [e.clientX, e.clientY, performance.now()]; fingers.set(e.pointerId, [e.clientX, e.clientY]); cv.setPointerCapture(e.pointerId); touched = true; settle = false; opt.onTouch?.(); cam.vaz = 0; gap = 0; if (intro) { st.rise = 1; st.grid = 0; const d = intro.done; intro = null; d?.(); } });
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
  // A tap on a stream names it; a tap beside them lets go.
  const tap = (e) => {
    const p = press; press = null;
    if (!p || !last || !S?.n || !st.wantLines || performance.now() - p[2] > 500 || Math.hypot(e.clientX - p[0], e.clientY - p[1]) > 8) return;
    const box = cv.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top; let best = 24, hit = -1;
    S.list.forEach((l, i) => l.path.forEach((pts) => pts.forEach((q) => { const [a, b] = project(last, (q[0] - .5) * 2, q[1] * M.scale * st.rise + .012, (q[2] - .5) * 2), d = Math.hypot(a - x, b - y); if (d < best) { best = d; hit = i; } })));
    if (hit !== pick) { api.select(hit, false); opt.onPick?.(hit); }
  };
  cv.addEventListener('pointerup', tap);
  const up = (e) => { fingers.delete(e.pointerId); gap = 0; if (reduced) cam.vaz = 0; kick(); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { if (!big() && !e.ctrlKey) return; e.preventDefault(); touched = true; cam.dist = clamp(cam.dist * Math.exp(e.deltaY * .0012), 1.3, 5); kick(); }, { passive: false });
  cv.addEventListener('keydown', (e) => {
    const f = { ArrowLeft: () => { cam.az -= .12; }, ArrowRight: () => { cam.az += .12; }, ArrowUp: () => { cam.el = clamp(cam.el + .08, .22, 1.45); }, ArrowDown: () => { cam.el = clamp(cam.el - .08, .22, 1.45); }, '+': () => { cam.dist = clamp(cam.dist * .88, 1.3, 5); }, '-': () => { cam.dist = clamp(cam.dist / .88, 1.3, 5); } }[e.key];
    if (f) { e.preventDefault(); e.stopPropagation(); touched = true; f(); kick(); }
  });
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); alive = false; opt.onLost?.(); });

  const api = {
    async setImages({ heights, a, b, marks, sizeKm, name = '', lines, pin: at }) {
      const [A, B, C] = await Promise.all([picture(a), picture(b), marks ? picture(marks) : null]);
      if (!alive) return;
      M = mesh(heights, sizeKm);
      gl.bufferData(gl.ARRAY_BUFFER, M.v, gl.STATIC_DRAW); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M.idx, gl.STATIC_DRAW);
      st.solo = 0; pick = -1; goal = HOME; gl.bindBuffer(gl.ARRAY_BUFFER, vb); streams(lines);
      pin = at ? [at.u, heights.h[Math.round(at.v * (heights.n - 1)) * heights.n + Math.round(at.u * (heights.n - 1))] - M.lo, at.v] : null; pinEl.textContent = at?.text || '';
      upload(0, A); upload(1, B); upload(2, C, true);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tex[3]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, M.n, M.n, 0, gl.RGBA, gl.UNSIGNED_BYTE, M.sky);
      for (const [k, q] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, q);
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
    setLines(on) { st.wantLines = on ? 1 : 0; if (reduced) st.lines = st.wantLines; flowTo = performance.now() + 9000; before = performance.now(); if (!on) { pick = -1; } kick(); },
    // Name one stream, dim the others and, if asked, look up its valley from below.
    select(i, turn = true) {
      pick = i; flowTo = performance.now() + 6000; before = performance.now(); nameEl.textContent = S?.list?.[i]?.text || '';
      if (i >= 0 && turn) { const q = S.list[i].path[0], a = q[0], b = q[q.length - 1]; goal = { az: Math.atan2(b[0] - a[0], b[2] - a[2]), el: .62, dist: 3.5 }; settle = true; touched = true; cam.vaz = 0; opt.onTouch?.(); }
      kick();
    },
    reset() { goal = HOME; settle = true; cam.vaz = 0; kick(); },
    setMarksImage(c, solo) { upload(2, c, true); st.solo = solo ? 1 : 0; if (solo) st.marks = Math.min(st.marks, .3); before = performance.now(); kick(); },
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
.tr-pin, .tr-name { padding: 5px 9px; border-radius: 12px; font-size: 12.5px; line-height: 1.2; font-weight: 600; white-space: nowrap; max-width: calc(100% - 8px); overflow: hidden; text-overflow: ellipsis; } .tr-tags [hidden] { display: none; }
.tr-pin { background: #fff; color: #0b2229; } .tr-name { background: #04141ae6; border: 1px solid #ffffff40; }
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
export function mountStage(place, { load, en = false, auto = false, fixed = false, onClose, onPick }) {
  const T = (zh, e) => (en ? e : zh), reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.getElementById('tr-css')) document.head.insertAdjacentHTML('beforeend', `<style id="tr-css">${CSS}</style>`);
  const el = document.createElement('section');
  el.className = 'tr'; el.setAttribute('aria-label', T('立體地形', '3D ground view'));
  el.innerHTML = `<div class="tr-view"><p class="tr-wait" role="status">${T('正在立起地形…', 'Raising the ground…')}</p></div>
    <div class="tr-top"><button type="button" data-k="reset" hidden style="margin-right:auto">${T('重設視角', 'Reset view')}</button><button type="button" data-k="big">${T('放大', 'Enlarge')}</button><button type="button" data-k="close">${T('回到平面', 'Back to flat')}</button></div>
    <div class="tr-bar"><div class="tr-time"><span></span><input type="range" min="0" max="100" value="0" step="0.5" aria-label="${T('時間：從之前到之後', 'Time: from before to after')}"><span></span></div>
    <div class="tr-acts"><button type="button" data-k="play">${T('重播', 'Replay')}</button><button type="button" data-k="mark" aria-pressed="false">${T('標出變化', 'Highlight')}</button><button type="button" data-k="lines" aria-pressed="false" hidden></button><p class="tr-note"></p></div></div>`;
  place.append(el);
  if (fixed) el.querySelector('[data-k=close]').remove(); // the page has no flat version to go back to
  const $ = (q) => el.querySelector(q), wait = $('.tr-wait'), range = $('input'), [la, lb] = el.querySelectorAll('.tr-time span');
  let view = null, gone = false, turn = 0, lone = false;
  const show = (v) => { range.value = v * 100; range.style.setProperty('--v', `${v * 100}%`); la.classList.toggle('on', v < .5); lb.classList.toggle('on', v >= .5); };
  // Opened by itself: fall back to the flat pictures without a message.
  const fail = () => { if (auto) { close(); return; } wait.hidden = false; wait.textContent = T('這台裝置或目前的網路無法顯示立體地形。', 'The 3D view cannot be shown on this device or connection.'); };
  const close = (user = false) => { if (gone) return; gone = true; if (el.classList.contains('tr-big')) enlarge(false); view?.dispose(); el.remove(); onClose?.(user); };
  const enlarge = (on) => {
    el.classList.toggle('tr-big', on); document.documentElement.style.overflow = on ? 'hidden' : '';
    $('[data-k=big]').textContent = on ? T('縮小', 'Shrink') : T('放大', 'Enlarge'); if (!fixed) $('[data-k=close]').hidden = on;
    // Everything else is out of reach while it fills the screen.
    for (let n = el; n !== document.body && n.parentElement; n = n.parentElement) for (const x of n.parentElement.children) if (x !== n && !/^(STYLE|SCRIPT)$/.test(x.tagName)) x.inert = on;
  };
  el.addEventListener('click', (e) => {
    const k = e.target.closest('[data-k]')?.dataset.k;
    if (k === 'close') close(true);
    if (k === 'big') enlarge(!el.classList.contains('tr-big'));
    if (k === 'reset') { view?.reset(); e.target.hidden = true; }
    if (k === 'play') view?.play({ rise: false });
    if (k === 'lines') setLines(e.target.getAttribute('aria-pressed') !== 'true');
    if (k === 'mark') { const on = e.target.getAttribute('aria-pressed') !== 'true'; e.target.setAttribute('aria-pressed', String(on)); view?.setMarks(on); }
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el.classList.contains('tr-big')) { e.stopPropagation(); enlarge(false); } else if (e.target === range) e.stopPropagation(); });
  range.addEventListener('input', () => { view?.setTime(range.value / 100); show(range.value / 100); });
  addGuide($('.tr-view'), { root: el, en, rows: [TURN, ZOOM, [['拉時間滑桿', 'Time slider'], ['看以前變成現在', 'From before to after']], [['標出變化', 'Highlight'], ['把有變化的地方上色', 'Colours what changed']], [['放大', 'Enlarge'], ['用整個螢幕看', 'Use the whole screen']]] });
  const setLines = (on) => { $('[data-k=lines]').setAttribute('aria-pressed', String(on)); view?.setLines(on); };
  async function reload() {
    const t = ++turn;
    try {
      const d = await load();
      if (gone || t !== turn) return;
      la.textContent = d.labels[0]; lb.textContent = d.labels[1];
      if (view) await view.setImages(d);
      else {
        const v = await createTerrain($('.tr-view'), { ...d, en, reduced, onTime: show, onLost: fail, onPick, onTouch: () => { $('[data-k=reset]').hidden = false; } });
        if (gone) { v.dispose(); return; }
        view = v;
      }
      if (t !== turn) return;
      if (lone) only(null, d.marks); // another picture: nothing singled out
      wait.hidden = true; $('[data-k=mark]').hidden = !d.marks;
      const many = d.lines?.length || 0, lb3 = $('[data-k=lines]'); lb3.hidden = !many; lb3.textContent = T(`土石流溪流 ${many}`, `Debris streams ${many}`);
      if (many && !lb3.dataset.set) { lb3.dataset.set = 1; setLines(!!d.linesOn); }
      $('.tr-note').textContent = T(`高低放大 ${view.info.times} 倍。高度含建物和樹頂。`, `Heights shown ×${view.info.times}, including roofs and treetops.`);
      view.play();
    } catch (err) { console.warn('3D view', err); if (!gone) fail(); }
  }
  show(0); reload();
  // Light up one kind of change (a canvas) under its own name; without a canvas, everything goes off again.
  function only(cv, all, name = '') { lone = !!cv; const b = $('[data-k=mark]'); b.textContent = cv ? T(`標出：${name}`, `Shown: ${name}`) : T('標出變化', 'Highlight'); b.setAttribute('aria-pressed', String(!!cv)); view?.setMarksImage(cv || all, !!cv); view?.setMarks(!!cv); }
  return { el, reload, close, only, get view() { return view; } };
}
