// Keeps a compact copy of each weekly screening so pages can show trends.
// Writes data/weekly-history/<YYYY-MM-DD>.json and updates data/weekly-history/index.json.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
const w = JSON.parse(readFileSync('data/weekly.json', 'utf8'));
if (!w.generated || !w.all?.length) { console.log('no weekly data'); process.exit(0); }
const day = w.generated.slice(0, 10);
mkdirSync('data/weekly-history', { recursive: true });
const rows = w.all.map((a) => [a.c, a.haBare ?? null, a.haLoss ?? null, a.haGain ?? null, a.haConc ?? null]);
writeFileSync(`data/weekly-history/${day}.json`, JSON.stringify({ day, windowB: w.windowB, method: w.method, cols: ['c', 'haBare', 'haLoss', 'haGain', 'haConc'], rows }));
const idxPath = 'data/weekly-history/index.json';
const idx = existsSync(idxPath) ? JSON.parse(readFileSync(idxPath, 'utf8')) : [];
if (!idx.includes(day)) idx.push(day);
idx.sort();
writeFileSync(idxPath, JSON.stringify(idx.slice(-104)));
console.log('archived', day, rows.length, 'rows;', idx.length, 'weeks');
