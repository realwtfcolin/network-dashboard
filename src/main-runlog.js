'use strict';
// V1.0.17: run history (read-only). runlog:list = Run Log.md merged with older Round Reports; runlog:detail = pop-up content for one run.
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { loadVault } = require('./services/vaultstore');   // shared, short-lived copy of the vault
const reports = require('./core/reports');
const RunLog = require('./core/runlog');
const RunSummary = require('./core/runsummary');

function register(_getWin, getVault) {
  const proj = (name) => loadVault(getVault()).projects.find((x) => x.name === name);
  const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

  ipcMain.handle('runlog:list', (_e, name) => {
    try {
      const p = proj(name);
      if (!p) throw new Error('Unknown project.');
      const b = RunLog.build(read(path.join(p.dir, 'notes', 'History', 'Run Log.md')), reports.listReports(p.dir, 500));
      const rounds = require('./core/roundid').roundsIn(read(path.join(p.dir, 'TWEAKS.md')));
      return { ok: true, rounds, entries: b.entries, all: b.all, moreCount: b.moreCount };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  });

  ipcMain.handle('runlog:detail', (_e, name, file) => {
    try {
      const p = proj(name);
      if (!p) throw new Error('Unknown project.');
      const text = file && reports.isSafeReportName(file) ? read(path.join(p.dir, 'notes', 'Reports', file)) : '';
      const lines = text ? RunSummary.buildSummary(text, [], null, null, file) : [];
      const worth = lines.filter((l) => l.tone === 'warn' || l.tone === 'bad').map((l) => l.text.replace(/^.*?\|.*?\|.*?\|\s*/, ''));
      const next = (read(path.join(p.dir, 'TWEAKS.md')).match(/\*\*CURRENT ROUND:\s*([^*]+)\*\*/) || [, ''])[1].trim();
      return { ok: true, lines, worth, next: next || 'none' };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  });
}
module.exports = { register };
