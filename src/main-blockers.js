'use strict';
// V1.5.60-3/5: actions on the "needs Colin" blockers (local window only; never remote). The rules live in src/core/blockers.js
// (plan); this file only does what the plan says: delete the one confirmed PAUSED-/STOP- file, queue the one Debugger task, or
// remember a Dismiss. Each done action adds one Activity entry (settings blockerLog) and one Run Log line. A failed action changes nothing.
//  blockers:list     open blockers plus the recent action log
//  blockers:resolve  delete the confirmed pause or stop file (confirmed must be true)
//  blockers:debug    queue the one Debugger task for the blocker
//  blockers:dismiss  mark it handled with an optional note
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const store = require('./services/vaultstore');
const { paths } = require('./core/vault');
const { addTask } = require('./core/tasknote');
const { rewrite } = require('./services/safewrite');
const B = require('./core/blockers');

const KEEP = 300, LOG_KEEP = 100;
const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });

function register(getVault, settings, notify) {
  const A = () => paths(getVault()).AUTOMATION;
  const tasksFile = () => path.join(paths(getVault()).BRAIN, 'notes', 'Tasks.md');
  const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
  const handled = () => { try { const h = (settings.read() || {}).handledBlockers; return Array.isArray(h) ? h : []; } catch { return []; } };
  const actionLog = () => { try { const l = (settings.read() || {}).blockerLog; return Array.isArray(l) ? l : []; } catch { return []; } };
  const files = () => {
    try {
      return fs.readdirSync(A()).filter((n) => /^(PAUSED|STOP)-[A-Za-z0-9_]+\.txt$/.test(n)).map((name) => {
        const full = path.join(A(), name);
        let mtime = ''; try { mtime = fs.statSync(full).mtime.toISOString().slice(0, 16).replace('T', ' '); } catch {}
        return { name, text: readText(full).slice(0, 2000), mtime };
      });
    } catch { return []; }
  };
  const current = () => { const v = store.loadVault(getVault()); return { v, rows: B.list({ projects: v.projects || [], files: files(), handoffs: v.handoffs || [], handled: handled() }) }; };

  // One plan, carried out; the Activity entry and Run Log line are written only after the change itself worked.
  function act(action, id, extra) {
    const { v, rows } = current();
    const b = rows.find((r) => r.id === id), p = b && (v.projects || []).find((x) => x.name === b.project);
    const plan = B.plan(action, b, { ...extra, running: !!(p && p.running), dir: A(), tasksText: action === 'debug' ? readText(tasksFile()) : '' });
    if (!plan.ok) return { ok: false, error: plan.error };
    for (const f of plan.deletes) fs.unlinkSync(f);
    if (plan.task && !plan.task.queued) { const r = addTask(tasksFile(), plan.task.text, 'Debugger'); if (!r.ok) return { ok: false, error: r.error }; }
    settings.update((s) => {
      if (plan.handled) s.handledBlockers = (Array.isArray(s.handledBlockers) ? s.handledBlockers : []).filter((h) => h.id !== plan.handled.id).concat([plan.handled]).slice(-KEEP);
      s.blockerLog = (Array.isArray(s.blockerLog) ? s.blockerLog : []).concat([plan.activity]).slice(-LOG_KEEP);
    });
    if (p && p.dir) { try { rewrite(path.join(p.dir, 'notes', 'History', 'Run Log.md'), (raw) => raw + (raw.endsWith('\n') ? '' : '\n') + plan.logLine + '\n'); } catch {} }
    store.invalidate();
    if (notify) notify();
    return { ok: true, activity: plan.activity, queued: plan.task ? !plan.task.queued : undefined };
  }

  ipcMain.handle('blockers:list', () => { try { return { ok: true, rows: current().rows, log: actionLog().slice().reverse() }; } catch (e) { return fail(e); } });
  ipcMain.handle('blockers:resolve', (_e, id, confirmed) => {
    try { if (typeof id !== 'string') throw new Error('Unknown item.'); return act('resolve', id, { confirmed: confirmed === true }); } catch (e) { return fail(e); }
  });
  ipcMain.handle('blockers:debug', (_e, id) => { try { if (typeof id !== 'string') throw new Error('Unknown item.'); return act('debug', id, {}); } catch (e) { return fail(e); } });
  ipcMain.handle('blockers:dismiss', (_e, id, note) => {
    try { if (typeof id !== 'string') throw new Error('Unknown item.'); return act('dismiss', id, { note: typeof note === 'string' ? note : '' }); } catch (e) { return fail(e); }
  });
}

module.exports = { register };
