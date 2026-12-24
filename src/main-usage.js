'use strict';
// IPC `usage:*` (Electron side). Local files only, no network.
//  usage:log      append one real reading to the central Usage Log note (earlier `est.` lines are replaced), then refit.
//  usage:model    refit (Refresh), roll over passed resets, return model + resets + current bars.
//  usage:setResets  keep each window's next reset time.   usage:tokens  real token counts from the Claude Code session logs (V1.5.0).
const { ipcMain, app } = require('electron');
const fs = require('fs');
const path = require('path');
const { paths } = require('./core/vault');
const { loadVault } = require('./services/vaultstore');   // shared, short-lived copy of the vault
const { formatUsageLine, clamp, parseLine } = require('./core/usagelog');
const M = require('./core/usagemodel');
const A = require('./core/usageattrib');

const modelFile = () => path.join(app.getPath('userData'), 'usage-model.json');
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
// Audit 2026-12-18: the learned usage model is saved through services/jsonstore.js (temp file + rename, and a file that
// cannot be read is kept as a .corrupt copy instead of being silently replaced by an empty model).
let stateStore = null;
const state = () => stateStore || (stateStore = require('./services/jsonstore').createStore(modelFile()));
let reportStore = null;
const reports = () => reportStore || (reportStore = require('./services/jsonstore').createStore(path.join(app.getPath('userData'), 'window-reports.json')));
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
  // [text, project] of the vault's Run Log ('') and each project's.
  const runLogs = (v) => [[read(path.join(paths(getVault()).BRAIN, 'notes', 'History', 'Run Log.md')), ''],
    ...(v.projects || []).filter((p) => !p.general && p.dir).map((p) => [read(path.join(p.dir, 'notes', 'History', 'Run Log.md')), p.name])];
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
  // V1.5.0-2: real token counts from Claude Code's session logs (read-only): per day, per session (run) and per project.
  ipcMain.handle('usage:tokens', () => safe(() => {
    const v = loadVault(getVault());
    const r = require('./core/sessionusage').scan({
      cacheFile: path.join(app.getPath('userData'), 'session-usage-cache.json'),
      projects: (v.projects || []).filter((p) => !p.general).map((p) => ({ name: p.name, dir: p.dir })),
      generalDir: paths(getVault()).BRAIN,
    });
    const runs = runLogs(v).flatMap(([t, n]) => A.runsFrom(t, n));
    const sessions = r.sessions.map((s) => ({ ...s, ran: A.ranFor(s, runs) }));   // V1.5.131-1
    return { ok: true, days: r.days, sessions, projects: r.projects, total: r.total };
  }));
  // V1.3.2-2: read-only data for the new UI's Overview usage row. Log points (real and est.), the newest status-line
  // reading from notes/usage-live.json (any age; the renderer labels stale readings), the saved resets, and which
  // project each round id belongs to (from the `## <round>` headings in each project's TWEAKS.md).
  ipcMain.handle('usage:overview', () => safe(() => {
    const v = loadVault(getVault());
    const raw = (v.usagePoints || []).map((p) => ({ t: p.t, est: !!p.est, five: p.fiveHour, weekly: p.weekly, label: p.label || '', project: p.project || '' }));
    // Lines with no project are named from the run logs (core/usageattrib.js).
    const logs = runLogs(v);
    const runs = logs.flatMap(([t, n]) => A.runsFrom(t, n));
    const pts = A.nameProjects(raw, runs);
    // V1.5.40: the reading plus its state (live, stale, none, error) and when it was written.
    const ls = require('./core/usagelive').liveState(read(path.join(paths(getVault()).BRAIN, 'notes', 'usage-live.json')), Date.now());
    const live = ls.live;
    const realPts = pts.filter((p) => !p.est);
    // V1.5.17-2: a round id listed by more than one project is "Unclear" (the first project no longer wins silently);
    // a log line that names its project (`; project=Name`) overrides this in the UI.
    const roundProject = {};
    for (const p of v.projects || []) {
      if (p.general) continue;
      for (const m of read(path.join(p.dir, 'TWEAKS.md')).matchAll(/^##\s+(R\d+[a-z]*\d*|V\d+\.\d+\.\d+)\b/gm)) {
        if (!roundProject[m[1]]) roundProject[m[1]] = p.name; else if (roundProject[m[1]] !== p.name) roundProject[m[1]] = 'Unclear';
      }
    }
    // V1.5.115: the 5-hour window reports for the Inbox (this call runs every 30 s, so a passed reset is seen soon).
    const W = require('./core/windowreport');
    const win = W.step(reports().read(), { live, points: pts, runs: logs.flatMap(([t, n]) => W.runsIn(t, n)), roundProject }, Date.now());
    if (win.changed) reports().write(win.state);
    return { ok: true, windowReports: win.state.reports, points: pts, live, state: ls.state, lastUpdated: ls.lastUpdated, liveError: ls.liveError, lastRealAt: realPts.length ? realPts[realPts.length - 1].t : null, resets: loadState().resets || { five: null, week: null }, roundProject, projects: (v.projects || []).filter((p) => !p.general).map((p) => p.name) };
  }));
}
module.exports = { register, scaledModel };
