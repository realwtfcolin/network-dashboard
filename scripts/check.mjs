// `npm run build` for this project: no bundler, so "build" = syntax check + self-tests.
// 1. node --check on every .js/.mjs file (main.js, preload.js, src/**).
// 2. Every module in src/core/ (plain Node, no Electron imports) may export selfTest() -> array of failure strings.
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
// A src/core module the window imports must not require() at top level: the page has no require and opens blank.
const UI = join(ROOT, 'src', 'ui');
for (const f of readdirSync(UI, { recursive: true }).filter((n) => /\.tsx?$/.test(n) && !/\.d\.ts$/.test(n))) {
  for (const [, m] of readFileSync(join(UI, f), 'utf8').matchAll(/from '(?:\.\.\/)+core\/([\w-]+)(?:\.js)?'/g)) {
    if (/^(?:const|let|var)\b.*\brequire\(/m.test(readFileSync(join(ROOT, 'src', 'core', m + '.js'), 'utf8'))) failures.push(`ui/${f} imports core/${m}.js, which calls require() at top level: the window would be blank`);
  }
}
for (const f of files) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { failures.push(`syntax: ${f}\n${String(e.stderr || e.message).split('\n').slice(0, 6).join('\n')}`); }
}
// Renderer art modules that also run in Node (R6a avatars).
const artTests = [join(ROOT, 'src', 'renderer', 'art', 'avatars.js')].filter(existsSync);
// 2026-12-18: src/services, src/providers and src/ipc are plain Node too (no Electron imports) and self-test the same way.
const TEST_DIRS = ['core', 'services', 'providers', 'ipc'].flatMap((d) => walk(join(ROOT, 'src', d)));
for (const f of [...TEST_DIRS, ...artTests]) {
  if (!f.endsWith('.js')) continue;
  try {
    const m = require(f);
    if (typeof m.selfTest === 'function') for (const msg of m.selfTest()) failures.push(`selfTest ${f}: ${msg}`);
  } catch (e) { failures.push(`load: ${f}: ${e.message}`); }
}
// V1.0.33: safe-write script self-test.
try {
  const sw = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', 'safe-write.mjs')).href);
  for (const msg of sw.selfTest()) failures.push(`selfTest safe-write: ${msg}`);
} catch (e) { failures.push(`load: safe-write: ${e.message}`); }
// V1.2.8: Run until done stop rules and Owner Inbox summary.
try {
  const ud = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', 'until-done.mjs')).href);
  for (const msg of ud.selfTest()) failures.push(`selfTest until-done: ${msg}`);
} catch (e) { failures.push(`load: until-done: ${e.message}`); }
// V1.2.22: parking (an item fails twice, the queue moves on, no pause file, status not OK).
try {
  const pk = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', 'parking.mjs')).href);
  for (const msg of pk.selfTest()) failures.push(`selfTest parking: ${msg}`);
} catch (e) { failures.push(`load: parking: ${e.message}`); }
// V1.2.28: real usage readings (status-line JSON, stream events, usage-live.json age, Usage Log real line).
try {
  const ul = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', 'usage-live.mjs')).href);
  for (const msg of ul.selfTest()) failures.push(`selfTest usage-live: ${msg}`);
} catch (e) { failures.push(`load: usage-live: ${e.message}`); }
// V1.2.31: the planning step's Inbox move keeps notes added mid-run.
try {
  const ib = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', 'inbox-move.mjs')).href);
  for (const msg of ib.selfTest()) failures.push(`selfTest inbox-move: ${msg}`);
} catch (e) { failures.push(`load: inbox-move: ${e.message}`); }
// V1.2.36: graceful Stop (stop request between items, stop note before exit, force path, no PAUSED file).
try {
  const sr = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', 'stopreq.mjs')).href);
  for (const msg of sr.selfTest()) failures.push(`selfTest stopreq: ${msg}`);
} catch (e) { failures.push(`load: stopreq: ${e.message}`); }
// V1.2.59: an absolute-path vault script denial reads `use the relative form` in the step's WARN text.
try {
  const dn = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', 'denials.mjs')).href);
  for (const msg of dn.selfTest()) failures.push(`selfTest denials: ${msg}`);
} catch (e) { failures.push(`load: denials: ${e.message}`); }
// V1.5.11-5: the runner's UI build rule (UI round builds dist-ui; dry, stopped and failed-check runs do not).
try {
  const ub = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', 'uibuild.mjs')).href);
  for (const msg of ub.selfTest()) failures.push(`selfTest uibuild: ${msg}`);
} catch (e) { failures.push(`load: uibuild: ${e.message}`); }
// V1.5.30-5: "V1.x.x R<n>" report titles (round number resets at a minor or major bump) and no old R-name on the card.
try {
  const rt = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', 'roundtag.mjs')).href);
  for (const msg of rt.selfTest()) failures.push(`selfTest roundtag: ${msg}`);
  const cardSrc = readFileSync(join(ROOT, 'src', 'ui', 'projects', 'model.ts'), 'utf8');
  if (/p\.currentRound\s*\}|\$\{\s*r\s*\}|lastReportInfo\.round\s*\}/.test(cardSrc) || /info\.round/.test(cardSrc)) failures.push('card: an old round id is shown on the card (use roundTag / lastRoundTag)');
} catch (e) { failures.push(`load: roundtag: ${e.message}`); }
// V1.5.45-2: a round with only handed-on items is skipped (CURRENT ROUND moves on); a repeat reuses its report.
try {
  const rr = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', 'round-repeat.mjs')).href);
  for (const msg of rr.selfTest()) failures.push(`selfTest round-repeat: ${msg}`);
} catch (e) { failures.push(`load: round-repeat: ${e.message}`); }
// V1.5.38-5: a report is a summary + "(raw)" pair; writing, archiving and deleting keep the pair together.
// V1.5.162-2: verify-step (the hub's check: line, one fix attempt).
// V1.6.1: handoff (each refusal, a malformed outbox, the start decision; starts no process).
for (const n of ['report-pair', 'archive-reports', 'delete-old', 'verify-step', 'handoff']) {
  try {
    const m = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', n + '.mjs')).href);
    for (const msg of await m.selfTest())failures.push(`selfTest ${n}: ${msg}`);
  } catch (e) { failures.push(`load: ${n}: ${e.message}`); }
}
// V1.5.62: failures never repeat. An end-to-end simulation in a throw-away temp vault with a stub `claude` (never the real vault,
// never a real round): a failing round and a failing task are parked once, give one Debugger line, the next item starts, nothing
// is paused and nothing runs twice; the dashboard's own queue rules then make exactly one Debugger task from that line.
try {
  const fsim = await import(pathToFileURL(join(ROOT, '..', '..', 'Claude', 'Automation', 'failskip-selftest.mjs')).href);
  for (const msg of await fsim.selfTest()) failures.push(`selfTest failskip: ${msg}`);
} catch (e) { failures.push(`load: failskip-selftest: ${e.message}`); }
// V1.0.2: every child-process call in src/ and Automation/ must pass windowsHide (or be marked `visible-window`).
import { readFileSync } from 'node:fs';
const AUTO = join(ROOT, '..', '..', 'Claude', 'Automation');
const SPAWN_RE = /(?<![.\w])(spawn|spawnSync|execFile|execFileSync|execSync|exec)\(/;
for (const f of [...walk(join(ROOT, 'src')), ...walk(AUTO)]) {
  const lines = readFileSync(f, 'utf8').split(/\r?\n/);
  lines.forEach((ln, i) => {
    if (!SPAWN_RE.test(ln) || /^\s*(\/\/|\*)/.test(ln)) return;
    const near = lines.slice(i, i + 4).join('\n');
    if (!/windowsHide|visible-window/.test(near)) failures.push(`windowsHide missing: ${f}:${i + 1}`);
  });
}
// V1.3.x: the new UI must compile. A round's Builder cannot run `npm run ui:build` itself, so this build check does it into a
// temporary folder (never dist-ui): a TypeScript or Vite error in src/ui now fails the round's build check instead of piling up.
import { tmpdir } from 'node:os';
const VITE_JS = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
if (existsSync(join(ROOT, 'src', 'ui', 'vite.config.ts')) && existsSync(VITE_JS)) {
  try {
    execFileSync(process.execPath, [VITE_JS, 'build', '--config', 'src/ui/vite.config.ts', '--outDir', join(tmpdir(), 'nd-ui-check'), '--emptyOutDir'],
      { cwd: ROOT, windowsHide: true, stdio: 'pipe', timeout: 180000 });
  } catch (e) {
    const out = String((e && (e.stderr || e.stdout)) || (e && e.message) || e).replace(/\x1b\[[0-9;]*m/g, '').trim().split(/\r?\n/).slice(-14).join('\n');
    failures.push('new UI does not compile (src/ui):\n' + out);
  }
}
// Vite only strips types; the TypeScript compiler is what finds type errors in src/ui.
const TSC_JS = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
if (existsSync(join(ROOT, 'src', 'ui', 'tsconfig.json')) && existsSync(TSC_JS)) {
  try {
    execFileSync(process.execPath, [TSC_JS, '-p', 'src/ui/tsconfig.json', '--noEmit'], { cwd: ROOT, windowsHide: true, stdio: 'pipe', timeout: 180000 });
  } catch (e) {
    const out = String((e && (e.stdout || e.stderr)) || (e && e.message) || e).trim().split(/\r?\n/).slice(0, 14).join('\n');
    failures.push('new UI has type errors (src/ui):\n' + out);
  }
}
// V1.3.17: data-qa="safe" (the nightly UI check clicks these) must never sit on a Run, Stop, Resume, Approve, Fix, delete... control.
try {
  const { unsafeMarks } = require(join(ROOT, 'src', 'core', 'uicheck.js'));
  const tsx = (dir) => (existsSync(dir) ? readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? tsx(p) : /\.tsx$/.test(n) ? [p] : []; }) : []);
  for (const f of tsx(join(ROOT, 'src', 'ui'))) {
    const bad = unsafeMarks(readFileSync(f, 'utf8'));
    if (bad.length) failures.push(`data-qa="safe" on an unsafe control (${bad.join(', ')}): ${f}`);
  }
} catch (e) { failures.push(`load: uicheck rule: ${e.message}`); }
if (failures.length) { console.error(failures.join('\n\n')); process.exit(1); }
console.log(`OK: ${files.length} file(s) checked.${files.length ? '' : ' (nothing to check yet)'}`);
