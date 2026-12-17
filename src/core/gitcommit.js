'use strict';
// V1.0.35: one-click local commit (git add -A, git commit). Never pushes, forces, resets, amends or deletes.
const { spawnSync } = require('child_process');

const clean = (s) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/[^\w .,:;()/#+'-]/g, '').trim().slice(0, 120);
const countFiles = (porcelain) => String(porcelain || '').split(/\r?\n/).filter((l) => l.trim()).length;
function buildMessage(project, version, summary) {
  const head = `${clean(project)} ${clean(version) || 'N/A'}`.trim();
  return `${head}: ${clean(summary) || 'update'}`;
}
const identityHelp = () => 'Git has no name or email yet. Run these two commands in a terminal, then try again:\n  git config user.name "Your Name"\n  git config user.email "you@example.com"';
const doneText = (n) => `Committed ${n} file${n === 1 ? '' : 's'}`;

const git = (dir, args) => { const r = spawnSync('git', args, { cwd: dir, shell: false, windowsHide: true, encoding: 'utf8', timeout: 30000 }); return { ok: r.status === 0, out: String(r.stdout || ''), err: String(r.stderr || r.stdout || '').trim() }; };

function status(dir) {
  const r = git(dir, ['status', '--porcelain']);
  return r.ok ? { ok: true, changed: countFiles(r.out) } : { ok: false, error: r.err };
}

// locked: a run holds the project lock.
function commit(dir, message, locked) {
  if (locked) return { ok: false, error: 'A round is running. Wait for the run to finish, then commit.' };
  const s = status(dir);
  if (!s.ok) return { ok: false, error: s.err || s.error };
  if (!s.changed) return { ok: true, message: 'Nothing to commit.', changed: 0 };
  const name = git(dir, ['config', 'user.name']), email = git(dir, ['config', 'user.email']);
  if (!name.out.trim() || !email.out.trim()) return { ok: false, error: identityHelp() };
  const msg = clean(message) || buildMessage('', '', '');
  for (const a of [['add', '-A'], ['commit', '-m', msg]]) { const r = git(dir, a); if (!r.ok) return { ok: false, error: r.err }; }
  return { ok: true, message: doneText(s.changed), changed: s.changed };
}

function selfTest() {
  const f = [];
  if (buildMessage('Clip N Farm', 'V1.0.2', 'add chart') !== 'Clip N Farm V1.0.2: add chart') f.push('message basic');
  if (buildMessage('A', '', '') !== 'A N/A: update') f.push('message fallback');
  if (buildMessage('A', 'V1', 'x\n$(rm -rf)`').includes('`')) f.push('message unsafe chars');
  if (countFiles(' M a\n?? b\n\n') !== 2 || countFiles('') !== 0) f.push('count');
  if (!/user\.name/.test(identityHelp()) || !/user\.email/.test(identityHelp())) f.push('identity help');
  if (doneText(1) !== 'Committed 1 file' || doneText(3) !== 'Committed 3 files') f.push('done text');
  if (commit('.', 'x', true).ok) f.push('lock not refused');
  return f;
}

module.exports = { buildMessage, countFiles, identityHelp, doneText, status, commit, selfTest };
