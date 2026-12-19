'use strict';
// V1.2.35: the top-bar Auto run writes one summary line under "## Open" in Agents/Handoffs.md (Owner Inbox).
// Same safe pattern as main-handoff.js: refuse if the file changed while writing, one retry, tmp file + rename.
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { paths } = require('./core/vault');
const { appendOpen, hasOpen, summaryLine } = require('./core/autoall');

const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

function writeOnce(file, line) {
  const before = fs.statSync(file).mtimeMs;
  const cur = fs.readFileSync(file, 'utf8');
  if (hasOpen(cur, line)) return true;   // V1.2.49-4: an identical open line is already there
  const next = appendOpen(cur, line);
  if (next == null) throw new Error('Handoffs.md has no "## Open" section.');
  if (fs.statSync(file).mtimeMs !== before) return false;
  const tmp = file + '.tmp-dashboard';
  fs.writeFileSync(tmp, next, 'utf8');
  fs.renameSync(tmp, file);
  return true;
}

function register(getVault, onChanged) {
  ipcMain.handle('autoall:summary', (_e, st) => {
    try {
      const file = path.join(paths(getVault()).AGENTS, 'Handoffs.md');
      const s = st || {}, arr = (a) => (Array.isArray(a) ? a.map(String) : []);
      const line = summaryLine(today(), { done: arr(s.done), parked: arr(s.parked), failed: arr(s.failed), halt: String(s.halt || ''), label: String(s.label || '').slice(0, 60) });
      if (!writeOnce(file, line) && !writeOnce(file, line)) throw new Error('Handoffs.md kept changing. Nothing was written.');
      if (onChanged) onChanged();
      return { ok: true };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  });
}

module.exports = { register, writeOnce };   // writeOnce: also the hand-off writer of the Roles & Skills tab (V1.3.14)
