'use strict';
// Startup reattach: runs keep going when the dashboard closes (detached); on start we replay and tail their live log.
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { loadVault, paths } = require('./core/vault');
const { parseLine } = require('./core/logparse');
const R = require('./core/reattach');
const QS = require('./core/qslots');

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const tailing = new Set();
const timers = new Set();   // audit 2026-12-18: tail timers are cleared when the app quits

function register(getWin, getVault) {
  const send = (ch, msg) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, msg); };
  const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };

  ipcMain.handle('run:reattach', () => {
    const v = loadVault(getVault()), A = paths(getVault()).AUTOMATION;
    // V1.5.136-1: the debug and vault queues have their own lock and live log.
    const slotRuns = v.projects.filter((p) => p.general).flatMap((p) => ['debug', 'vault'].map((q) => ({ ...p, name: QS.keyOf(q), slug: `${p.slug}_${q}`, lastReport: null })));
    for (const p of v.projects.concat(slotRuns)) for (const deploy of [false, true]) {
      if (deploy && p.general) continue;
      const base = `${p.slug}${deploy ? '-deploy' : ''}`, lockFile = path.join(A, `.lock-${base}`), logFile = path.join(A, `live-${base}.log`);
      const key = lockFile;
      if (tailing.has(key) || require('./core/runner').busy(p.name)) continue;
      const lockText = read(lockFile);
      const lock = R.readLock(lockText);
      if (lockText == null) continue;
      const st = R.reattachState(lock, lock ? alive(lock.pid) : false, p.lastReport);
      const line = (l) => send('run:line', { line: l, project: p.name, event: parseLine(l) });
      if (st.state === 'running') {
        tailing.add(key);
        const nextLines = R.fileTail(logFile);   // audit 2026-12-18: new bytes only (was: the whole log every 500 ms)
        const pump = () => { try { nextLines().forEach(line); } catch {} };
        pump();
        send('run:line', { line: R.reattachedLine(lock), project: p.name, event: null });
        const timer = setInterval(() => {
          pump();
          if (!alive(lock.pid)) {
            clearInterval(timer); timers.delete(timer); tailing.delete(key); pump();
            send('run:exit', { code: 0, project: p.name, deploy, reattached: true });
            send('vault:changed');
          }
        }, 500);
        timers.add(timer);
      } else if (st.state !== 'none') {
        try { fs.unlinkSync(lockFile); } catch {}
        send('run:line', { line: st.state === 'finished' ? `The run finished while the dashboard was closed. Latest report: ${st.report}` : 'Cleared a stale lock (the run is no longer running).', project: p.name, event: null });
        send('vault:changed');
      }
    }
    return { ok: true };
  });
}

const stopAll = () => { for (const t of timers) clearInterval(t); timers.clear(); tailing.clear(); };

module.exports = { register, stopAll };
