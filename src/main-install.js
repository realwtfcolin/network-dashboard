'use strict';
// Runs one Install button click (rules in src/core/installcmd.js). Local window only; never remote.
//  install:run     the command must be written in that parked round's reason or its Inbox line (read here, never trusted from the window)
//  install:status  { status: 'idle' | 'running' | 'done' | 'failed', lines, note } to poll
// spawn with shell:false and an args array; one at a time, never while a round runs, 10 minutes at most. A success is logged in
// Permissions.md and the project's Run Log, and the round is re-queued.
const { ipcMain } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const store = require('./services/vaultstore');
const { rewrite } = require('./services/safewrite');
const { paths } = require('./core/vault');
const I = require('./core/installcmd');
const { lastLines } = require('./core/safecmd');
const { launcher, TIME_LIMIT_MS } = require('./main-safecmd');
const blockers = require('./main-blockers');

let job = null;   // { key, status, command, lines, note }

function register(getVault) {
  const view = (key) => (job && job.key === key ? { status: job.status, command: job.command, lines: job.lines.slice(-12), note: job.note } : { status: 'idle', command: '', lines: [], note: '' });
  const add = (file, line) => { try { rewrite(file, (raw) => raw + (raw.endsWith('\n') ? '' : '\n') + line + '\n'); } catch { /* the window still shows the result */ } };
  ipcMain.handle('install:status', (_e, project, round) => ({ ok: true, ...view(`${project}|${round}`) }));
  ipcMain.handle('install:run', (_e, project, round, command) => {
    try {
      if (job && job.status === 'running') return { ok: false, error: 'An install is already running. Only one at a time.' };
      const v = store.loadVault(getVault());
      if ((v.projects || []).some((p) => p.running)) return { ok: false, error: 'A round is running. Install when it has finished.' };
      const p = (v.projects || []).find((x) => x.name === project && x.dir);
      const found = p && blockers.installsFor(project, round).find((x) => x.command === command);
      if (!found) return { ok: false, error: 'That command is not written for this parked round. Nothing was run.' };
      job = { key: `${project}|${round}`, status: 'running', command: found.show, lines: [], note: '' };
      const mine = job, cwd = found.where === 'vault' ? getVault() : p.dir;
      const when = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
      const finish = (ok, note) => {
        if (mine.status !== 'running') return;
        if (ok) {
          add(path.join(paths(getVault()).BRAIN, 'Permissions.md'), `- ${when().slice(0, 10)} | Installed | \`${found.show}\` | ${project} ${round}, Install button | Colin`);
          const r = blockers.requeueAfterInstall(project, round);
          note = r.ok ? `Installed. ${r.round === round ? round : `${round} (now ${r.round})`} is back in the queue.` : `Installed. ${round} stays parked: ${r.error}`;
        }
        mine.status = ok ? 'done' : 'failed';
        mine.note = note;
        add(path.join(p.dir, 'notes', 'History', 'Run Log.md'), `- ${when()} Install button: ${found.show} (${mine.status})`);
      };
      const L = found.kind === 'npm' ? launcher(found.file, found.args) : { cmd: 'winget', args: found.args };
      const child = spawn(L.cmd, L.args, { cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let timed = false;
      const timer = setTimeout(() => { timed = true; try { child.kill(); } catch { /* already gone */ } }, TIME_LIMIT_MS);
      const take = (d) => { mine.lines.push(...lastLines(d.toString('utf8'), 12)); if (mine.lines.length > 200) mine.lines.splice(0, mine.lines.length - 100); };
      child.stdout.on('data', take); child.stderr.on('data', take);
      child.on('error', (e) => { clearTimeout(timer); finish(false, String((e && e.message) || e)); });
      child.on('close', (code) => { clearTimeout(timer); finish(!timed && code === 0, timed ? 'Stopped: it ran longer than 10 minutes.' : `Exit code ${code}. The round stays parked.`); });
      return { ok: true, ...view(mine.key) };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  });
}

module.exports = { register };
