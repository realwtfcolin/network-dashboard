'use strict';
// V1.3.15: the new Admin > History tab. Read-only on the vault, local window only (never remote).
//  admin:history  per project: the run timeline (Run Log.md merged with Round Reports) and every WARN, FAILED, parked and
//                 needs-you line found in the Round Reports and Archive, grouped by cause (src/core/admin.js).
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { loadVault } = require('./services/vaultstore');
const { paths } = require('./core/vault');
const reports = require('./core/reports');
const RunLog = require('./core/runlog');
const Admin = require('./core/admin');

const MAX_RUNS = 80, MAX_REPORTS = 200;
const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });
const readSafe = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

// The lock file's process id is the first number in it; a lock whose process is gone is stale.
function lockState(file) {
  let txt;
  try { txt = fs.readFileSync(file, 'utf8'); } catch { return 'none'; }
  const m = txt.trim().match(/^(\d+)\b/);
  if (!m) return 'stale';
  try { process.kill(Number(m[1]), 0); return 'running'; } catch (e) { return e && e.code === 'EPERM' ? 'running' : 'stale'; }
}

function register(getVault) {
  // admin:state: per project, is a run going, is the lock stale, is it paused (read-only; the Controls tab's status line).
  ipcMain.handle('admin:state', () => {
    try {
      const v = getVault();
      if (!v) return { ok: true, projects: [] };
      const A = paths(v).AUTOMATION;
      const projects = (loadVault(v).projects || []).filter((p) => p.slug).map((p) => ({
        name: p.name, slug: p.slug, general: !!p.general, dir: p.dir || '', paused: !!p.paused, pauseText: p.pauseText || null,
        lock: lockState(path.join(A, `.lock-${p.slug}`)),
      }));
      return { ok: true, projects };
    } catch (e) { return fail(e); }
  });

  ipcMain.handle('admin:history', () => {
    try {
      const v = getVault();
      if (!v) return { ok: true, runs: [], groups: [], reportsScanned: 0 };
      const runs = [], rows = [];
      let scanned = 0;
      for (const p of loadVault(v).projects || []) {
        if (p.general || !p.dir) continue;
        const b = RunLog.build(readSafe(path.join(p.dir, 'notes', 'History', 'Run Log.md')), reports.listReports(p.dir, 500));
        for (const e of (b.all || []).slice(0, MAX_RUNS)) {
          runs.push({ project: p.name, stamp: e.stamp, version: e.version, result: e.result, minutes: e.minutes, cost: e.cost, file: e.file || '', usage: null });
        }
        for (const archived of [false, true]) {
          const sub = archived ? 'Archive' : '';
          for (const r of reports.listReports(p.dir, MAX_REPORTS, sub)) {
            const text = readSafe(path.join(p.dir, 'notes', 'Reports', sub, r.file));
            scanned++;
            if (!archived) { const run = runs.find((x) => x.project === p.name && x.file === r.file); if (run) run.usage = Admin.usagePct(text); }
            for (const x of Admin.problemLines(text)) rows.push({ ...x, project: p.name, file: r.file, archived, stamp: r.stamp });
          }
        }
      }
      runs.sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0));
      return { ok: true, runs: runs.slice(0, 300), groups: Admin.group(rows).slice(0, 200), reportsScanned: scanned };
    } catch (e) { return fail(e); }
  });
}

module.exports = { register };
