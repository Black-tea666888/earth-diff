// Rebuild data/agri/index.json from every data/agri/<event>.json (run after pulling, so parallel runs never conflict).
import fs from 'node:fs';
import path from 'node:path';
const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data', 'agri');
const idx = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => {
  const ev = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), t = ev.totals || {};
  return { id: ev.id, name: ev.name, name_en: ev.name_en, start: ev.start, end: ev.end, region: ev.region, towns: ev.towns.length, damagedHa: t.damagedHa, damagedPct: t.damagedPct, baseDamagedPct: t.baseDamagedPct ?? null, floodHa: t.floodHa ?? null, newPct: t.newPct ?? null, generated: ev.generated,
    byTown: Object.fromEntries(ev.towns.map((r) => [r.c, [r.stats.damagedPct, r.base?.damagedPct ?? null, r.stats.floodHa ?? null, r.stats.newPct ?? null, r.stats.bothHa ?? null]])) };
}).sort((a, b) => b.start.localeCompare(a.start));
fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(idx, null, 1) + '\n');
console.log(idx.map((e) => e.id).join(', '));
