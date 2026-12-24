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
const { closeLines } = require('./core/handoffsEdit');
const H = require('./core/handled');
const { addMark } = require('./main-handled');

const S = require('./core/safecmd');
const I = require('./core/installcmd');
// filled in by register(); used by src/main-install.js
const notReady = () => ({ ok: false, error: 'Not ready.' });
const api = { installsFor: () => [], requeueAfterInstall: notReady, allowOne: notReady, permit: () => ({ check: notReady, declined: () => false }) };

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
  api.permit = permitFor;
  // one exact entry for one project, added by the one permit rule and logged (Allow and re-queue; Allow in an Inbox message)
  api.allowOne = (entry, why, project) => {
    const P = permitMod();
    if (!P) return { ok: false, error: 'The permission rule file (Claude/Automation/permit.cjs) is missing. Nothing changed.' };
    const r = P.add(A(), entry, why, null, project);
    if (r.ok && !r.already) try { rewrite(permFile(), (raw) => raw + (raw.endsWith('\n') ? '' : '\n') + P.logLine('Allowed', entry, `${why} (${project} only)`) + '\n'); } catch { /* allowed; only the log line is missing */ }
    return r;
  };
  // V1.5.77: which rounds are parked right now (read from each project's TWEAKS.md) and which round + reason was re-queued before
  const parkedState = (v) => {
    const parkedRounds = new Set(), closedItems = new Set();
    for (const p of v.projects || []) {
      if (!p.dir) continue;
      const s = B.parkedState(readText(path.join(p.dir, 'TWEAKS.md')));
      for (const r of s.parked) parkedRounds.add(`${p.name}|${r}`);
      for (const i of s.closed) closedItems.add(`${p.name}|${i}`);
    }
    return { parkedRounds, closedItems };
  };
  const refsOf = (r) => r.refs || (r.ref ? [r.ref] : []);
  const lineKey = (x) => 'h|' + [x.date, x.from, x.to, x.type, x.text].join('|');
  const requeuedSigs = () => { try { const l = (settings.read() || {}).requeuedSigs; return Array.isArray(l) ? l : []; } catch { return []; } };
  const current = () => {
    const v = store.loadVault(getVault()), base = { projects: v.projects || [], files: files(), handoffs: v.handoffs || [], handled: handled(), permit: permitFor(), requeuedSigs: requeuedSigs() };
    const rows = B.list({ ...base, ...parkedState(v) });
    return { v, rows, all: B.list(base) };
  };
  // V1.5.77: Inbox items whose round is not parked any more are cleared (the one handled state; nothing in Handoffs.md is edited)
  const sweepStale = (c) => {
    const live = new Set(c.rows.map((r) => r.id)), stale = c.all.filter((r) => (r.kind === 'parked' || r.kind === 'permission') && !live.has(r.id) && r.ref);
    if (!stale.length) return;
    settings.update((s) => { for (const r of stale) for (const x of refsOf(r)) addMark(s, lineKey(x), 'handled', 'Cleared: its round is not parked any more'); });
    store.invalidate(); if (notify) notify();
  };

  // One plan, carried out; the Activity entry and Run Log line are written only after the change itself worked.
  function act(action, id, extra) {
    const { v, rows } = current();
    const b = rows.find((r) => r.id === id), p = b && (v.projects || []).find((x) => x.name === b.project);
    const tweaksFile = p && p.dir ? path.join(p.dir, 'TWEAKS.md') : '';
    const plan = B.plan(action, b, { ...extra, running: !!(p && p.running), dir: A(), tasksText: action === 'debug' ? readText(tasksFile()) : '', tweaksText: (action === 'done' || action === 'remove' || (action === 'resolve' && b && ((b.resolve && b.resolve.action === 'requeue') || b.kind === 'permission'))) && tweaksFile ? readText(tweaksFile) : '' });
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
      const r = rewrite(tweaksFile, (raw) => { const q = B.requeueText(raw, plan.requeue.round, !(p && p.running)); n = q.ids.length; if (!n) return null; const QO = require('./core/queueorder'); const rn = B.renameIfPassed(q.text, plan.requeue.round, new Date().toLocaleDateString('en-CA')); return QO.moveToBottom(rn.text, rn.round, QO.openIdsOf(rn.text, tags)); });   // V1.5.93-2: a round the project has moved past takes the next free version
      if (!r.ok || !n) return { ok: false, error: (r && r.error) || `Nothing is parked in ${plan.requeue.round} any more.` };
      if (plan.requeue.sig) settings.update((s) => { s.requeuedSigs = (Array.isArray(s.requeuedSigs) ? s.requeuedSigs : []).filter((x) => x !== plan.requeue.sig).concat([plan.requeue.sig]).slice(-200); });   // V1.5.77: this reason was re-queued once
    }
    if (plan.close) {
      const date = new Date().toLocaleDateString('en-CA');
      let n = 0;
      const r = rewrite(tweaksFile, (raw) => { const q = B.closeText(raw, plan.close.round, plan.close.how, date); n = q.ids.length; return n ? q.text : null; });
      if (!r.ok || !n) return { ok: false, error: (r && r.error) || `Nothing is parked in ${plan.close.round} any more.` };
    }
    // The answered handoff lines move to Done, so the same item can be reported again if it is ever parked again.
    const answered = plan.close ? plan.close.round : plan.requeue ? plan.requeue.round : '';
    if (answered) {
      const tag = `Parked item needs you (${answered})`;
      try { rewrite(path.join(paths(getVault()).AGENTS, 'Handoffs.md'), (raw) => closeLines(raw, (l) => l.includes(tag), new Date().toLocaleDateString('en-CA'), plan.close ? `${plan.close.how === 'remove' ? 'removed' : 'marked done'} by Colin` : 're-queued by Colin').text); } catch { /* the settings mark below still hides it */ }
    }
    if (plan.task && !plan.task.queued) { const r = addTask(tasksFile(), plan.task.text, 'Debugger'); if (!r.ok) return { ok: false, error: r.error }; }
    settings.update((s) => {
      if (b.kind === 'failed-build' && b.file) addMark(s, H.keyOf(b.project, b.file), 'handled', action);   // V1.5.67-3: the one handled state
      if (b.ref && ['parked', 'permission', 'vault-check'].includes(b.kind)) for (const x of refsOf(b)) addMark(s, lineKey(x), 'handled', action);   // V1.5.78: whatever Colin did with it, the Inbox item leaves the list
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
  // Re-queue from the queue pop-ups (Colin, 2026-12-21): any parked round or task, under the same rules as the Inbox re-queue
  // (never for a missing permission, never twice for the same reason, never while that project runs).
  const QE = require('./core/queuedit');
  const tweaksOf = (p) => (p && p.dir ? path.join(p.dir, 'TWEAKS.md') : '');
  const permits = (project) => {
    const P = permitMod(), have = new Set(P ? P.readAllowed(A(), project).map((x) => x.entry) : []);
    return { allowed: (e) => have.has(e), canAllow: (e) => !!P && P.check(e).ok && !P.isDeclined(A(), e) };
  };
  const marked = () => { try { return new Set(((settings.read() || {}).handledItems || []).filter((m) => m && m.how === 'handled').map((m) => m.key)); } catch { return new Set(); } };
  const markKey = (r) => 'h|' + [r.ref.date, r.ref.from, r.ref.to, r.ref.type, r.ref.text].join('|');
  const roundCheck = (c, p, round, reason) => {
    const mine = c.all.filter((r) => r.project === p.name && r.round === round && (r.kind === 'parked' || r.kind === 'permission'));
    const sigs = [B.sigOf(p.name, round, reason), ...mine.map((r) => r.sig)].filter(Boolean);
    const gone = marked(), inbox = mine.some((r) => r.ref && !gone.has(markKey(r)));   // is there still a message in the Inbox for it
    return { mine, sigs, inbox, ...B.requeueCheck({ reason, permission: mine.some((r) => r.kind === 'permission'), sigs, done: requeuedSigs(), running: !!p.running, ...permits(p.name) }) };
  };
  const taskCheck = (v, t) => {
    const sig = B.sigOf('Tasks', t.title, t.reason), running = (v.projects || []).some((x) => x.general && x.running);
    // a task has no project to scope a new permission to, so nothing is added from here
    return { sigs: [sig], ...B.requeueCheck({ reason: t.reason, sigs: [sig], done: requeuedSigs(), running, allowed: permits('').allowed }) };
  };
  const remember = (s, sigs) => { s.requeuedSigs = (Array.isArray(s.requeuedSigs) ? s.requeuedSigs : []).filter((x) => !sigs.includes(x)).concat(sigs).slice(-200); };
  const logged = (s, project, what) => { s.blockerLog = (Array.isArray(s.blockerLog) ? s.blockerLog : []).concat([{ at: new Date().toLocaleString('sv-SE').slice(0, 16), action: 'resolve', kind: 'parked', project, file: '', text: what }]).slice(-LOG_KEEP); };
  ipcMain.handle('requeue:check', (_e, name) => {
    try {
      const c = current(), rounds = {}, tasks = {};
      const p = (c.v.projects || []).find((x) => x.name === name);
      if (p) for (const [round, reason] of Object.entries(B.parkedReasons(readText(tweaksOf(p))))) { const k = roundCheck(c, p, round, reason); const text = [reason, ...k.mine.map((r) => (r.ref && r.ref.text) || '')].join(' '), installs = installsOf(c, p, round, reason); rounds[round] = { why: k.why, allow: k.allow, inbox: k.inbox, reason, installs, askInstall: !installs.length && I.needsInstall(text) ? (k.mine[0] ? k.mine[0].id : '') : undefined }; }
      const text = readText(tasksFile());
      for (const list of Object.values(QE.view(text, []))) for (const x of list) { const t = x.state === 'stuck' && QE.parkedTask(text, x.id); if (t) tasks[x.id] = { why: taskCheck(c.v, t).why, reason: t.reason }; }
      return { ok: true, rounds, tasks };
    } catch (e) { return fail(e); }
  });
  // the install commands written for one parked round: its TWEAKS reason plus its Inbox lines
  const installsOf = (c, p, round, reason) => I.findIn([reason, ...c.all.filter((r) => r.project === p.name && r.round === round).map((r) => `${r.reasonText} ${(r.ref && r.ref.text) || ''}`)].join(' '));
  api.installsFor = (name, round) => {
    const c = current(), p = (c.v.projects || []).find((x) => x.name === name);
    const reason = B.parkedReasons(readText(tweaksOf(p)))[round];
    return reason === undefined ? [] : installsOf(c, p, round, reason);
  };
  // installed = something changed, so the "same reason as last time" rule does not apply; every other rule still does
  const requeueRound = (name, round, agreed, installed) => {
    try {
      const c = current(), p = (c.v.projects || []).find((x) => x.name === name), file = tweaksOf(p);
      const reason = file ? B.parkedReasons(readText(file))[round] : undefined;
      if (reason === undefined) throw new Error(`Nothing is parked in ${round} any more.`);
      const chk = roundCheck(c, p, round, reason);
      const why0 = installed ? B.requeueCheck({ reason, done: [], ...permits(name) }).why : chk.why;
      if (why0) throw new Error(why0);
      if (chk.allow.length) {   // "Allow and re-queue": only the exact commands the confirm showed, added by the one permit rule and logged
        if (!Array.isArray(agreed) || chk.allow.some((e) => !agreed.includes(e))) throw new Error('Confirm the commands first: nothing was changed.');
        for (const e of chk.allow) {
          const r0 = api.allowOne(e, String(reason).slice(0, 160), name);
          if (!r0.ok) throw new Error(r0.error);
        }
      }
      const QO = require('./core/queueorder');
      let n = 0, now = round;
      const w = rewrite(file, (raw) => {
        const q = B.requeueText(raw, round, !QO.openIdsOf(raw, []).length); n = q.ids.length;   // CURRENT ROUND moves to it only when nothing else is open
        if (!n) return null;
        if (QO.openIdsOf(raw, []).includes(round)) return q.text;
        const rn = B.renameIfPassed(q.text, round, new Date().toLocaleDateString('en-CA'));   // a round the project has moved past takes the next free version
        now = rn.round;
        return QO.moveToBottom(rn.text, rn.round, QO.openIdsOf(rn.text, []));   // a fully parked round re-joins at the bottom
      });
      if (!w.ok || !n) throw new Error((w && w.error) || `Nothing is parked in ${round} any more.`);
      try { rewrite(path.join(paths(getVault()).AGENTS, 'Handoffs.md'), (raw) => closeLines(raw, (l) => l.includes(`Parked item needs you (${round})`), new Date().toLocaleDateString('en-CA'), 're-queued by Colin').text); } catch { /* the settings mark below still hides it */ }
      settings.update((s) => {
        remember(s, chk.sigs);
        for (const r of chk.mine) for (const x of refsOf(r)) addMark(s, lineKey(x), 'handled', 'resolve');
        logged(s, name, `Re-queued ${round} from the queue`);
      });
      store.invalidate(); if (notify) notify();
      return { ok: true, round: now };
    } catch (e) { return fail(e); }
  };
  api.requeueAfterInstall = (name, round) => requeueRound(name, round, [], true);
  ipcMain.handle('requeue:round', (_e, name, round, agreed) => requeueRound(name, round, agreed, false));
  ipcMain.handle('requeue:task', (_e, id) => {
    try {
      const v = store.loadVault(getVault()), t = QE.parkedTask(readText(tasksFile()), id);
      if (!t) throw new Error('That task is not parked any more.');
      const chk = taskCheck(v, t);
      if (chk.why) throw new Error(chk.why);
      let done = false;
      const w = rewrite(tasksFile(), (raw) => { const out = QE.requeueTask(raw, id); done = !!out; return out; });
      if (!w.ok || !done) throw new Error((w && w.error) || 'That task is not parked any more.');
      settings.update((s) => { remember(s, chk.sigs); logged(s, 'Tasks', `Re-queued from the queue: ${t.title.slice(0, 120)}`); });
      store.invalidate(); if (notify) notify();
      return { ok: true };
    } catch (e) { return fail(e); }
  });
  ipcMain.handle('blockers:list', () => { try { const c = current(); sweepStale(c); return { ok: true, rows: withSafe(c), log: actionLog().slice().reverse() }; } catch (e) { return fail(e); } });
  ipcMain.handle('blockers:resolve', (_e, id, confirmed) => {
    try { if (typeof id !== 'string') throw new Error('Unknown item.'); return act('resolve', id, { confirmed: confirmed === true }); } catch (e) { return fail(e); }
  });
  ipcMain.handle('blockers:close', (_e, id, how, confirmed) => {
    try { if (typeof id !== 'string' || (how !== 'done' && how !== 'remove')) throw new Error('Unknown item.'); return act(how, id, { confirmed: confirmed === true }); } catch (e) { return fail(e); }
  });
  ipcMain.handle('blockers:debug', (_e, id) => { try { if (typeof id !== 'string') throw new Error('Unknown item.'); return act('debug', id, {}); } catch (e) { return fail(e); } });
  ipcMain.handle('blockers:dismiss', (_e, id, note) => {
    try { if (typeof id !== 'string') throw new Error('Unknown item.'); return act('dismiss', id, { note: typeof note === 'string' ? note : '' }); } catch (e) { return fail(e); }
  });
}

module.exports = { register, takeAllowed, permit: () => api.permit(), allowOne: (...a) => api.allowOne(...a), installsFor: (name, round) => api.installsFor(name, round), requeueAfterInstall: (name, round) => api.requeueAfterInstall(name, round) };
