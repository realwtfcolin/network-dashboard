'use strict';
// V1.5.76-1: the one matcher for "Allow also runs the command". Pure: it never runs anything and never writes a file
// (the allowlist is only ever written by permit.cjs). The WHOLE string must be exactly one of five shapes, no more:
//   1 npm run <script>   2 npm test   3 npm --prefix <subfolder> run <script>   4 npm --prefix <subfolder> test
//   5 node Claude/Automation/<file>.mjs
// <script>, <subfolder> and <file> are letters, digits, _ - . only (no leading -, no .., no slashes, no spaces, no colon).
// Anything else (&&, ;, |, >, <, backticks, $(, quotes, flags, other programs) is refused: the caller then behaves as Allow does today.
const fs = require('fs');
const os = require('os');
const path = require('path');

const NAME = '[A-Za-z0-9_][A-Za-z0-9_.-]*';   // no leading "-" or ".", no slash, no space
const SHAPES = [
  { shape: 1, re: new RegExp(`^npm run (${NAME})$`) },
  { shape: 2, re: /^npm test$/ },
  { shape: 3, re: new RegExp(`^npm --prefix (${NAME}) run (${NAME})$`) },
  { shape: 4, re: new RegExp(`^npm --prefix (${NAME}) test$`) },
  { shape: 5, re: new RegExp(`^node Claude/Automation/(${NAME})\\.mjs$`) },
];
const REFUSED = 'Not an allowed command';
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const inside = (root, p) => { const r = path.relative(root, p); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };

/** parse(commandString, { projectDir, vaultRoot }) -> { ok, shape, file, args, cwd } | { ok: false, reason } */
function parse(cmd, ctx) {
  const c = ctx || {};
  if (typeof cmd !== 'string' || !cmd || cmd.length > 200) return { ok: false, reason: REFUSED };
  for (const s of SHAPES) {
    const m = s.re.exec(cmd);
    if (!m) continue;
    const names = m.slice(1);
    if (names.some((n) => n.includes('..'))) return { ok: false, reason: REFUSED };
    if (s.shape === 5) {
      if (!c.vaultRoot) return { ok: false, reason: REFUSED };
      const f = path.join(c.vaultRoot, 'Claude', 'Automation', names[0] + '.mjs');
      if (!isFile(f)) return { ok: false, reason: 'That script does not exist in Claude/Automation' };
      return { ok: true, shape: 5, file: 'node', args: [`Claude/Automation/${names[0]}.mjs`], cwd: c.vaultRoot };
    }
    if (!c.projectDir) return { ok: false, reason: REFUSED };
    if (s.shape === 1) return { ok: true, shape: 1, file: 'npm', args: ['run', names[0]], cwd: c.projectDir };
    if (s.shape === 2) return { ok: true, shape: 2, file: 'npm', args: ['test'], cwd: c.projectDir };
    const sub = path.join(c.projectDir, names[0]);
    if (!inside(c.projectDir, sub) || !isDir(sub)) return { ok: false, reason: 'That subfolder does not exist in the project folder' };
    return s.shape === 3
      ? { ok: true, shape: 3, file: 'npm', args: ['--prefix', names[0], 'run', names[1]], cwd: c.projectDir }
      : { ok: true, shape: 4, file: 'npm', args: ['--prefix', names[0], 'test'], cwd: c.projectDir };
  }
  return { ok: false, reason: REFUSED };
}

/** The permission entries of a blocker ("Bash(npm run build)") -> every one must parse, else nothing runs. */
function fromEntries(entries, ctx) {
  const list = (Array.isArray(entries) ? entries : []).map((e) => { const m = /^Bash\((.*)\)$/.exec(String(e)); return m ? m[1] : ''; });
  if (!list.length || list.some((c) => !c)) return { ok: false, commands: list.filter(Boolean), runs: [], reason: REFUSED };
  const runs = list.map((c) => ({ command: c, parsed: parse(c, ctx) }));
  const bad = runs.find((r) => !r.parsed.ok);
  return { ok: !bad, commands: list, runs: bad ? [] : runs.map((r) => ({ command: r.command, ...r.parsed })), reason: bad ? bad.parsed.reason : '' };
}

/** Last lines of output for the card; tokens and secrets are masked before anything is stored or shown. */
function redact(s) {
  return String(s || '')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|sk-[A-Za-z0-9_-]{10,}|xox[abprs]-[A-Za-z0-9-]{10,})/g, '[hidden]')
    .replace(/\b(bearer|token|password|secret|api[_-]?key|authorization)(\s*[:=]\s*|\s+)(?:bearer\s+|basic\s+)?[^\s"']{6,}/gi, '$1$2[hidden]');
}
const lastLines = (text, n) => redact(text).split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter(Boolean).slice(-(n || 12));

function selfTest() {
  const f = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'safecmd-'));
  const proj = path.join(dir, 'proj'), vault = path.join(dir, 'vault');
  fs.mkdirSync(path.join(proj, 'ui'), { recursive: true });
  fs.mkdirSync(path.join(vault, 'Claude', 'Automation'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'Claude', 'Automation', 'until-done.mjs'), '');
  const ctx = { projectDir: proj, vaultRoot: vault };
  const ok = {
    'npm run build': 1, 'npm test': 2, 'npm --prefix ui run build': 3, 'npm --prefix ui test': 4, 'node Claude/Automation/until-done.mjs': 5,
  };
  for (const [c, shape] of Object.entries(ok)) { const r = parse(c, ctx); if (!r.ok || r.shape !== shape) f.push('allowed example refused: ' + c); }
  if (parse('node Claude/Automation/until-done.mjs', ctx).cwd !== vault || parse('npm run build', ctx).cwd !== proj) f.push('wrong cwd');
  const bad = ['npm run build && del x', 'npm run ../x', 'npm --prefix .. test', 'node x.mjs --flag', 'npm run a | b', 'npm run build; x', 'npm run a > b', 'npm run `x`', 'npm run $(x)',
    'npm run "a"', 'npm run build --force', 'npm run -x', 'npm run a/b', 'npm run a:b', 'npm --prefix nope test', 'npm --prefix ui\\.. test', 'npm --prefix C:\\x test', 'npm install', 'npx foo',
    'node Claude/Automation/../x.mjs', 'node Claude/Automation/a/b.mjs', 'node Claude/Automation/missing.mjs', 'node Claude/Automation/until-done.mjs x', 'npm  run build', ' npm test', 'npm test ',
    'npm run build\nnpm test', 'npm run a..b', 'curl x', '', 'Bash(npm test)'];
  for (const c of bad) { const r = parse(c, ctx); if (r.ok) f.push('blocked example allowed: ' + JSON.stringify(c)); }
  if (parse('npm run build', {}).ok || parse(null, ctx).ok) f.push('no project folder must not run');
  const fe = fromEntries(['Bash(npm run build)', 'Bash(npm --prefix ui test)'], ctx);
  if (!fe.ok || fe.runs.length !== 2) f.push('fromEntries: two allowed entries');
  if (fromEntries(['Bash(npm run build)', 'Bash(npm install)'], ctx).ok || fromEntries([], ctx).ok || fromEntries(['npm test'], ctx).ok) f.push('fromEntries: one bad entry must refuse all');
  const rd = lastLines('ok\nAuthorization: Bearer abcdefghijkl\nghp_abcdefghijklmnop done\nlast', 3).join('|');
  if (/abcdefghijkl|ghp_/.test(rd)) f.push('redact: a token was kept');
  // the runner: shell:false, an args array, and no way to reach the allowlist file from there
  let run = ''; try { run = fs.readFileSync(path.join(__dirname, '..', 'main-safecmd.js'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n'); } catch { f.push('main-safecmd.js missing'); }
  if (run && (!/shell:\s*false/.test(run) || /shell:\s*true|\bexec\(|execSync|cmd\.exe|powershell/i.test(run))) f.push('the runner must use spawn with shell:false only');
  if (run && (!/already running/.test(run) || !/A round is running/.test(run) || !/takeAllowed/.test(run))) f.push('the runner must refuse a second run, a run during a round, and a command not just allowed');
  if (run && /allowed-tools|permit\.cjs|writeFileSync|appendFileSync|\.add\(/.test(run)) f.push('the runner must never write the allowlist');
  fs.rmSync(dir, { recursive: true, force: true });
  return f;
}

module.exports = { parse, fromEntries, redact, lastLines, selfTest, REFUSED };
