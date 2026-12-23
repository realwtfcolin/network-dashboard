'use strict';
// V1.2.44: Auto run for the General tasks card. Pure logic: button state, stop rules, progress text, end line.
// The loop itself lives in src/renderer/gtautoui.js and runs the existing one-task run (run-task.mjs) again and again.
// Safeguards: stop when nothing waits; task cap (CONFIG.GT_AUTO_MAX_TASKS); the usage rule (halts, asks for a reading);
// Stop halts at once; pushes, deploys and real deletes stay blocked inside run-task.mjs (it asks first).
// V1.5.62 failures never repeat: a failed or could-not-do task is parked once by run-task.mjs (exit 3, one Debugger line) and
// the loop goes on with the next task (V1.5.39). A task that ends any other way was NOT parked (Claude Code could not run, or
// the park failed), so the loop stops at once instead of taking the same task again (this replaces "two failed tasks in a row").
// Works in Node (selfTest) and the renderer (window.GtAuto).
(() => {
  const DEFAULT_MAX = 25, MAX_FAILS = 1;
  const cap = (c) => Math.max(1, Number(c) || DEFAULT_MAX);

  // V1.5.118-1: how many tasks a run-bar target has queued. A task card (taskRole) counts its own `waiting`; General tasks only its
  // own (`ownWaiting`). The card target is a copy of the General project, so it carries that field too and must not use it.
  const queuedFor = (t) => Number(t && (t.taskRole ? t.waiting : (t.ownWaiting ?? t.waiting))) || 0;
  // The Debugging loop: only rows still waiting; parked, running and done rows are never taken again.
  const debugWaiting = (rows) => (rows || []).filter((r) => r.state === 'waiting').length;

  function buttonView(waiting, o) {
    const x = o || {};
    if (x.active) return { disabled: false, running: true, tip: 'Auto run is working through the waiting tasks' };
    if (x.gate) return { disabled: true, running: false, tip: x.gate };
    if (!(Number(waiting) > 0)) return { disabled: true, running: false, tip: 'No tasks are waiting' };
    if (x.busy) return { disabled: true, running: false, tip: 'A run is in progress' };
    return { disabled: false, running: false, tip: 'Auto run' };
  }
  const start = (waiting, max) => ({ total: Math.min(Math.max(0, Number(waiting) || 0), cap(max)), cap: cap(max), runs: 0, fails: 0, done: 0, parked: [], failed: [], halt: '' });
  // live: tasks waiting now. Returns false when the loop must stop.
  const next = (st, live) => !st.halt && st.runs < st.cap && Number(live) > 0;
  // r: { code, error, stopped, usage, usageText, before, after } for one finished task run.
  function after(st, r) {
    const x = r || {};
    st.runs++;
    if (x.stopped) { st.halt = 'stopped by you'; return st; }
    if (x.usage) { st.halt = 'usage: ' + (x.usageText || 'the usage rule stopped the run'); if (!st.parked.includes('General tasks')) st.parked.push('General tasks'); return st; }
    const ok = !x.error && x.code === 0;
    // V1.5.39-3: exit 3 = that task was parked in Tasks.md (the picker skips it); count it and go on with the next task. The end line is still "needs you".
    if (!ok && !x.error && x.code === 3) { st.parkedTasks = (st.parkedTasks || 0) + 1; if (!st.parked.includes('General tasks')) st.parked.push('General tasks'); return st; }
    // V1.5.62: any other bad ending left the task in the queue, unparked: stop, or the next step would run the same task again.
    if (!ok) { st.fails++; st.halt = 'a task ended without being done; it was not parked, so the run stopped before taking it again'; st.failed.push('General tasks'); return st; }
    st.fails = 0;
    // The one-task run exits 0 only after it moved THAT task to Done, so the waiting count is no test: finished tasks and the Auto run summary post new handoff tasks into the queue, which kept the count level and falsely stopped every run.
    st.done++;
    return st;
  }
  const progress = (st) => `Task ${Math.min(st.runs + 1, Math.max(st.total, st.runs + 1))} of ${Math.max(st.total, st.runs + 1)}`;
  const needsYou = (st) => !!(st.halt || st.parked.length || st.failed.length);
  const endLine = (st) => (needsYou(st) ? 'Stopped: needs you' : 'Finished: nothing left');
  // Stop reason when the cap ended the run while tasks still wait.
  const capLine = (st, live) => (!st.halt && st.runs >= st.cap && Number(live) > 0 ? `Task cap reached (${st.cap} per run); ${live} still waiting` : '');
  // Summary for the Owner Inbox (same shape the Auto run summary uses).
  const summaryState = (st) => ({ label: 'Auto run (General tasks)', done: st.done ? [`${st.done} General task${st.done === 1 ? '' : 's'}`] : [], parked: st.parked, failed: st.failed, halt: st.halt });

  function selfTest() {
    const f = [];
    if (queuedFor({ taskRole: 'Debugger', waiting: 3, ownWaiting: 0 }) !== 3 || queuedFor({ waiting: 5, ownWaiting: 1 }) !== 1 || queuedFor({ waiting: 2 }) !== 2 || queuedFor(undefined) !== 0) f.push('queued count per card');
    if (debugWaiting([{ state: 'waiting' }, { state: 'parked' }, { state: 'running' }, { state: 'waiting' }]) !== 2 || debugWaiting(undefined) !== 0) f.push('debugging count');
    if (!buttonView(0, {}).disabled || buttonView(0, {}).tip !== 'No tasks are waiting') f.push('disabled when empty');
    if (buttonView(3, {}).disabled || !buttonView(3, { busy: true }).disabled || buttonView(3, { active: true }).disabled || !buttonView(3, { gate: 'x' }).disabled) f.push('button states');
    // Runs until nothing is left, then ends clean.
    let st = start(3, 25), w = 3, steps = 0;
    while (next(st, w)) { after(st, { code: 0, before: w, after: w - 1 }); w--; steps++; }
    if (steps !== 3 || endLine(st) !== 'Finished: nothing left' || st.done !== 3) f.push('runs to empty ' + steps);
    if (progress(start(12, 25)) !== 'Task 1 of 12') f.push('progress ' + progress(start(12, 25)));
    // Cap.
    st = start(40, 25); w = 40; steps = 0;
    while (next(st, w)) { after(st, { code: 0, before: w, after: w - 1 }); w--; steps++; }
    if (steps !== 25 || !/cap reached/.test(capLine(st, w))) f.push('cap ' + steps);
    // V1.5.62: failures never repeat. A failed task is parked by run-task.mjs and ends with exit 3, so the loop goes on. Any other
    // ending (exit 1: Claude Code could not run, or the task could not be parked; a run that could not start) leaves the task in
    // the queue, so the loop stops at once instead of taking the same task again.
    st = start(5, 25); after(st, { code: 1 }); if (next(st, 5) || !st.failed.length || !/not parked/.test(st.halt) || endLine(st) !== 'Stopped: needs you') f.push('an unparked failure must stop the loop at once');
    st = start(5, 25); after(st, { error: 'could not start' }); if (next(st, 5)) f.push('a run that could not start must stop the loop');
    st = start(5, 25); after(st, { code: 3 }); after(st, { code: 3 }); after(st, { code: 3 });
    if (!next(st, 2) || st.parkedTasks !== 3 || st.failed.length || st.halt) f.push('parked failures (exit 3) must never stop the loop');
    after(st, { code: 0 }); if (st.done !== 1 || endLine(st) !== 'Stopped: needs you') f.push('a finished task after parked ones still counts, and the end is never OK');
    // Stuck task, needs-you exit, usage and Stop all end the loop and never read as OK.
    st = start(2, 25); after(st, { code: 0, before: 2, after: 2 }); if (!next(st, 2) || st.done !== 1 || st.parked.length) f.push('new handoffs queued by a finished task must not halt');
    // V1.5.39-5: a parked first task never stops the loop; the second still runs; the end is still "needs you".
    st = start(2, 25); after(st, { code: 3 }); if (!next(st, 1) || !st.parked.length || st.parkedTasks !== 1) f.push('parked task must not halt the loop');
    after(st, { code: 0 }); if (st.done !== 1 || endLine(st) !== 'Stopped: needs you') f.push('second task after a parked one');
    st = start(2, 25); after(st, { code: 3, usage: true, usageText: 'log a usage reading' }); if (next(st, 2) || !/^usage/.test(st.halt)) f.push('usage halts');
    st = start(2, 25); after(st, { stopped: true }); if (next(st, 2) || st.halt !== 'stopped by you') f.push('stop halts');
    // Order follows the kind toggles (toggled kinds with waiting tasks first, else oldest).
    try {
      const HQ = require('./hqueue');
      const tasks = [{ text: 'a' }, { text: 'b [hq lesson 1]' }, { text: 'c [hq finding 2]' }];
      const c = HQ.countKinds(tasks);
      if (HQ.pickIndex(tasks, ['finding'], c) !== 2 || HQ.pickIndex(tasks, ['lesson'], c) !== 1 || HQ.pickIndex(tasks, [], c) !== 0) f.push('order follows toggles');
    } catch (e) { f.push('hqueue load ' + e.message); }
    const ss = summaryState(Object.assign(start(2, 25), { done: 2 }));
    if (ss.done[0] !== '2 General tasks' || !/General tasks/.test(ss.label)) f.push('summary state');
    return f;
  }

  const T = { MAX_FAILS, DEFAULT_MAX, queuedFor, debugWaiting, buttonView, start, next, after, progress, needsYou, endLine, capLine, summaryState, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.GtAuto = T;
})();
