// Fast site checks, run by .github/workflows/check.yml on every pull request and on code pushes to main.
// node tools/check.mjs [base-commit]
//   1. every .js / .mjs file parses (node --check)
//   2. every JSON file under data/, every cache/*/meta.json and the manifest parse
//   3. every local src= / href= in the pages, and every file the service worker pre-caches, exists;
//      the township share pages in r/ match data/ (node tools/town-pages.mjs rebuilds them)
//   4. with a base commit: a script or stylesheet that changed has a new ?v= wherever a page loads it
//      (GitHub Pages caches files for 10 minutes, so an old ?v= can mix old and new code; see README "發布新版")
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
process.chdir(root);
const base = process.argv[2];
const errors = [];
const fail = (m) => errors.push(m);
const walk = (dir, test) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
  const p = path.join(dir, d.name);
  if (d.isDirectory()) return d.name === 'node_modules' || d.name.startsWith('.') ? [] : walk(p, test);
  return test(p) ? [p] : [];
});

// 1. scripts parse
const scripts = walk('.', (p) => /\.(m?js)$/.test(p) && !p.startsWith('vendor'));
for (const f of scripts) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { fail(`${f}: does not parse\n${String(e.stderr).trim().split('\n').slice(0, 4).join('\n')}`); }
}

// 2. JSON parses
const json = [...walk('data', (p) => p.endsWith('.json') || p.endsWith('.geojson')), ...walk('cache', (p) => p.endsWith('meta.json')), 'manifest.webmanifest'];
for (const f of json) {
  try { JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { fail(`${f}: not valid JSON (${e.message})`); }
}

// 3. local references exist
const pages = fs.readdirSync('.').filter((f) => f.endsWith('.html'));
const refs = []; // [page, file, version]
for (const page of pages) {
  const html = fs.readFileSync(page, 'utf8');
  for (const m of html.matchAll(/\s(?:src|href)="([^"]+)"/g)) {
    const url = m[1];
    if (/^(?:[a-z]+:|\/\/|#|data:|mailto:)/i.test(url) || /\$\{|'\s*\+/.test(url)) continue; // external, anchor or built in JS
    const [file, query = ''] = url.split('?');
    const clean = decodeURI(file.split('#')[0]).replace(/^\.\//, '');
    if (!clean) continue;
    if (!fs.existsSync(clean)) fail(`${page}: links to ${clean}, which does not exist`);
    else refs.push([page, clean, (query.match(/(?:^|&)v=([^&]+)/) || [])[1]]);
  }
}
const sw = fs.readFileSync('sw.js', 'utf8');
const shell = sw.match(/const SHELL = \[([\s\S]*?)\];/);
if (!shell) fail('sw.js: SHELL list not found');
else for (const m of shell[1].matchAll(/'([^']+)'/g)) {
  const f = m[1].split('?')[0];
  if (f !== './' && !fs.existsSync(f)) fail(`sw.js: pre-caches ${f}, which does not exist`);
}

// 3b. township share pages match the data they are built from
try { execFileSync(process.execPath, ['tools/town-pages.mjs', '--check'], { stdio: 'pipe' }); }
catch (e) { fail(String(e.stderr).trim()); }

// 4. changed scripts and stylesheets got a new ?v=
if (base) {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' });
  const changed = new Set(git('diff', '--name-only', base, 'HEAD').split('\n').filter((f) => /\.(js|css)$/.test(f)));
  const versionsAt = (rev, page) => {
    let html = '';
    try { html = git('show', `${rev}:${page}`); } catch { return null; } // page is new
    return new Map([...html.matchAll(/\s(?:src|href)="([^"?#]+)\?([^"]*)"/g)].map((m) => [m[1].replace(/^\.\//, ''), (m[2].match(/(?:^|&)v=([^&]+)/) || [])[1]]));
  };
  for (const [page, file, v] of refs) {
    if (!changed.has(file) || !v) continue;
    const before = versionsAt(base, page);
    if (before && before.get(file) === v) fail(`${page}: ${file} changed but still loads ?v=${v}; give it a new version`);
  }
}

if (errors.length) {
  console.error(`${errors.length} problem(s):\n\n${errors.join('\n\n')}`);
  process.exit(1);
}
console.log(`OK: ${scripts.length} scripts, ${json.length} JSON files, ${refs.length} page references${base ? ', versions checked against ' + base.slice(0, 7) : ''}.`);
