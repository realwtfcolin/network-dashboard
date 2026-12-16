// `npm run build` for this project: no bundler, so "build" = syntax check + self-tests.
// 1. node --check on every .js/.mjs file (main.js, preload.js, src/**).
// 2. Every module in src/core/ (plain Node, no Electron imports) may export selfTest() -> array of failure strings.
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const walk = (dir) => (existsSync(dir) ? readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return ['node_modules', 'dist', 'release', '.git'].includes(n) ? [] : walk(p);
  return /\.(c|m)?js$/.test(n) ? [p] : [];
}) : []);

const files = [...['main.js', 'preload.js'].map((f) => join(ROOT, f)).filter(existsSync), ...walk(join(ROOT, 'src'))];
const failures = [];
for (const f of files) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { failures.push(`syntax: ${f}\n${String(e.stderr || e.message).split('\n').slice(0, 6).join('\n')}`); }
}
// Renderer art modules that also run in Node (R6a avatars).
const artTests = [join(ROOT, 'src', 'renderer', 'art', 'avatars.js')].filter(existsSync);
for (const f of [...walk(join(ROOT, 'src', 'core')), ...artTests]) {
  if (!f.endsWith('.js')) continue;
  try {
    const m = require(f);
    if (typeof m.selfTest === 'function') for (const msg of m.selfTest()) failures.push(`selfTest ${f}: ${msg}`);
  } catch (e) { failures.push(`load: ${f}: ${e.message}`); }
}
if (failures.length) { console.error(failures.join('\n\n')); process.exit(1); }
console.log(`OK: ${files.length} file(s) checked.${files.length ? '' : ' (nothing to check yet)'}`);
