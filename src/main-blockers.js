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
const H = require('./core/handled');
const { addMark } = require('./main-handled');

const S = require('./core/safecmd');

const KEEP = 300, LOG_KEEP = 100;
const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });
// V1.5.76: what a successful Allow just added, per blocker id; main-safecmd runs it once (taken = gone), so the window never names the command
const justAllowed = new Map();
const takeAllowed = (id) => { const a = justAllowed.get(id); justAllowed.delete(id); return a || null; };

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
    // V1.5.73: the one permission rule (Claude/Automation/permit.cjs) is loaded from the vault at run time; without it nothing can be allowed from the app
  const permitMod = () => { try { return require(path.join(A(), 'permit.cjs')); } catch { return null; } };
  const permitFor = () => { const P = permitMod(); return P ? { check: P.check, declined: (e) => P.isDeclined(A(), e) } : { check: () => ({ ok: false, why: 'The permission rule file (Claude/Automation/permit.cjs) is missing.' }), declined: () => false }; };
  const permFile = () => path.join(paths(getVault()).BRAIN, 'Permissions.md');
  // V1.5.77: which rounds are parked right now (read from each project's TWEAKS.md) and which round + reason was re-queued before
  const parkedRounds = (v) => {
    const set = new Set();
    for (const p of v.projects || []) {
      if (!p.dir) continue;
      let cur = '';
      for (const l of readText(path.join(p.dir, 'TWEAKS.md')).split('\n')) {
        const h = /^##\s+(\S+?):/.exec(l); if (h) cur = h[1];
        if (cur && /^- \*\*\S+-\d+\*\*/.test(l) && /needs Colin \(parked [^)]*\):\*\*/.test(l) && !/\bDone \([A-Za-z ]+\s+\d{4}-\d{2}-\d{2}/.test(l)) set.add(`${p.name}|${cur}`);
      }
    }
    return set;
  };
  const requeuedSigs = () => { try { const l = (settings.read() || {}).requeuedSigs; return Array.isArray(l) ? l : []; } catch { return []; } };
  const current = () => {
    const v = store.loadVault(getVault()), base = { projects: v.projects || [], files: files(), handoffs: v.handoffs || [], handled: handled(), permit: permitFor(), requeuedSigs: requeuedSigs() };
    const rows = B.list({ ...base, parkedRounds: parkedRounds(v) });
    return { v, rows, all: B.list(base) };
  };
  // V1.5.77: Inbox items whose round is not parked any more are cleared (the one handled state; nothing in Handoffs.md is edited)
  const sweepStale = (c) => {
    const live = new Set(c.rows.map((r) => r.id)), stale = c.all.filter((r) => (r.kind === 'parked' || r.kind === 'permission') && !live.has(r.id) && r.ref);
    if (!stale.length) return;
    settings.update((s) => { for (const r of stale) addMark(s, 'h|' + [r.ref.date, r.ref.from, r.ref.to, r.ref.type, r.ref.text].join('|'), 'handled', 'Cleared: its round is not parked any more'); });
    store.invalidate(); if (notify) notify();
  };

  // One plan, carried out; the Activity entry and Run Log line are written only after the change itself worked.
  function act(action, id, extra) {
    const { v, rows } = current();
    const b = rows.find((r) => r.id === id), p = b && (v.projects || []).find((x) => x.name === b.project);
    const tweaksFile = p && p.dir ? path.join(p.dir, 'TWEAKS.md') : '';
    const plan = B.plan(action, b, { ...extra, running: !!(p && p.running), dir: A(), tasksText: action === 'debug' ? readText(tasksFile()) : '', tweaksText: action === 'resolve' && b && ((b.resolve && b.resolve.action === 'requeue') || b.kind === 'permission') && tweaksFile ? readText(tweaksFile) : '' });
    if (!plan.ok) return { ok: false, error: plan.error };
    if (plan.gone) { if (notify) notify(); return { ok: true, gone: true }; }   // V1.5.78: already handled: nothing to do, the window drops it
    for (const f of plan.deletes) fs.unlinkSync(f);
    if (plan.permission) {   // V1.5.73 / V1.5.77: every exact entry of the item: Allow adds that one exact entry; Decline remembers it; both are logged in Permissions.md (the entry is checked again by permit.cjs)
      const P = permitMod();
      if (!P) return { ok: false, error: 'The permission rule file (Claude/Automation/permit.cjs) is missing. Nothing changed.' };
      const projName = b && b.project ? b.project : '';
      for (const ent of plan.permission.entries || [plan.permission.entry]) {
        const r0 = plan.permission.action === 'allow' ? P.add(A(), ent, plan.permission.why, null, projName) : P.decline(A(), ent, plan.permission.why);
        if (!r0.ok) return { ok: false, error: r0.error };
        try { rewrite(permFile(), (raw) => (plan.permission.action === 'allow' && r0.already ? null : raw + (raw.endsWith('\n') ? '' : '\n') + P.logLine(plan.permission.action === 'allow' ? 'Allowed' : 'Declined', ent, plan.permission.why + (projName && plan.permission.action === 'allow' ? ` (${projName} only)` : '')) + '\n')); } catch {}
      }
      if (plan.permission.action === 'allow') {   // V1.5.76: remember it for the one safe run (main-safecmd re-checks the five shapes)
        justAllowed.set(id, { project: projName, entries: plan.permission.entries || [plan.permission.entry] });
        while (justAllowed.size > 20) justAllowed.delete(justAllowed.keys().next().value);
      }
    }
    if (plan.requeue) {   // V1.5.71: Re-queue: the parked marks of that round come off (the live file is read again inside the guarded rewrite)
      let n = 0;
      // V1.5.83: a round that is resolved re-joins the queue at the bottom of the active list (its number stays)
      let tags = []; try { tags = require('child_process').execFileSync('git', ['tag'], { cwd: p.dir, stdio: 'pipe', windowsHide: true }).toString().split(/\r?\n/).filter(Boolean); } catch { /* no git tags */ }
      const r = rewrite(tweaksFile, (raw) => { const q = B.requeueText(raw, plan.requeue.round, !(p && p.running)); n = q.ids.length; if (!n) return null; const QO = require('./core/queueorder'); return QO.moveToBottom(q.text, plan.requeue.round, QO.openIdsOf(q.text, tags)); });
      if (!r.ok || !n) return { ok: false, error: (r && r.error) || `Nothing is parked in ${plan.requeue.round} any more.` };
      if (plan.requeue.sig) settings.update((s) => { s.requeuedSigs = (Array.isArray(s.requeuedSigs) ? s.requeuedSigs : []).filter((x) => x !== plan.requeue.sig).concat([plan.requeue.sig]).slice(-200); });   // V1.5.77: this reason was re-queued once
    }
    if (plan.task && !plan.task.queued) { const r = addTask(tasksFile(), plan.task.text, 'Debugger'); if (!r.ok) return { ok: false, error: r.error }; }
    settings.update((s) => {
      if (b.kind === 'failed-build' && b.file) addMark(s, H.keyOf(b.project, b.file), 'handled', action);   // V1.5.67-3: the one handled state
      if (b.ref && (b.kind === 'parked' || b.kind === 'permission')) addMark(s, 'h|' + [b.ref.date, b.ref.from, b.ref.to, b.ref.type, b.ref.text].join('|'), 'handled', action);   // V1.5.78: whatever Colin did with it, the Inbox item leaves the list
      if (plan.handled) s.handledBlockers = (Array.isArray(s.handledBlockers) ? s.handledBlockers : []).filter((h) => h.id !== plan.handled.id).concat([plan.handled]).slice(-KEEP);
      s.blockerLog = (Array.isArray(s.blockerLog) ? s.blockerLog : []).concat([plan.activity]).slice(-LOG_KEEP);
    });
    if (p && p.dir) { try { rewrite(path.join(p.dir, 'notes', 'History', 'Run Log.md'), (raw) => raw + (raw.endsWith('\n') ? '' : '\n') + plan.logLine + '\n'); } catch {} }
    store.invalidate();
    if (notify) notify();
    return { ok: true, activity: plan.activity, queued: plan.task ? !plan.task.queued : undefined };
  }

  // V1.5.76: a permission row says whether Allow would also run its command (all entries must be one of the five exact shapes)
  const withSafe = (c) => c.rows.map((r) => {
    if (r.kind !== 'permission' || !r.allow) return r;
    const p = (c.v.projects || []).find((x) => x.name === r.project), s = S.fromEntries(r.allow.entries && r.allow.entries.length ? r.allow.entries : [r.allow.entry], { projectDir: p && p.dir, vaultRoot: getVault() });
    return { ...r, safe: { ok: s.ok, commands: s.commands, reason: s.ok ? '' : s.reason } };
  });
  ipcMain.handle('blockers:list', () => { try { const c = current(); sweepStale(c); return { ok: true, rows: withSafe(c), log: actionLog().slice().reverse() }; } catch (e) { return fail(e); } });
  ipcMain.handle('blockers:resolve', (_e, id, confirmed) => {
    try { if (typeof id !== 'string') throw new Error('Unknown item.'); return act('resolve', id, { confirmed: confirmed === true }); } catch (e) { return fail(e); }
  });
  ipcMain.handle('blockers:debug', (_e, id) => { try { if (typeof id !== 'string') throw new Error('Unknown item.'); return act('debug', id, {}); } catch (e) { return fail(e); } });
  ipcMain.handle('blockers:dismiss', (_e, id, note) => {
    try { if (typeof id !== 'string') throw new Error('Unknown item.'); return act('dismiss', id, { note: typeof note === 'string' ? note : '' }); } catch (e) { return fail(e); }
  });
}

module.exports = { register, takeAllowed };
