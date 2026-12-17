'use strict';
// IPC `task:add` (Electron side): queue one General task for a role in Tasks.md. Nothing runs.
const { ipcMain } = require('electron');
const path = require('path');
const { loadVault, paths } = require('./core/vault');
const { addTask } = require('./core/tasknote');

function register(getWin, getVault) {
  ipcMain.handle('task:add', (_e, text, role) => {
    try {
      const v = loadVault(getVault());
      if (role != null && !v.agents.some((a) => a.title === role)) throw new Error('Unknown role.');
      const r = addTask(path.join(paths(getVault()).BRAIN, 'notes', 'Tasks.md'), text, role || undefined);
      if (r.ok) setTimeout(() => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('vault:changed'); }, 200);
      return r;
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });
}
module.exports = { register };
