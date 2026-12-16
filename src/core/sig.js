'use strict';
// Cheap vault signature for the refresh safety net: changes whenever something the dashboard shows changes.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { paths } = require('./vault');

const stat = (p) => { try { const s = fs.statSync(p); return `${Math.round(s.mtimeMs)}:${s.size}`; } catch { return '-'; } };
const list = (d) => { try { return fs.readdirSync(d).sort(); } catch { return []; } };

function signature(vault) {
  const P = paths(vault), parts = [];
  parts.push('h=' + stat(path.join(P.AGENTS, 'Handoffs.md')));
  // Open lessons from Project Manager to Vault Librarian: a lesson moving Open to Done changes this even if size and time collide.
  try {
    const ht = fs.readFileSync(path.join(P.AGENTS, 'Handoffs.md'), 'utf8'), op = (ht.split(/^## Done/m)[0] || '');
    parts.push('l=' + (op.match(/^-\s*\d{4}-\d{2}-\d{2}\s*\|\s*from\s+Project Manager\s*\|\s*to\s+Vault Librarian\s*\|\s*lesson\b/gim) || []).length);
  } catch { parts.push('l=-'); }
  parts.push('a=' + list(P.AGENTS).map((n) => n + '@' + stat(path.join(P.AGENTS, n))).join(','));
  parts.push('f=' + list(P.AUTOMATION).filter((n) => /^(PAUSED-|\.lock-)/.test(n)).map((n) => n + '@' + stat(path.join(P.AUTOMATION, n))).join(','));
  parts.push('t=' + stat(path.join(P.BRAIN, 'notes', 'Tasks.md')) + '|' + stat(path.join(P.BRAIN, 'notes', 'Task Log.md')));
  for (const n of list(P.PROJECTS)) {
    const dir = path.join(P.PROJECTS, n);
    if (dir === P.BRAIN || !fs.existsSync(path.join(dir, 'TWEAKS.md'))) continue;
    const rd = path.join(dir, 'notes', 'Reports');
    const newest = list(rd).map((r) => ({ r, t: (() => { try { return fs.statSync(path.join(rd, r)).mtimeMs; } catch { return 0; } })() })).sort((a, b) => b.t - a.t)[0];
    parts.push(`p=${n}|${stat(path.join(dir, 'TWEAKS.md'))}|${stat(path.join(dir, 'notes', 'Inbox.md'))}|${stat(path.join(dir, 'notes', 'Deploy Log.md'))}|${stat(path.join(dir, 'notes', n + '.md'))}|${newest ? newest.r + '@' + stat(path.join(rd, newest.r)) : '-'}`);
  }
  return parts.join('\n');
}

function selfTest() {
  const f = [];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sigtest-'));
  try {
    const P = paths(root);
    fs.mkdirSync(P.AGENTS, { recursive: true }); fs.mkdirSync(P.AUTOMATION, { recursive: true });
    const proj = path.join(P.PROJECTS, 'Demo');
    fs.mkdirSync(path.join(proj, 'notes', 'Reports'), { recursive: true });
    fs.writeFileSync(path.join(P.AGENTS, 'Handoffs.md'), '## Open\n');
    fs.writeFileSync(path.join(proj, 'TWEAKS.md'), '**CURRENT ROUND: none**');
    fs.writeFileSync(path.join(proj, 'notes', 'Inbox.md'), '## New\n');
    const a = signature(root), b = signature(root);
    if (a !== b) f.push('unchanged vault gave a different signature');
    fs.writeFileSync(path.join(proj, 'notes', 'Inbox.md'), '## New\n- a new note\n');
    if (signature(root) === a) f.push('Inbox edit did not change the signature');
    const c = signature(root);
    fs.mkdirSync(path.join(P.PROJECTS, 'Second')); fs.writeFileSync(path.join(P.PROJECTS, 'Second', 'TWEAKS.md'), 'x');
    if (signature(root) === c) f.push('new project folder not noticed');
  } catch (e) { f.push('selftest error: ' + e.message); }
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  return f;
}

module.exports = { signature, selfTest };
