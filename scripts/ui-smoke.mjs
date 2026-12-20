// UI smoke test: drives the dashboard's Electron app with Playwright (_electron), opens every main tab and saves a screenshot
// of each at 1920x1080, 1366x768 and 1000x700. It uses the app's own read-only `--ui-check` mode (hidden window, throw-away
// userData folder, only read-only IPC, never starts a run and never touches a lock, stop or pause file), so it is safe to run
// while the real dashboard is open. Needs `npm run ui:build` first (it loads dist-ui).
// Usage: node scripts/ui-smoke.mjs [outDir]      (outDir default: <tmp>/nd-ui-smoke)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { _electron } = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'nd-ui-smoke'));
const SIZES = ['1920x1080', '1366x768', '1000x700'];
let bad = 0;
for (const size of SIZES) {
  const dir = path.join(out, size), json = path.join(dir, 'result.json');
  fs.mkdirSync(dir, { recursive: true });
  let code = 'timeout', app = null;
  try {
    app = await _electron.launch({ executablePath: require('electron'), args: [root, '--ui-check', `--out=${json}`, `--shots=${dir}`, `--size=${size}`], cwd: root });
    code = await new Promise((resolve) => { const t = setTimeout(() => resolve('timeout'), 280000); app.process().on('exit', (c) => { clearTimeout(t); resolve(c); }); });
    if (code === 'timeout') { try { await app.close(); } catch {} }
  } catch (e) {
    // the app can finish before Playwright connects (it exits 3 on purpose when it skips); the result file says why
    code = 'exited early';
  }
  let r = null; try { r = JSON.parse(fs.readFileSync(json, 'utf8')); } catch {}
  const shots = fs.readdirSync(dir).filter((f) => f.endsWith('.png'));
  const probs = r ? r.results.filter((x) => !x.ok) : [];
  if (r && r.skipped) { console.log(`${size}: ${r.skipped} (the app's own safeguard; this script never touches lock, stop or pause files)`); bad++; continue; }
  console.log(`${size}: exit ${code}, started ${r ? r.started : 'no result'}, views ${r ? r.results.length : 0}, screenshots ${shots.length}, problem views ${probs.length}${r && r.fatal ? ', fatal: ' + r.fatal : ''}`);
  for (const p of probs) console.log(`   ${p.view}: ${(p.errors || []).concat(p.failed || []).slice(0, 2).join(' | ')}`);
  if (!r || !r.started || shots.length === 0) bad++;
}
console.log(`Screenshots in ${out}`);
process.exit(bad ? 1 : 0);
