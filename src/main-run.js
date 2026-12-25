'use strict';
// IPC wiring for run buttons, console streaming, and pause clearing (Electron side).
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { paths } = require('./core/vault');
const { loadVault } = require('./services/vaultstore');   // shared, short-lived copy of the vault (see services/vaultstore.js)
const bus = require('./services/bus');
const runner = require('./core/runner');
const priority = require('./core/priority');
const { parseLine } = require('./core/logparse');
const Lanes = require('./core/lanes');
const QS = require('./core/qslots');
const AutoRuns = require('./core/autoruns');   // V1.3.18: Auto run state shared by every window and the remote link

function register(getWin, getVault) {
  const send = (ch, msg) => { bus.emit(ch, msg); const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, msg); };
  const projects = () => loadVault(getVault()).projects;
  const names = () => projects().map((p) => p.name);
  const stopNames = () => names().concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map(Lanes.laneKey), QS.KEYS.debug, QS.KEYS.vault, handoffKeys());   // Stop also accepts a lane, queue slot or hand-off key
  const A = () => paths(getVault()).AUTOMATION;
  // V1.6.1-2: one key per hand-off that holds a lock ("Handoff env-<date>-<time>-<hex>").
  const handoffKeys = () => { try { return fs.readdirSync(A()).map((f) => /^\.lock-Handoff_env_(\d{8})_(\d{6})_([0-9a-f]{6})$/.exec(f)).filter(Boolean).map((m) => `Handoff env-${m[1]}-${m[2]}-${m[3]}`); } catch { return []; } };
  const safe = (fn) => { try { return fn(); } catch (e) { return { ok: false, error: String(e && e.message || e) }; } };

  const startNow = (raw) => safe(() => {
    // Priority level -> the four override values (relative to each role's own default); buildRunArgs validates them.
    const level = priority.migrate(raw && raw.level);
    const v = loadVault(getVault()), role = (t) => v.agents.find((a) => a.title === t);
    const isTask = !!(raw && QS.isSlotKey(raw.project));
    // V1.2.8 Run until done: pass the learned 5-hour points per dollar so the script can estimate usage between readings.
    const untilDone = !isTask && !!(raw && raw.untilDone);
    // Subagents tab: a General tasks run may name ONE role; it must be a role note that exists right now.
    let taskRole;
    if (isTask && raw.role != null && raw.role !== '') {
      const hit = v.agents.find((a) => a.title === raw.role);
      if (!hit) throw new Error('Unknown role.');
      taskRole = hit.title;
    }
    // V1.2.54: an assistant lane (Subagents tab Deploy): lane 1 to 9, always with a role, at most AGENT_LANES_MAX at once.
    let lane;
    if (isTask && raw.lane != null && raw.lane !== '') {
      if (!/^[1-9]$/.test(String(raw.lane)) || !taskRole) throw new Error('Bad lane.');
      const most = require('./core/agentcount').read(A());   // V1.6.12: the number of agents set in the Agents tab
      if (runner.laneCount() >= most) throw new Error(`${most} assistants are already running (the most at once).`);
      lane = Number(raw.lane);
    }
    const fivePerDollar = untilDone ? (() => { try { const m = require('./main-usage').scaledModel(v.usagePoints || []); return m && m.n ? Math.max(0, m.kFive) : undefined; } catch { return undefined; } })() : undefined;
    const opts = { project: raw && raw.project, dryRun: !!(raw && raw.dryRun), rounds: isTask || untilDone ? undefined : raw && raw.rounds, untilDone, fivePerDollar,
      // Auto: the run script picks a level per step. Manual levels pass the level plus the overrides (forced for every step).
      ...(isTask ? { priority: level === 'auto' ? '' : level, kinds: Array.isArray(raw.kinds) ? raw.kinds : [], role: taskRole, lane, queue: raw.queue, reply: raw.reply } : level === 'auto' ? { priority: 'auto' } : { priority: level, ...priority.overridesFor(level, v.priorityTable, role('Project Manager'), role('Builder')) }) };
    const project = isTask ? runner.jobKey(opts) : opts.project;   // events of a lane or queue slot carry its own key, so they never mix
    const auto = untilDone && !opts.dryRun;
    const pid = runner.startRun(opts, v.projects.map((p) => p.name), A(), (line) => send('run:line', { line, project, event: parseLine(line) }), (r) => {
      if (auto) AutoRuns.remove(project);
      send('run:exit', { ...r, project, dryRun: !!opts.dryRun });
    });
    if (auto) { AutoRuns.add(project); send('vault:changed'); }
    return { ok: true, pid };
  });
  ipcMain.handle('run:start', (_e, raw) => startNow(raw));
  // Deploy: fixed script, only a discovered project name; the confirm happens in the renderer.
  ipcMain.handle('deploy:start', (_e, project) => safe(() => {
    const p = projects().find((x) => x.name === project);
    if (!p || !p.deploy) throw new Error('This project has no Deploy setting.');
    if (p.running || runner.busy(project)) throw new Error('A round is running for this project.');   // busy(): also a run this dashboard started a moment ago
    const pid = runner.startDeploy(project, names(), A(), (line) => send('run:line', { line, project, event: parseLine(line) }), (r) => send('run:exit', { ...r, project }));
    return { ok: true, pid };
  }));
  // Publish live (Netlify): only where publish.can is true; the confirm happens in the renderer.
  // `watch` (V1.5.158, the Publish button of an Inbox message) also gets each line and the end.
  const publishNow = (project, watch) => {
    const all = projects(), p = all.find((x) => x.name === project);
    if (!p || !p.publish || !p.publish.can) throw new Error('This project has no Netlify setup.');
    if (p.deploy) throw new Error('This project uses the Deploy button.');
    if (p.running || p.deploying || runner.busy(project)) throw new Error('A round or deploy is running for this project.');
    const pid = runner.startPublish(project, all.map((x) => ({ name: x.name, dir: x.dir })), (line) => { send('run:line', { line, project, event: null }); if (watch) watch.line(line); }, (r) => { send('run:exit', { ...r, project }); if (watch) watch.exit(r); });
    return { ok: true, pid };
  };
  ipcMain.handle('publish:start', (_e, project) => safe(() => publishNow(project)));
  // Take a published site offline / put it online (R5z55): same safety as Publish live; writes notes/Site State.md on success.
  const siteJob = (project, mode) => {
    const all = projects(), p = all.find((x) => x.name === project);
    if (!p || !p.publish || !p.publish.can) throw new Error('This project has no Netlify setup.');
    if (p.deploy) throw new Error('This project uses the Deploy button.');
    if (p.running || p.deploying || runner.busy(project)) throw new Error('A round or deploy is running for this project.');
    const ss = require('./core/sitestate'), info = all.map((x) => ({ name: x.name, dir: x.dir }));
    const line = (l) => send('run:line', { line: l, project, event: null });
    const exit = (r) => {
      if (r.code === 0 && !r.stopped) {
        try { ss.writeSiteState(p.dir, mode); line(`Site state saved: ${mode}.`); } catch (e) { line('Could not save Site State: ' + e.message); }
        line(mode === 'offline' ? 'Note: taking offline does not erase the site. It only replaces it with an offline page; that page is the only thing that stops traffic.' : 'Note: the site is live again with your latest build.');
      }
      send('run:exit', { ...r, project });
    };
    const pid = mode === 'offline' ? runner.startOffline(project, info, line, exit) : runner.startPublish(project, info, line, exit);
    return { ok: true, pid };
  };
  ipcMain.handle('site:offline', (_e, project) => safe(() => siteJob(project, 'offline')));
  ipcMain.handle('site:online', (_e, project) => safe(() => siteJob(project, 'live')));
  const toConsole =(line, project) => send('run:line', { line, project: project || null, event: null });
  // V1.2.36: the first Stop asks the run to stop at its next safe point (graceful); force (Stop now, or ~60 s) kills it as before.
  ipcMain.handle('run:stop', (_e, project, force) => safe(() => {
    if (typeof project !== 'string' || !stopNames().includes(project)) throw new Error('Unknown project.');
    // The old UI only says 'General tasks': when that slot is idle, its Stop is for the queue that is running.
    if (project === QS.KEYS.general && !runner.busy(project) && !fs.existsSync(path.join(A(), '.lock-General_tasks'))) project = [QS.KEYS.debug, QS.KEYS.vault].find((k) => runner.busy(k)) || project;
    if (!force && runner.requestStop(project, stopNames(), A())) { if (AutoRuns.remove(project)) send('vault:changed'); return { ok: true, graceful: true }; }
    return { ok: runner.stopRun(project, (l) => toConsole(l, project), () => send('vault:changed')) };
  }));
  // Run started outside the dashboard: pid from the lock file, only node.exe is stopped.
  ipcMain.handle('run:stopExternal', (_e, project, force) => safe(() => {
    if (!force && runner.requestStop(project, stopNames(), A())) { if (AutoRuns.remove(project)) send('vault:changed'); return { ok: true, graceful: true }; }
    runner.stopExternal(project, stopNames(), A(), (l) => toConsole(l, project), () => send('vault:changed'));
    return { ok: true };
  }));

  ipcMain.handle('run:clearLock', (_e, project) => safe(() => {
    runner.clearLock(project, names(), A());
    send('vault:changed');
    return { ok: true };
  }));

  ipcMain.handle('run:clearPause', (_e, project) => safe(() => {
    const p = projects().find((x) => x.name === project);
    if (!p) throw new Error('Unknown project.');
    fs.unlinkSync(path.join(A(), `PAUSED-${p.slug}.txt`));
    return { ok: true };
  }));
  return { start: startNow, publish: publishNow };   // V1.5.113: the nightly Vault check starts its run the same way as the button
}

module.exports = { register };
