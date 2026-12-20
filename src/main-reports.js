'use strict';
// V1.3.11: the new Reports tab. Read-only on the vault, local window only (never remote).
//  reports:all   Round Reports and Archive reports across projects (newest first): result, plain summary, pass/fail.
//  reports:read  the text of one report (the file must be a safe .md name inside that project's notes/Reports[/Archive]).
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { loadVault } = require('./services/vaultstore');
const reports = require('./core/reports');
const { plainSummary } = require('./main-overview');

const MAX = 400;
const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });

function register(getVault) {
  const projectOf = (name) => {
    const v = getVault();
    return v ? (loadVault(v).projects || []).find((p) => p.name === name && !p.general && p.dir) : null;
  };

  ipcMain.handle('reports:all', () => {
    try {
      const v = getVault();
      if (!v) return { ok: true, items: [] };
      const rows = [];
      for (const p of loadVault(v).projects || []) {
        if (p.general || !p.dir) continue;
        for (const archived of [false, true]) {
          const sub = archived ? 'Archive' : '';
          for (const r of reports.listReports(p.dir, MAX, sub)) {
            let text = '';
            try { text = fs.readFileSync(reports.fullTextPath(path.join(p.dir, 'notes', 'Reports', sub, r.file)), 'utf8'); } catch { /* listed a moment ago */ }
            rows.push({
              key: `${p.name}|${archived ? 'A' : 'R'}|${r.file}`, project: p.name, file: r.file, archived, stamp: r.stamp,
              round: r.round || (plainSummary(text).match(/^(V\d+\.\d+\.\d+|R\w+)\b/) || [, ''])[1],
              result: r.result, ok: !!r.ok, problem: !!r.problem, plain: plainSummary(text) || r.summary,
              needs: archived ? '' : (() => { try { return require('./core/reportsummary').needsLine(text); } catch { return ''; } })(),   // V1.5.38-4: for the run-end notice
            });
          }
        }
      }
      rows.sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0));
      return { ok: true, items: rows.slice(0, MAX) };
    } catch (e) { return fail(e); }
  });

  ipcMain.handle('reports:read', (_e, name, file, archived) => {
    try {
      const p = projectOf(name);
      if (!p) throw new Error('Unknown project.');
      if (!reports.isSafeReportName(file)) throw new Error('Bad report file name.');
      const fp = path.join(p.dir, 'notes', 'Reports', archived === true ? 'Archive' : '', file);
      const text = fs.readFileSync(fp, 'utf8'), rp = reports.fullTextPath(fp);
      // V1.5.38-4: text is the main file (the summary when there is a pair); raw is the "(raw)" half, or the same text for old reports.
      const raw = rp === fp ? text : fs.readFileSync(rp, 'utf8');
      return { ok: true, text: text.slice(0, 400000), raw: raw.slice(0, 400000), paired: rp !== fp };
    } catch (e) { return fail(e); }
  });
}

module.exports = { register };
