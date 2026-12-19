'use strict';
// V1.3.5 (R7d): finished-round notices for the new Overview inbox ("Updates"). Read-only on the vault; the only write is
// the list of cleared notices ("Got it") in the shared settings.json store. A finished round never waits for Colin.
//  overview:updates      newest Round Reports across projects (Result line + plain summary), minus the cleared ones.
//  overview:clearUpdate  remember one notice as cleared.
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { loadVault } = require('./services/vaultstore');
const reports = require('./core/reports');

const MAX = 12, KEEP = 300;
const keyOf = (project, file) => `${project}|${file}`;
const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });

// The plain line under the report title ("V1.3.4 did not finish: ..."), or ''.
function plainSummary(text) {
  const lines = String(text || '').split(/\r?\n/);
  const h = lines.findIndex((l) => /^#\s/.test(l));
  for (const l of lines.slice(h + 1)) {
    const t = l.trim();
    if (!t) continue;
    if (/^(\*\*|#|Project:|---)/.test(t)) return '';
    return t.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => b || a).slice(0, 300);
  }
  return '';
}

// settings: { read(): object, update(fn) }, the shared settings.json store from main.js.
function register(getVault, settings) {
  const cleared = () => { try { const c = (settings.read() || {}).clearedUpdates; return Array.isArray(c) ? c : []; } catch { return []; } };

  ipcMain.handle('overview:updates', () => {
    try {
      const v = getVault();
      if (!v) return { ok: true, items: [] };
      const rows = [];
      for (const p of loadVault(v).projects || []) {
        if (p.general || !p.dir) continue;
        for (const r of reports.listReports(p.dir, MAX)) rows.push({ p, r });
      }
      rows.sort((a, b) => (a.r.stamp < b.r.stamp ? 1 : a.r.stamp > b.r.stamp ? -1 : 0));
      const gone = new Set(cleared());
      const items = rows.slice(0, MAX).filter(({ p, r }) => !gone.has(keyOf(p.name, r.file))).map(({ p, r }) => {
        let text = '';
        try { text = fs.readFileSync(path.join(p.dir, 'notes', 'Reports', r.file), 'utf8'); } catch { /* listed a moment ago */ }
        const plain = plainSummary(text);
        const round = r.round || (plain.match(/^(V\d+\.\d+\.\d+|R\w+)\b/) || [, ''])[1];
        return { key: keyOf(p.name, r.file), project: p.name, file: r.file, stamp: r.stamp, round, result: r.result, ok: r.ok, problem: !!r.problem, plain };
      });
      return { ok: true, items };
    } catch (e) { return fail(e); }
  });

  ipcMain.handle('overview:clearUpdate', (_e, key) => {
    try {
      if (typeof key !== 'string' || !key || key.length > 400) throw new Error('Bad notice key.');
      settings.update((s) => { const c = (Array.isArray(s.clearedUpdates) ? s.clearedUpdates : []).filter((k) => k !== key); c.push(key); s.clearedUpdates = c.slice(-KEEP); });
      return { ok: true };
    } catch (e) { return fail(e); }
  });
}

module.exports = { register, plainSummary };
