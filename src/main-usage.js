'use strict';
// IPC `usage:*` (Electron side). Local files only, no network.
//  usage:log      append one real reading to the central Usage Log note (earlier `est.` lines are replaced), then refit.
//  usage:model    refit (Refresh), roll over passed resets, return model + resets + current bars.
//  usage:setResets  keep each window's next reset time.   usage:estRun  add an `est.` line after a run.   usage:preview  cost-based estimate before a run.
const { ipcMain, app } = require('electron');
const fs = require('fs');
const path = require('path');
const { paths } = require('./core/vault');
const { loadVault } = require('./services/vaultstore');   // shared, short-lived copy of the vault
const { formatUsageLine, clamp, parseLine } = require('./core/usagelog');
const M = require('./core/usagemodel');

const modelFile = () => path.join(app.getPath('userData'), 'usage-model.json');
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
// Audit 2026-12-18: the learned usage model is saved through services/jsonstore.js (temp file + rename, and a file that
// cannot be read is kept as a .corrupt copy instead of being silently replaced by an empty model).
let stateStore = null;
const state = () => stateStore || (stateStore = require('./services/jsonstore').createStore(modelFile()));
const loadState = () => ({ ...state().read() });
const saveState = (s) => { state().write(s); };
// V1.2.26: the fitted model times the recalibration scale learned from real readings.
const scaledModel = (pts, st) => { const s = st || loadState(); return M.scaled(s.model || M.fit(pts || []), s.scale); };
// Cost of the runs since the newest real reading (reset when a newer real reading exists).
const sinceCost = (st, real) => (st.since && real && st.since.at === real.t ? Number(st.since.cost) || 0 : 0);

function register(getWin, getVault) {
  const logFile = () => path.join(paths(getVault()).BRAIN, 'notes', 'Usage Log.md');
  const changed = () => setTimeout(() => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('vault:changed'); }, 200);
  const header = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `---\ntitle: Usage Log\ntags: [usage]\nupdated: ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}\n---\n\nPart of [[Claude Home]]\n\n# Usage Log\nNumbers Colin reads from the usage page: 5-hour window % and weekly %. Lines marked est. are estimates and are replaced by the next real entry.\n`; };
  // Audit 2026-12-18: new lines are appended (was: read the whole note, then write it all back, which could drop a
  // reading a run script logged in between). The note is only written whole when it does not exist yet.
  const append = (lines) => {
    const f = logFile(), cur = read(f), add = lines.join('\n') + '\n';
    if (!cur) { fs.writeFileSync(f, header().replace(/\n*$/, '\n') + add, 'utf8'); return; }
    fs.appendFileSync(f, (cur.endsWith('\n') ? '' : '\n') + add, 'utf8');
  };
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
    const real = M.lastReal(pts);
    return { ok: true, model: scaledModel(pts, st), learned: M.learnedText(st.model), resets: st.resets || { five: null, week: null }, notes, lastRealAt: real ? real.t : null };
  }

  ipcMain.handle('usage:log', (_e, five, weekly) => safe(() => {
    if (!Number.isFinite(Number(five)) || !Number.isFinite(Number(weekly))) throw new Error('Enter two numbers.');
    const f = logFile();
    // V1.2.26-1: compare the real reading with the estimate for this moment and rescale the model.
    const st = loadState(), pts = points(), real = M.lastReal(pts), now = Date.now();
    const est = M.estimateNow(real, scaledModel(pts, st), sinceCost(st, real), now, st.resets);
    st.scale = M.recalibrate(st.scale, est, { fiveHour: clamp(five), weekly: clamp(weekly) });
    let cur = read(f) || header();
    cur = cur.split(/\r?\n/).filter((ln) => !M.isEst(ln)).join('\n'); // a real entry replaces earlier estimates
    const line = formatUsageLine(new Date(now), clamp(five), clamp(weekly));
    fs.writeFileSync(f, cur.replace(/\n*$/, '\n') + line + '\n', 'utf8');
    const p = parseLine(line);
    st.since = { at: p ? p.t : now, cost: 0 };
    saveState(st);
    // V1.2.26-2: a run paused for "log a usage reading" may go on: clear only those pause files.
    try { const A = paths(getVault()).AUTOMATION; for (const n of fs.readdirSync(A)) if (/^PAUSED-.*\.txt$/.test(n) && /log a usage reading/.test(read(path.join(A, n)))) fs.unlinkSync(path.join(A, n)); } catch {}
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
    // V1.2.26-1: the estimate is the newest REAL reading plus all runs since it (never stacked on an earlier estimate).
    const pts = points(), real = M.lastReal(pts), model = scaledModel(pts, st);
    // V1.2.28-3: the run script already logged a fresh REAL reading: recalibrate against it (from the reading before), no est. line.
    // (A reading already calibrated, e.g. typed in before this run, takes the normal est. path below.)
    if (real && Date.now() - real.t <= 10 * 60000 && !(st.since && st.since.at === real.t)) {
      const prev = M.lastReal(pts.filter((x) => x.t < real.t));
      if (prev && M.estimate(model, cost)) st.scale = M.recalibrate(st.scale, M.estimateNow(prev, model, sinceCost(st, prev) + cost, real.t, st.resets), real);
      st.since = { at: real.t, cost: 0 };
      st.lastRun = name + '|' + cols[0];
      saveState(st);
      changed();
      return { ok: true, real: true };
    }
    if (!M.estimate(model, cost) || !real) return { ok: true, skipped: true, why: 'no model yet' };
    const total = sinceCost(st, real) + cost;
    const n = M.estimateNow(real, model, total, Date.now(), st.resets);
    append([M.estLine(new Date(), n.five, n.weekly, `after ${cols[1] || name}: real reading ${M.stampLine(new Date(real.t))} plus about $${total.toFixed(2)} of runs since`)]);
    st.since = { at: real.t, cost: total };
    st.lastRun = name + '|' + cols[0];
    saveState(st);
    changed();
    return { ok: true, est: n };
  }));
  // V1.0.32-4: per-run estimate text for the History rows (one string per cost; '' when there is no model or no cost).
  ipcMain.handle('usage:estCosts', (_e, costs) => safe(() => {
    const model = scaledModel(points());
    const out = (Array.isArray(costs) ? costs : []).map((c) => { const e = M.estimate(model, M.parseCost(c)); return e ? `usage ~${e.five}% (5h) / ~${e.week}% (week)` : ''; });
    return { ok: true, list: out };
  }));
  ipcMain.handle('usage:preview',(_e, name) => safe(() => {
    const p = loadVault(getVault()).projects.find((x) => x.name === name);
    const costs = p ? read(path.join(p.dir, 'notes', 'History', 'Run Log.md')).split(/\r?\n/).map((ln) => M.parseCost(ln.split('|')[7])).filter((c) => c > 0).slice(-5) : [];
    const avg = costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : 0;
    const st = loadState(), pts = points(), l = latest(pts);
    return { ok: true, text: M.preview(scaledModel(pts, st), avg, l && { weekly: l.weekly }) };
  }));
  // V1.3.2-2: read-only data for the new UI's Overview usage row. Log points (real and est.), the newest status-line
  // reading from notes/usage-live.json (any age; the renderer labels stale readings), the saved resets, and which
  // project each round id belongs to (from the `## <round>` headings in each project's TWEAKS.md).
  ipcMain.handle('usage:overview', () => safe(() => {
    const v = loadVault(getVault());
    const pts = (v.usagePoints || []).map((p) => ({ t: p.t, est: !!p.est, five: p.fiveHour, weekly: p.weekly, label: p.label || '' }));
    let live = null;
    try {
      const j = JSON.parse(read(path.join(paths(getVault()).BRAIN, 'notes', 'usage-live.json')) || 'null');
      const n = (x) => (x == null || !Number.isFinite(Number(x)) ? null : Number(x));
      if (j && Number.isFinite(Number(j.at)) && (n(j.five) != null || n(j.weekly) != null)) live = { five: n(j.five), weekly: n(j.weekly), fiveResets: n(j.fiveResets), weekResets: n(j.weekResets), at: Number(j.at) };
    } catch {}
    const roundProject = {};
    for (const p of v.projects || []) {
      if (p.general) continue;
      for (const m of read(path.join(p.dir, 'TWEAKS.md')).matchAll(/^##\s+(R\d+[a-z]*\d*|V\d+\.\d+\.\d+)\b/gm)) if (!roundProject[m[1]]) roundProject[m[1]] = p.name;
    }
    return { ok: true, points: pts, live, resets: loadState().resets || { five: null, week: null }, roundProject, projects: (v.projects || []).filter((p) => !p.general).map((p) => p.name) };
  }));
}
module.exports = { register, scaledModel };
