// Builds data/official-landuse.json from two 內政部 国土利用調查 township CSV files
// (鄉鎮市區統計, 2級分類): an earlier period and a later one.
//
// Usage: node tools/build-official-landuse.mjs <earlier.csv> <later.csv> [--out data/official-landuse.json]
//
// Output: per township, the change in hectares of 建築使用 (built) and 裸露地 (bare ground).
// Columns are matched by header prefix, so the script does not depend on the exact code numbers.
// It has not been run on the real files yet: check the printed column list on the first run.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const out = outIdx >= 0 ? args[outIdx + 1] : 'data/official-landuse.json';
const [fileA, fileB] = args.filter((a, i) => !a.startsWith('--') && (outIdx < 0 || (i !== outIdx && i !== outIdx + 1)));
if (!fileA || !fileB) {
  console.error('Usage: node tools/build-official-landuse.mjs <earlier.csv> <later.csv> [--out file]');
  process.exit(1);
}

// Minimal CSV reader: handles quoted fields and a UTF-8 BOM.
function readCsv(file) {
  let text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const header = rows[0].map((h) => h.trim());
  return { header, rows: rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()]))) };
}

// Sum of all columns whose header starts with the given prefix, in hectares.
function areaHa(rec, prefix, unit) {
  let sum = 0;
  for (const [k, v] of Object.entries(rec)) {
    if (!k.startsWith(prefix) || k.includes('面積單位')) continue;
    const n = Number(String(v).replace(/,/g, ''));
    if (Number.isFinite(n)) sum += n;
  }
  return unit.includes('平方公尺') ? sum / 10000 : sum; // 1 ha = 10,000 m²
}

function load(file) {
  const { header, rows } = readCsv(file);
  const countyCol = header.find((h) => h === '縣市');
  const townCol = header.find((h) => h === '鄉鎮市' || h === '鄉鎮市區');
  if (!countyCol || !townCol) throw new Error(`${file}: missing 縣市 or 鄉鎮市 column`);
  const builtCols = header.filter((h) => h.startsWith('建築使用'));
  const bareCols = header.filter((h) => h.startsWith('裸露地'));
  console.log(`${path.basename(file)}: ${rows.length} rows; built columns: ${builtCols.join(', ') || 'none'}; bare columns: ${bareCols.join(', ') || 'none'}`);
  const byTown = new Map();
  for (const r of rows) {
    const unit = r['面積單位'] || '公頃';
    byTown.set(`${r[countyCol]}|${r[townCol]}`, {
      built: areaHa(r, '建築使用', unit),
      bare: areaHa(r, '裸露地', unit),
    });
  }
  return byTown;
}

const A = load(fileA), B = load(fileB);
const towns = {};
let matched = 0;
for (const [key, b] of B) {
  const a = A.get(key);
  if (!a) continue;
  matched++;
  towns[key] = {
    builtDeltaHa: +(b.built - a.built).toFixed(2),
    bareDeltaHa: +(b.bare - a.bare).toFixed(2),
  };
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ source: '內政部國土利用調查（政府資料開放授權條款第1版）', files: [path.basename(fileA), path.basename(fileB)], towns }, null, 1));
console.log(`matched ${matched} townships → ${out}`);
