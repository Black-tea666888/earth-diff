// Small SVG outlines for the choropleth maps on hk.html and rank.html:
//   node tools/shapes.mjs   → data/shapes-hk.json, data/shapes-tw.json
// Vertices snap to one shared grid, so neighbours keep exactly the same edge (no gaps or overlaps).
import fs from 'node:fs';

function build(src, out, { units, minArea = 0, clip = null }) {
  const g = JSON.parse(fs.readFileSync(src, 'utf8'));
  const polysOf = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
  const keep = (ring) => !clip || ring.some(([x, y]) => x > clip[0] && x < clip[2] && y > clip[1] && y < clip[3]);
  let w = 180, s = 90, e = -180, n = -90;
  for (const f of g.features) for (const p of polysOf(f)) if (keep(p[0])) for (const [x, y] of p[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  const k = Math.cos(((s + n) / 2) * Math.PI / 180), scale = units / Math.max((e - w) * k, n - s);
  const X = (x) => Math.round((x - w) * k * scale), Y = (y) => Math.round((n - y) * scale);
  const shapes = {};
  for (const f of g.features) {
    let d = '', big = 0, best = null;
    for (const p of polysOf(f)) {
      if (!keep(p[0])) continue;
      for (const [ri, ring] of p.entries()) {
        const pts = [];
        for (const [x, y] of ring) { const q = [X(x), Y(y)], l = pts[pts.length - 1]; if (!l || l[0] !== q[0] || l[1] !== q[1]) pts.push(q); }
        // Drop points in the middle of a straight run (same on both sides of a shared edge).
        const o = pts.filter((q, i) => { const a = pts[i - 1], b = pts[i + 1]; return !a || !b || (q[0] - a[0]) * (b[1] - q[1]) !== (q[1] - a[1]) * (b[0] - q[0]); });
        let a2 = 0; for (let i = 0; i < o.length; i++) { const q = o[i], r = o[(i + 1) % o.length]; a2 += q[0] * r[1] - r[0] * q[1]; }
        a2 = Math.abs(a2) / 2;
        if (o.length < 4 || a2 < minArea) continue;
        d += 'M' + o.slice(0, -1).map((q, i) => (i ? `${q[0] - o[i - 1][0]} ${q[1] - o[i - 1][1]}` : `${q[0]} ${q[1]}l`)).join(' ').replace('l ', 'l').replace(/ -/g, '-') + 'z';
        if (!ri && a2 > big) { big = a2; const xs = o.map((q) => q[0]), ys = o.map((q) => q[1]); best = [Math.round((Math.min(...xs) + Math.max(...xs)) / 2), Math.round((Math.min(...ys) + Math.max(...ys)) / 2)]; }
      }
    }
    if (d) shapes[f.properties.c] = [d, ...best];
  }
  const json = JSON.stringify({ w: X(e), h: Y(s), shapes });
  fs.writeFileSync(out, json);
  console.log(out, Object.keys(shapes).length, 'of', g.features.length, Math.round(json.length / 1024) + ' KB');
}
build('data/hk-districts.geojson', 'data/shapes-hk.json', { units: 900, minArea: 6 });
// Main island and Penghu; Kinmen, Matsu, Dongsha and Lanyu's far neighbours stay in the list only.
build('data/towns-lite.geojson', 'data/shapes-tw.json', { units: 1100, minArea: 1.5, clip: [119.2, 21.8, 122.1, 25.4] });
