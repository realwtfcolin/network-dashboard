'use strict';
// IPC for setup check, npm install fix, open Claude, and quick openers (Electron side).
const { ipcMain, shell, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { loadVault } = require('./services/vaultstore');   // shared, short-lived copy of the vault
const runner = require('./core/runner');
const setup = require('./core/setup');
const interview = require('./core/interview');
const reports = require('./core/reports');
const obs = require('./core/obsidian');
const { parseLine } = require('./core/logparse');
const { CONFIG } = require('./core/config');

// Read only: Obsidian's obsidian.json plus a tasklist query.
function obsStatus(vault) {
  return new Promise((resolve) => {
    let cfg = { known: false, open: false };
    try {
      const f = path.join(process.env.APPDATA || '', 'obsidian', 'obsidian.json');
      if (fs.existsSync(f)) cfg = obs.parseObsidianConfig(fs.readFileSync(f, 'utf8'), vault);
    } catch {}
    execFile('tasklist', ['/FI', 'IMAGENAME eq Obsidian.exe', '/FO', 'CSV', '/NH'], { timeout: 4000, windowsHide: true }, (err, out) => {
      const running = !err && obs.parseTasklist(out);
      resolve({ running, known: cfg.known, open: cfg.open, state: obs.stateOf(running, cfg) });
    });
  });
}

function register(getWin, getVault) {
  const send = (ch, msg) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, msg); };
  const safe = (fn) => { try { return fn(); } catch (e) { return { ok: false, error: String(e && e.message || e) }; } };
  const projects = () => loadVault(getVault()).projects;
  // Audit 2026-12-18: path checks shared by every handler that takes a folder from the window.
  //  insideVault: an existing FOLDER inside the vault (a file path would make shell.openPath run it).
  //  projectDir: one of the discovered project folders, and nothing else (git and Claude Code only ever act there).
  const same = (a, b) => { const n = (p) => path.resolve(String(p || '')).replace(/[\\/]+$/, ''); return process.platform === 'win32' ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b); };
  const insideVault = (dir) => {
    const vault = getVault(), d = typeof dir === 'string' ? path.resolve(dir) : '';
    const rel = vault && d ? path.relative(vault, d) : '..';
    if (!d || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Folder is outside the vault.');
    let st = null; try { st = fs.statSync(d); } catch { /* missing */ }
    if (!st || !st.isDirectory()) throw new Error('That is not a folder.');
    return d;
  };
  const projectDir = (dir) => {
    const p = typeof dir === 'string' && dir ? projects().find((x) => !x.general && same(x.dir, dir)) : null;
    if (!p) throw new Error('That folder is not one of the projects.');
    return p;
  };

  // Audit 2026-12-18: the two tool checks (node, claude) no longer block the whole app while they run.
  ipcMain.handle('setup:check', async () => { try { return { ok: true, rows: await setup.checkSetupAsync(getVault()) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });

  // V1.0.23: read-only git facts for the startup gate (nothing is committed or pushed).
  ipcMain.handle('setup:git', () => safe(() => {
    // V1.0.29-5: only checks that Git is installed; repo, remote and tree checks run per project (setup:projgit).
    const cp = require('child_process');
    let v; try { v = cp.spawnSync('git', ['--version'], { shell: false, windowsHide: true, encoding: 'utf8', timeout: 4000 }); } catch { v = { status: -1 }; }
    return { ok: true, facts: { installed: v.status === 0 } };
  }));

  // V1.0.29: read-only per-project git facts (own repo = the project folder is the repo top level).
  ipcMain.handle('setup:projgit', () => safe(() => {
    const cp = require('child_process');
    const git = (dir, args) => { try { return cp.spawnSync('git', args, { cwd: dir, shell: false, windowsHide: true, encoding: 'utf8', timeout: 4000 }); } catch { return { status: -1 }; } };
    const norm = (p) => path.resolve(String(p || '')).replace(/\\/g, '/').toLowerCase();
    const list = projects().filter((p) => !p.general).map((p) => {
      const top = git(p.dir, ['rev-parse', '--show-toplevel']);
      const isRepo = top.status === 0 && norm(String(top.stdout).trim()) === norm(p.dir);
      const url = isRepo ? git(p.dir, ['remote', 'get-url', 'origin']) : null;
      const por = isRepo ? git(p.dir, ['status', '--porcelain']) : null;
      return { name: p.name, dir: p.dir, isRepo, hasRemote: !!(url && url.status === 0 && String(url.stdout).trim()), dirty: !!(por && String(por.stdout || '').trim()) };
    });
    return { ok: true, list };
  }));

  // Opens a folder in Explorer, only inside the vault.
  ipcMain.handle('open:folder', (_e, dir) => safe(() => {
    shell.openPath(insideVault(dir));
    return { ok: true };
  }));

  ipcMain.handle('setup:fix',(_e, name) => safe(() => {
    const info = projects().map((p) => ({ name: p.name, dir: p.dir, hasPackage: fs.existsSync(path.join(p.dir, 'package.json')) }));
    const pid = runner.npmInstall(name, info, (line) => send('run:line', { line, project: name, event: parseLine(line) }), (r) => send('run:exit', { ...r, project: name, dryRun: false, install: true }));
    return { ok: true, pid };
  }));

  // V1.5.22: optional { interview: { name, idea } } opens the "Add a project" interview as the first message.
  // The renderer never sends raw prompt text: the message is built here and checked by openClaudeArgs.
  ipcMain.handle('setup:openClaude', (_e, opts) => safe(() => {
    let args;
    if (opts && opts.interview) {
      const name = interview.cleanName(opts.interview.name, projects().map((p) => p.name));
      args = setup.openClaudeArgs(getVault(), interview.firstMessage(name, interview.cleanIdea(opts.interview.idea)));
      // V1.5.27-2: say so when Claude Code is not on PATH (the pop-up keeps "Copy the request")
      const exts = (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';');
      const found = (process.env.PATH || '').split(path.delimiter).some((dir) => dir && exts.some((x) => fs.existsSync(path.join(dir, 'claude' + x.toLowerCase())) || fs.existsSync(path.join(dir, 'claude' + x))));
      if (!found) return { ok: false, error: 'Claude Code was not found on this PC. Use "Copy the request" and paste it into Claude Code yourself.' };
    } else args = setup.openClaudeArgs(getVault());
    const child = spawn('cmd.exe', args, { shell: false, detached: true, stdio: 'ignore', windowsHide: false }); // visible-window: opens Claude Code on purpose
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  }));

  // V1.2.7: visible terminal in a project folder, Claude Code started with the text of notes/Claude Code Prompt.md
  // passed as ONE argument read by PowerShell from the file (never typed into a quoted command line).
  ipcMain.handle('project:openClaude', (_e, dir) => safe(() => {
    const d = projectDir(dir).dir;   // audit 2026-12-18: only a discovered project folder (was: any folder inside the vault)
    if (/["&|<>^%!\r\n]/.test(d)) throw new Error('The project folder name has a character that cannot be passed to a terminal safely.');
    const file = path.join('notes', 'Claude Code Prompt.md');
    if (!fs.existsSync(path.join(d, file))) throw new Error('No notes/Claude Code Prompt.md in this project yet. Ask the Project Manager to save one.');
    // V1.2.28-1: status line = usage-capture.mjs (real usage readings); relative path avoids the apostrophe in the vault name.
    let st = ''; try { st = path.relative(d, require('./core/statusline').ensure(getVault())); } catch {}
    const cmd = `claude ${st && !st.includes("'") ? `--settings '${st}' ` : ''}(Get-Content -Raw -LiteralPath '${file}')`;
    const child = spawn('cmd.exe', ['/c', 'start', 'Claude Code', '/D', d, 'powershell', '-NoExit', '-Command', cmd], { shell: false, detached: true, stdio: 'ignore', windowsHide: false }); // visible-window: opens Claude Code on purpose
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  }));

  // V1.5.95: a plain visible terminal in a project folder (no command is run). Same folder rules as project:openClaude.
  ipcMain.handle('project:openTerminal', (_e, dir) => safe(() => {
    const d = projectDir(dir).dir;
    if (/["&|<>^%!\r\n]/.test(d)) throw new Error('The project folder name has a character that cannot be passed to a terminal safely.');
    const child = spawn('cmd.exe', ['/c', 'start', 'Terminal', '/D', d, 'powershell', '-NoExit'], { shell: false, detached: true, stdio: 'ignore', windowsHide: false }); // visible-window: opens a terminal on purpose
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  }));

  // V1.2.62-3: "Clean old reports" button. Runs the one allowed delete script from the vault root (dry run unless yes === true).
  ipcMain.handle('vault:cleanReports', (_e, yes) => new Promise((resolve) => {
    const vault = getVault();
    const args = ['Claude/Automation/delete-old.mjs', '--json', yes === true ? '--yes' : '--dry'];
    execFile('node', args, { cwd: vault, timeout: 60000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (err, out, errOut) => {
      try { resolve({ ok: true, result: JSON.parse(String(out).trim().split('\n').pop()), yes: yes === true }); }
      catch { resolve({ ok: false, error: String((err && err.message) || errOut || 'No result from delete-old.mjs').slice(0, 300) }); }
    });
  }));

  ipcMain.handle('setup:copyPrompt',() => { clipboard.writeText(CONFIG.STARTUP_PROMPT); return { ok: true }; });

  ipcMain.handle('open:vault', async () => safe(() => { shell.openPath(getVault()); return { ok: true }; }));

  ipcMain.handle('obsidian:status', () => obsStatus(getVault()));

  ipcMain.handle('open:obsidian', () => safe(() => {
    const url = 'obsidian://open?vault=' + encodeURIComponent(path.basename(getVault()));
    if (!url.startsWith('obsidian://')) throw new Error('Only obsidian:// links are allowed.');
    shell.openExternal(url);
    return { ok: true };
  }));

  // GitHub repo link and fetch from a project card (github.com https only; fetch only inside the vault).
  ipcMain.handle('open:repo', (_e, url) => safe(() => {
    if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(String(url || ''))) throw new Error('Only github.com repo links can be opened.');
    shell.openExternal(url);
    return { ok: true };
  }));
  ipcMain.handle('gh:refresh', (_e, dir) => safe(() => {
    return { ok: true, gh: require('./core/githubstatus').fetch(projectDir(dir).dir) };
  }));

  ipcMain.handle('gh:push', (_e, dir) => safe(() => {
    return require('./core/githubstatus').push(projectDir(dir).dir);
  }));

  // V1.0.35: only on click; local add + commit, refused while a run holds the project lock.
  ipcMain.handle('gh:commit', (_e, dir, message) => safe(() => {
    const p = projectDir(dir);   // audit 2026-12-18: `git add -A` + commit only ever runs in a discovered project folder
    const gc = require('./core/gitcommit');
    const r = gc.commit(p.dir, message, !!(p.running || runner.busy(p.name)));
    return { ...r, gh: require('./core/githubstatus').fetch(p.dir) };
  }));
  ipcMain.handle('gh:changed', (_e, dir) => safe(() => {
    return require('./core/gitcommit').status(projectDir(dir).dir);
  }));

  // Live URL link from a project card: https on netlify.app only.
  ipcMain.handle('open:live', (_e, url) => safe(() => {
    if (!require('./core/publish').isSafeLiveUrl(url)) throw new Error('Only https netlify.app links can be opened.');
    shell.openExternal(url);
    return { ok: true };
  }));

  ipcMain.handle('open:reports', (_e, name) => safe(() => {
    const p = projects().find((x) => x.name === name);
    if (!p) throw new Error('Unknown project.');
    shell.openPath(path.join(p.dir, 'notes', 'Reports'));
    return { ok: true };
  }));

  ipcMain.handle('report:list', (_e, name) => safe(() => {
    const p = projects().find((x) => x.name === name);
    if (!p) throw new Error('Unknown project.');
    let tw = ''; try { tw = fs.readFileSync(path.join(p.dir, 'TWEAKS.md'), 'utf8'); } catch { /* none */ }
    return { ok: true, rounds: require('./core/roundid').roundsIn(tw), reports: reports.listReports(p.dir) };
  }));

  // Appends one failure line to that project's notes/Inbox.md (the only vault write of this feature).
  ipcMain.handle('report:send', (_e, name, file) => safe(() => {
    const p = projects().find((x) => x.name === name && !x.general);
    if (!p) throw new Error('Unknown project.');
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    const r = require('./core/failreport').sendReport(p.dir, file, `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`);
    if (r.ok) setTimeout(() => { try { const w = getWin(); if (w) w.webContents.send('vault:changed'); } catch {} }, 200);
    return r;
  }));

  // V1.2.59-3: Fix with Debugger: queue one General task for the Debugger with the report path (Tasks.md, guarded rewrite).
  ipcMain.handle('report:debug', (_e, name, file) => safe(() => {
    const p = projects().find((x) => x.name === name && !x.general);
    if (!p) throw new Error('Unknown project.');
    const r = require('./core/debugfix').queueDebug(path.join(require('./core/vault').paths(getVault()).BRAIN, 'notes', 'Tasks.md'), p.dir, p.name, file);
    if (r.ok) { try { require('./services/vaultstore').invalidate(); } catch {} setTimeout(() => { try { const w = getWin(); if (w) w.webContents.send('vault:changed'); } catch {} }, 200); }
    return r;
  }));

  // Only new file-open path: a .md file that exists in a discovered project's notes/Reports.
  ipcMain.handle('report:open', async (_e, name, file, archived) => {
    try {
      const p = projects().find((x) => x.name === name);
      if (!p) throw new Error('Unknown project.');
      if (!reports.isSafeReportName(file)) throw new Error('Bad report file name.');
      const full = path.join(p.dir, 'notes', 'Reports', archived === true ? 'Archive' : '', file);
      if (!fs.existsSync(full)) throw new Error('Report not found.');
      const vault = getVault();
      const rel = path.relative(vault, full).split(path.sep).join('/');
      const st = await obsStatus(vault);
      let note;
      if (st.state !== 'connected') note = 'Obsidian is not connected, using the default app instead.';
      if (!note && !rel.startsWith('..')) {
        try {
          await shell.openExternal('obsidian://open?vault=' + encodeURIComponent(path.basename(vault)) + '&file=' + encodeURIComponent(rel));
          return { ok: true };
        } catch {}
      }
      const err = await shell.openPath(full);
      if (err) throw new Error(err);
      return { ok: true, note };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });

  // V1.5.21: Connect GitHub (init, gh status, gh repo create, git remote add; never a push).
  require('./main-gitconnect').register({ projectDir, getVault, busy: (name) => runner.busy(name) });
}

module.exports = { register };
