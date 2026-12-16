'use strict';
// IPC for setup check, npm install fix, open Claude, and quick openers (Electron side).
const { ipcMain, shell, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { loadVault } = require('./core/vault');
const runner = require('./core/runner');
const setup = require('./core/setup');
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

  ipcMain.handle('setup:check', () => safe(() => ({ ok: true, rows: setup.checkSetup(getVault()) })));

  ipcMain.handle('setup:fix', (_e, name) => safe(() => {
    const info = projects().map((p) => ({ name: p.name, dir: p.dir, hasPackage: fs.existsSync(path.join(p.dir, 'package.json')) }));
    const pid = runner.npmInstall(name, info, (line) => send('run:line', { line, project: name, event: parseLine(line) }), (r) => send('run:exit', { ...r, project: name, dryRun: false, install: true }));
    return { ok: true, pid };
  }));

  ipcMain.handle('setup:openClaude', () => safe(() => {
    const args = setup.openClaudeArgs(getVault());
    const child = spawn('cmd.exe', args, { shell: false, detached: true, stdio: 'ignore', windowsHide: false });
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  }));

  ipcMain.handle('setup:copyPrompt', () => { clipboard.writeText(CONFIG.STARTUP_PROMPT); return { ok: true }; });

  ipcMain.handle('open:vault', async () => safe(() => { shell.openPath(getVault()); return { ok: true }; }));

  ipcMain.handle('obsidian:status', () => obsStatus(getVault()));

  ipcMain.handle('open:obsidian', () => safe(() => {
    const url = 'obsidian://open?vault=' + encodeURIComponent(path.basename(getVault()));
    if (!url.startsWith('obsidian://')) throw new Error('Only obsidian:// links are allowed.');
    shell.openExternal(url);
    return { ok: true };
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
    return { ok: true, reports: reports.listReports(p.dir) };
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

  // Only new file-open path: a .md file that exists in a discovered project's notes/Reports.
  ipcMain.handle('report:open', async (_e, name, file) => {
    try {
      const p = projects().find((x) => x.name === name);
      if (!p) throw new Error('Unknown project.');
      if (!reports.isSafeReportName(file)) throw new Error('Bad report file name.');
      const full = path.join(p.dir, 'notes', 'Reports', file);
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
}

module.exports = { register };
