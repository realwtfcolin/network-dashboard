'use strict';
// V1.5.21: IPC for "Connect GitHub" on a project card (local window only, never in the web transport).
// Fixed argument lists, no shell, no token read or printed, never a push.
const { ipcMain } = require('electron');
const { execFile } = require('child_process');
const gc = require('./core/gitconnect');

// h = { projectDir(dir) -> project, getVault(), busy(project) -> boolean }
function register(h) {
  const run = (cmd, args, cwd, timeout = 60000) => new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout, windowsHide: true, shell: false, maxBuffer: 1024 * 1024 }, (err, out, errOut) => {
      const text = String(errOut || out || (err && err.message) || '').trim().slice(0, 300);
      resolve({ ok: !err, out: String(out || ''), text });
    });
  });
  const guard = (dir) => {
    const p = h.projectDir(dir);
    if (p.running || h.busy(p.name)) throw new Error('A round is running');
    return p;
  };
  const wrap = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } };

  // Local history only: git-manage init (git init, .gitignore, first commit; no remote).
  ipcMain.handle('gh:init', wrap(async (_e, dir) => {
    const p = guard(dir);
    const r = await run('node', ['Claude/Automation/git-manage.mjs', 'init', '--project', p.name], h.getVault());
    return r.ok ? { ok: true, message: 'Local history created.' } : { ok: false, error: r.text || 'Could not create the repository.' };
  }));
  // Is the GitHub CLI installed and signed in? (`gh auth status` prints no token.)
  ipcMain.handle('gh:cliStatus', wrap(async () => {
    const v = await run('gh', ['--version'], h.getVault(), 8000);
    if (!v.ok) return { ok: true, installed: false, signedIn: false };
    const a = await run('gh', ['auth', 'status'], h.getVault(), 15000);
    return { ok: true, installed: true, signedIn: a.ok };
  }));
  ipcMain.handle('gh:create', wrap(async (_e, dir, name, isPublic) => {
    const p = guard(dir);
    const args = gc.createArgs(name, isPublic === true);
    const r = await run('gh', args, p.dir);
    return r.ok ? { ok: true, message: 'Repository created and connected.' } : { ok: false, error: r.text || 'gh could not create the repository.' };
  }));
  ipcMain.handle('gh:addRemote', wrap(async (_e, dir, url) => {
    const p = guard(dir);
    const args = gc.addRemoteArgs(url);
    const has = await run('git', ['remote', 'get-url', 'origin'], p.dir, 8000);
    if (has.ok && has.out.trim()) throw new Error('This project already has a GitHub remote.');
    const r = await run('git', args, p.dir, 15000);
    return r.ok ? { ok: true, message: 'Connected.' } : { ok: false, error: r.text || 'git could not add the remote.' };
  }));
}

module.exports = { register };
