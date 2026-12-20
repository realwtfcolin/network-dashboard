'use strict';
// V1.5.21: IPC for "Connect GitHub" on a project card (local window only, never in the web transport).
// Fixed argument lists, no shell, no token read or printed, never a push.
const { ipcMain } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const gc = require('./core/gitconnect');
const { detect: detectGh } = require('./core/ghcli');

// h = { projectDir(dir) -> project, getVault(), busy(project) -> boolean }
function register(h) {
  const run = (cmd, args, cwd, timeout = 60000) => new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout, windowsHide: true, shell: false, maxBuffer: 1024 * 1024 }, (err, out, errOut) => {
      const text = String(errOut || out || (err && err.message) || '').trim().slice(0, 300);
      resolve({ ok: !err, out: String(out || ''), text, all: `${out || ''}\n${errOut || ''}` });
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
  // V1.5.56: find gh on PATH or in the standard install folders on every call (no restart after an install).
  // The result holds only state, version, account and a hint (never a token).
  const findGh = () => detectGh((cmd, args, cwd, t) => run(cmd, args, cwd, t).then((r) => ({ ok: r.ok, all: r.all })), h.getVault());
  ipcMain.handle('gh:cliStatus', wrap(async () => {
    const s = await findGh();
    return { ok: true, state: s.state, version: s.version, account: s.account, hint: s.hint, installed: s.state !== 'not-installed', signedIn: s.state === 'ready' };
  }));
  // What the confirm pop-up needs to know before it asks: is this a git repository, is a remote already set, is there a .gitignore. Read only.
  ipcMain.handle('gh:inspect', wrap(async (_e, dir) => {
    const p = h.projectDir(dir);
    const top = await run('git', ['rev-parse', '--is-inside-work-tree'], p.dir, 8000);
    const isRepo = top.ok && /true/.test(top.out);
    let remote = '';
    if (isRepo) { const r = await run('git', ['remote', 'get-url', 'origin'], p.dir, 8000); if (r.ok) remote = r.out.trim(); }
    return { ok: true, isRepo, remote, hasGitignore: fs.existsSync(path.join(p.dir, '.gitignore')) };
  }));
  // opts = { description, confirmed }: nothing runs unless the confirm pop-up set confirmed === true. Never commits, never pushes.
  ipcMain.handle('gh:create', wrap(async (_e, dir, name, isPublic, opts) => {
    const o = opts || {};
    if (o.confirmed !== true) throw new Error('Confirm the repository first.');
    const p = guard(dir);
    const s = await findGh();
    if (s.state !== 'ready') throw new Error(s.state === 'not-installed' ? 'GitHub CLI not installed' : 'GitHub CLI not signed in');
    const description = String(o.description || '').trim();
    const args = gc.createArgs(name, isPublic === true, { source: p.dir, description });
    // Already connected: say so, change nothing (the pop-up offers to link the card instead).
    const top = await run('git', ['rev-parse', '--is-inside-work-tree'], p.dir, 8000);
    const isRepo = top.ok && /true/.test(top.out);
    if (isRepo) {
      const has = await run('git', ['remote', 'get-url', 'origin'], p.dir, 8000);
      if (has.ok && has.out.trim()) return { ok: true, alreadyLinked: true, url: has.out.trim().replace(/\.git$/, ''), message: 'This folder is already connected to GitHub.' };
    } else {
      const init = await run('git', ['init', '--initial-branch=main'], p.dir, 15000);
      if (!init.ok) return { ok: false, error: gc.plainError(init.all) };
    }
    const ig = path.join(p.dir, '.gitignore');
    if (!fs.existsSync(ig)) { try { fs.writeFileSync(ig, gc.GITIGNORE.join('\n') + '\n', { flag: 'wx' }); } catch (e) { if (!e || e.code !== 'EEXIST') return { ok: false, error: gc.plainError(e && e.message) }; } }
    const r = await run(s.exe, args, p.dir);
    if (r.ok) return { ok: true, message: 'Repository created and connected. Not pushed yet.', url: `https://github.com/${s.account}/${name}` };
    return { ok: false, error: gc.plainError(r.all) };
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
