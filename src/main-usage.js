'use strict';
// IPC `usage:*` (Electron side). Local files only, no network.
//  usage:log      append one real reading to the central Usage Log note (earlier `est.` lines are replaced), then refit.
//  usage:model    refit (Refresh), roll over passed resets, return model + resets + current bars.
//  usage:setResets  keep each window's next reset time.   usage:estRun  add an `est.` line after a run.   usage:preview  cost-based estimate before a run.
const { ipcMain, app } = require('electron');
const fs = require('fs');
const path = require('path');
const { paths, loadVault } = require('./core/vault');
const { formatUsageLine, clamp } = require('./core/usagelog');
const M = require('./core/usagemodel');

function register(getWin, getVault) {
  const modelFile = () => path.join(app.getPath('userData'), 'usage-model.json');
  const logFile = () => path.join(paths(getVault()).BRAIN, 'notes', 'Usage Log.md');
  const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
  const loadState = () => { try { return JSON.parse(read(modelFile())) || {}; } catch { return {}; } };
  const saveState = (s) => { try { fs.writeFileSync(modelFile(), JSON.stringify(s, null, 2), 'utf8'); } catch {} };
  const changed = () => setTimeout(() => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('vault:changed'); }, 200);
  const header = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `---\ntitle: Usage Log\ntags: [usage]\nupdated: ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}\n---\n\nPart of [[Claude Home]]\n\n# Usage Log\nNumbers Colin reads from the usage page: 5-hour window % and weekly %. Lines marked est. are estimates and are replaced by the next real entry.\n`; };
  const append = (lines) => { const cur = read(logFile()) || header(); fs.writeFileSync(logFile(), cur.replace(/\n*$/, '\n') + lines.join('\n') + '\n', 'utf8'); };
  const points = () => loadVault(getVault()).usagePoints || [];
  const latest = (pts) => pts.length ? pts[pts.length - 1] : null;
  const safe = (fn) => { try { return fn(); } catch (e) { return { ok: false, error: String(e && e.message || e) }; } };

  // Refit, roll over passed resets (writes est. + note lines), save, return the view.
  function refresh() {
    const pts = points();
    const st = loadState();
    st.model = M.fit(pts);
    const l = latest(pts);
    const now = Date.now();
    const notes = [];
    if (l && st.resets && (st.resets.five || st.resets.week)) {
      const r = M.rollover({ five: l.fiveHour, weekly: l.weekly }, st.resets, now);
      if (r.changed) {
        st.resets = r.resets;
        append([M.estLine(new Date(now), r.cur.five, r.cur.weekly, 'after reset')].concat(r.notes.map((n) => M.noteLine(new Date(now), n))));
        notes.push(...r.notes);
        changed();
      }
    }
    saveState(st);
    return { ok: true, model: st.model, learned: M.learnedText(st.model), resets: st.resets || { five: null, week: null }, notes };
  }

  ipcMain.handle('usage:log', (_e, five, weekly) => safe(() => {
    if (!Number.isFinite(Number(five)) || !Number.isFinite(Number(weekly))) throw new Error('Enter two numbers.');
    const f = logFile();
    let cur = read(f) || header();
    cur = cur.split(/\r?\n/).filter((ln) => !M.isEst(ln)).join('\n'); // a real entry replaces earlier estimates
    const line = formatUsageLine(new Date(), clamp(five), clamp(weekly));
    fs.writeFileSync(f, cur.replace(/\n*$/, '\n') + line + '\n', 'utf8');
    changed();
    refresh();
    return { ok: true, line };
  }));
  ipcMain.handle('usage:model', () => safe(refresh));
  ipcMain.handle('usage:setResets', (_e, five, week) => safe(() => {
    const st = loadState();
    const t = (v) => { const n = v ? new Date(v).getTime() : null; return Number.isFinite(n) ? n : null; };
    st.resets = { five: t(five), week: t(week) };
    saveState(st);
    return refresh();
  }));
  // After a round or task run: newest Run Log line with a cost -> `est.` entry; both bars move by the estimate.
  ipcMain.handle('usage:estRun', (_e, name) => safe(() => {
    const p = loadVault(getVault()).projects.find((x) => x.name === name);
    if (!p) return { ok: false, error: 'Unknown project.' };
    const lines = read(path.join(p.dir, 'notes', 'History', 'Run Log.md')).split(/\r?\n/).filter((x) => /^\s*-\s+\d{4}-\d{2}-\d{2}/.test(x));
    const last = lines[lines.length - 1] || '';
    const cols = last.split('|').map((s) => s.trim());
    const cost = M.parseCost(cols[7]);
    const st = loadState();
    if (!last || !cost || st.lastRun === name + '|' + cols[0]) return { ok: true, skipped: true };
    const pts = points(), l = latest(pts), model = st.model || M.fit(pts);
    const e = M.estimate(model, cost);
    if (!e || !l) return { ok: true, skipped: true, why: 'no model yet' };
    append([M.estLine(new Date(), l.fiveHour + e.five, l.weekly + e.week, `after ${cols[1] || name}, ${e.fiveLo}-${e.fiveHi} / ${e.weekLo}-${e.weekHi} points`)]);
    st.lastRun = name + '|' + cols[0];
    saveState(st);
    changed();
    return { ok: true, est: e };
  }));
  // V1.0.32-4: per-run estimate text for the History rows (one string per cost; '' when there is no model or no cost).
  ipcMain.handle('usage:estCosts', (_e, costs) => safe(() => {
    const model = loadState().model || M.fit(points());
    const out = (Array.isArray(costs) ? costs : []).map((c) => { const e = M.estimate(model, M.parseCost(c)); return e ? `usage ~${e.five}% (5h) / ~${e.week}% (week)` : ''; });
    return { ok: true, list: out };
  }));
  ipcMain.handle('usage:preview',(_e, name) => safe(() => {
    const p = loadVault(getVault()).projects.find((x) => x.name === name);
    const costs = p ? read(path.join(p.dir, 'notes', 'History', 'Run Log.md')).split(/\r?\n/).map((ln) => M.parseCost(ln.split('|')[7])).filter((c) => c > 0).slice(-5) : [];
    const avg = costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : 0;
    const st = loadState(), pts = points(), l = latest(pts);
    return { ok: true, text: M.preview(st.model || M.fit(pts), avg, l && { weekly: l.weekly }) };
  }));
}
module.exports = { register };
