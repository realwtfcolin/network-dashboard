'use strict';
// V1.5.76-2: Allow runs the one safe command the permission asked for (local window only; never remote).
//  safecmd:run     start the already-allowed command(s) of a blocker, once; returns at once with { ok, status: 'running' }
//  safecmd:status  { status: 'idle' | 'running' | 'done' | 'failed', command, lines } for the card to poll
// The command is never taken from the window: it is the exact entry list main-blockers remembered when Allow succeeded, and it is
// parsed again by src/core/safecmd.js (five exact shapes). spawn with shell:false and an args array, never cmd or PowerShell.
// One at a time, refused while a round runs (the project lock files are read, never deleted), 10 minutes at most, no token is stored.
const { ipcMain } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const store = require('./services/vaultstore');
const { rewrite } = require('./services/safewrite');
const S = require('./core/safecmd');
const { takeAllowed } = require('./main-blockers');

const TIME_LIMIT_MS = 10 * 60 * 1000;   // a command that runs longer is stopped
const KEEP_LINES = 12;
let job = null;   // { id, status, command, lines, code, text }

// Node 20.12+ refuses to spawn a .cmd file without a shell, so on Windows npm is started as node + npm-cli.js (still shell:false).
function fromPath(name) {
  for (const d of String(process.env.PATH || '').split(path.delimiter)) { if (d && fs.existsSync(path.join(d, name))) return d; }
  return '';
}
function launcher(file, args) {
  if (process.platform !== 'win32') return { cmd: file, args };
  const nd = fromPath('node.exe');
  if (file === 'node') return { cmd: nd ? path.join(nd, 'node.exe') : 'node.exe', args };
  const nm = fromPath('npm.cmd'), cli = nm ? path.join(nm, 'node_modules', 'npm', 'bin', 'npm-cli.js') : '';
  if (nm && nd && fs.existsSync(cli)) return { cmd: path.join(nd, 'node.exe'), args: [cli, ...args] };
  return { cmd: 'npm.cmd', args };
}

function register(getVault) {
  const logLine = (dir, text) => {
    if (!dir) return;
    try { rewrite(path.join(dir, 'notes', 'History', 'Run Log.md'), (raw) => raw + (raw.endsWith('\n') ? '' : '\n') + text + '\n'); } catch { /* the card still shows the result */ }
  };
  const view = () => (job ? { status: job.status, command: job.command, lines: job.lines.slice(-KEEP_LINES), code: job.code, id: job.id } : { status: 'idle', command: '', lines: [] });

  ipcMain.handle('safecmd:status', (_e, id) => { try { return { ok: true, ...(job && job.id === id ? view() : { status: 'idle', command: '', lines: [] }) }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } });
  ipcMain.handle('safecmd:run', (_e, id) => {
    try {
      if (typeof id !== 'string') throw new Error('Unknown item.');
      if (job && job.status === 'running') return { ok: false, error: 'A command is already running. Only one at a time.' };
      const a = takeAllowed(id);
      if (!a) return { ok: false, error: 'Nothing to run: Allow was not just used on this item.' };
      const v = store.loadVault(getVault());
      if ((v.projects || []).some((p) => p.running)) return { ok: false, error: 'A round is running. Nothing was run; start it from the Run bar later.' };
      const p = (v.projects || []).find((x) => x.name === a.project);
      const plan = S.fromEntries(a.entries, { projectDir: p && p.dir, vaultRoot: getVault() });
      if (!plan.ok) return { ok: false, error: S.REFUSED + (plan.reason && plan.reason !== S.REFUSED ? ': ' + plan.reason : '') };
      job = { id, status: 'running', command: plan.runs.map((r) => r.command).join(' then '), lines: [], code: null };
      const mine = job, dir = p && p.dir;
      logLine(dir, `- ${new Date().toISOString().slice(0, 16).replace('T', ' ')} Allow ran: ${mine.command} (started)`);
      const finish = (ok, note) => {
        if (mine.status !== 'running') return;
        mine.status = ok ? 'done' : 'failed';
        if (note) mine.lines.push(note);
        logLine(dir, `- ${new Date().toISOString().slice(0, 16).replace('T', ' ')} Allow ran: ${mine.command} (${mine.status})`);
      };
      const step = (i) => {
        if (i >= plan.runs.length) return finish(true, '');
        const r = plan.runs[i], L = launcher(r.file, r.args);
        let child;
        try { child = spawn(L.cmd, L.args, { cwd: r.cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return finish(false, String((e && e.message) || e)); }
        let timed = false, over = false;
        const timer = setTimeout(() => { timed = true; try { child.kill(); } catch { /* already gone */ } }, TIME_LIMIT_MS);
        const take = (d) => { mine.lines.push(...S.lastLines(d.toString('utf8'), KEEP_LINES)); if (mine.lines.length > 200) mine.lines.splice(0, mine.lines.length - 100); };
        child.stdout.on('data', take); child.stderr.on('data', take);
        child.on('error', (e) => { clearTimeout(timer); if (!over) { over = true; finish(false, String((e && e.message) || e)); } });
        child.on('close', (code) => {
          clearTimeout(timer); if (over) return; over = true; mine.code = code;
          if (timed) return finish(false, 'Stopped: it ran longer than 10 minutes.');
          if (code === 0) return step(i + 1);
          finish(false, `Exit code ${code}.`);
        });
      };
      step(0);
      return { ok: true, ...view() };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  });
}

module.exports = { register, launcher, TIME_LIMIT_MS };
