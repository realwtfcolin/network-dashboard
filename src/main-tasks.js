'use strict';
// IPC `task:add` (Electron side): queue one General task for a role in Tasks.md. Nothing runs.
const { ipcMain } = require('electron');
const path = require('path');
const { paths } = require('./core/vault');
const store = require('./services/vaultstore');
const { loadVault } = store;   // shared, short-lived copy of the vault
const { addTask, syncQueue } = require('./core/tasknote');

// V1.2.34-1: queue open handoffs as General tasks (no duplicates). Closed handoffs drop their task only while the lane is idle.
function syncHandoffs(vault, data) {
  const gt = (data.projects || []).find((p) => p.general);
  const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, tasksFile = path.join(paths(vault).BRAIN, 'notes', 'Tasks.md');
  // V1.2.56-2: handled handoffs (DONE / APPROVED text, or their General task finished OK) move from Open to Done first.
  const closed = require('./core/handoffclose').closeHandledFile(path.join(paths(vault).AGENTS, 'Handoffs.md'), tasksFile, date, data.projects || []);
  const vc = require('./core/vaultcheck').syncDaily(tasksFile, date);   // V1.5.4: one daily "Vault check" task, added once per day
  const q = syncQueue(tasksFile, data.handoffs || [], { dropStale: !(gt && gt.running), date });
  return (closed.ok && closed.moved) || (vc.ok && vc.added) ? { ...q, ok: true, changed: true } : q;
}

function register(getWin, getVault) {
  ipcMain.handle('task:add', (_e, text, role) => {
    try {
      const v = loadVault(getVault());
      if (role != null && !v.agents.some((a) => a.title === role)) throw new Error('Unknown role.');
      const r = addTask(path.join(paths(getVault()).BRAIN, 'notes', 'Tasks.md'), text, role || undefined);
      if (r.ok) store.invalidate();   // the queue changed: the next read must see it
      if (r.ok) setTimeout(() => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('vault:changed'); }, 200);
      return r;
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });
}
module.exports = { register, syncHandoffs };
