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
  const q = syncQueue(tasksFile, data.handoffs || [], { dropStale: !(gt && Object.values(gt.slots || {}).some(Boolean)), date });
  return (closed.ok && closed.moved) || (vc.ok && vc.added) ? { ...q, ok: true, changed: true } : q;
}

function register(getWin, getVault, readSettings, updateSettings) {
  // V1.5.98: the one start time of the nightly check (settings.nightly.startMin), read by the card, the app check and the old renderer.
  ipcMain.handle('vaultcheck:settime', (_e, startMin) => {
    try {
      if (!Number.isInteger(startMin) || startMin < 0 || startMin > 1439) return { ok: false, error: 'Bad time' };
      updateSettings((s) => ({ ...s, nightly: { ...(s.nightly || {}), startMin } }));
      return { ok: true };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });
  // V1.5.53-2: read-only nightly settings for the Nightly vault check line; and Run now (V1.5.113: any number of times; during a run, one more starts after it).
  ipcMain.handle('vaultcheck:view', () => {
    try {
      const gt = (loadVault(getVault()).projects || []).find((p) => p.general) || {};
      const raw = ((readSettings && readSettings()) || {}).nightly || {};
      const settings = require('./core/nightly').clean(raw);
      const storedStartMin = Number.isInteger(raw.startMin) ? settings.startMin : null;
      let qa = null;   // V1.5.59-4: the last nightly app check result, written by Claude/Automation/ui-check.mjs
      try { qa = JSON.parse(require('fs').readFileSync(path.join(paths(getVault()).BRAIN, 'notes', 'Reports', 'ui-check', 'last.json'), 'utf8')); } catch { /* none yet */ }
      return { ok: true, checks: require('./core/vaultsteps').read(getVault()), startMin: settings.startMin, storedStartMin, ...require('./core/vaultcheck').view({ vc: gt.vaultCheck || null, settings, now: Date.now(), running: !!gt.slots?.vault, qa, auto: ((readSettings && readSettings()) || {}).vaultAuto }) };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });
  ipcMain.handle('vaultcheck:queue', () => {
    try {
      if (require('./main-vaultnightly').laterIfBusy()) return { ok: true, later: true };
      const r = require('./core/vaultcheck').queueRun(path.join(paths(getVault()).BRAIN, 'notes', 'Tasks.md'));
      if (r.ok) { store.invalidate(); setTimeout(() => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('vault:changed'); }, 200); }
      return r;
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });
  // V1.5.54-2: the Debugger card's open tasks (read only), and Start (queues the one General task for a row, never a second).
  const tasksPath = () => path.join(paths(getVault()).BRAIN, 'notes', 'Tasks.md');
  const readTasks = () => { try { return require('fs').readFileSync(tasksPath(), 'utf8'); } catch { return ''; } };
  ipcMain.handle('debugcard:list', () => {
    try {
      const v = loadVault(getVault()), gt = (v.projects || []).find((p) => p.general) || {};
      const keys = [...readTasks().matchAll(/\[hq \w+ ([a-z0-9]+)\]/g)].map((m) => m[1]);
      const DC = require('./core/debugcard');
      // V1.5.77: a needs-you row that was cleared in the Inbox (handled mark, e.g. its round is not parked any more) is not listed here either
      let cleared = new Set(); try { cleared = new Set(((readSettings && readSettings().handledItems) || []).filter((m) => m && m.how === 'handled').map((m) => m.key)); } catch { /* no marks */ }
      const rows = DC.list(v.handoffs || [], { queuedKeys: keys, running: !!gt.slots?.debug }).filter((r) => !(r.state === 'needs you' && r.ref && cleared.has('h|' + [r.ref.date, r.ref.from, r.ref.to, r.ref.type, r.ref.text].join('|'))));
      const queue = require('./core/queuedit').view(readTasks(), v.handoffs || []).debug;
      return { ok: true, running: !!gt.slots?.debug, rows: DC.merge(rows, queue) };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });
  ipcMain.handle('debugcard:start', (_e, id) => {
    try {
      const v = loadVault(getVault()), DC = require('./core/debugcard');
      // already in the queue: nothing to add
      const queued = require('./core/queuedit').view(readTasks(), v.handoffs || []).debug.some((e) => !e.handoffOnly && e.state === 'waiting' && DC.keyOfEntry(e) === id);
      if (queued) return { ok: true, queued: false };
      const row = DC.list(v.handoffs || []).find((r) => r.id === id), t = DC.taskFor(row, v.handoffs || [], readTasks());
      if (!t) return { ok: false, error: 'This one is not a task the Debugger can start (it needs you).' };
      if (!t.queued) {
        const r = addTask(tasksPath(), t.text, 'Debugger');
        if (!r.ok) return r;
        store.invalidate();
        setTimeout(() => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('vault:changed'); }, 200);
      }
      return { ok: true, queued: !t.queued };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  });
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
