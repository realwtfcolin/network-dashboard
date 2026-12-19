'use strict';
// V1.2.44: Auto run on the General tasks card. One confirm, then the one-task run (run-task.mjs) repeats until no task
// waits or a stop rule hits (rules in src/core/gtauto.js, usage rule from the run log). Text via textContent only.
// Also used as the first step of the top-bar Auto run (autoallui.js): GtAutoUI.loop() does the whole task phase.
const GtAutoUI = (() => {
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
  let st = null, usageHit = '', halted = false;
  const R = () => window.RunUI && RunUI.auto;
  const gtOf = (d) => (d ? d.projects.find((p) => p.general) : null);
  const waitingOf = (d) => { const gt = gtOf(d); return gt && !gt.paused ? Number(gt.waiting) || 0 : 0; };
  const active = () => !!st;
  const maxTasks = (d) => (d && d.config && d.config.GT_AUTO_MAX_TASKS) || GtAuto.DEFAULT_MAX;

  // For the card: { active, progress } and the button state.
  function view() {
    const r = R(), d = r && r.data();
    const v = GtAuto.buttonView(waitingOf(d), { active: active(), busy: !!r && r.busy(), gate: r && !r.gateOpen() ? r.gateLine() : '' });
    return { ...v, progress: st ? GtAuto.progress(st) : '' };
  }
  const repaint = () => { const r = R(); if (r) r.refresh(); };

  async function confirmStart() {
    const r = R(), d = r.data(), gt = gtOf(d);
    return RunUI.confirmModal('Auto run the General tasks?', [
      h('div', null, `Works through the ${waitingOf(d)} waiting task${waitingOf(d) === 1 ? '' : 's'} one after another, until none are left. The Lessons / Changes / Findings toggles pick which kind goes first, then the rest, oldest first.`),
      h('div', 'muted', 'Stop rules:'),
      h('ul', null, ...[`no tasks left`, `${maxTasks(d)} tasks per run`, 'two failed tasks in a row', 'about 90% of the 5-hour usage (real or recently calibrated numbers; otherwise it asks you to log a reading)', 'before any push, deploy or real delete it asks you first'].map((s) => h('li', null, s))),
      h('div', 'muted', 'A stuck task is parked in your Owner Inbox and the task run ends. One summary goes to your Owner Inbox.'),
      ...(gt ? [RunUI.chipsFor(r.levelOf(gt), gt)] : [])], 'Auto run');
  }

  // The task loop. Returns { done, halted, usage, failed, before, after } for callers; never throws.
  async function loop(opts) {
    const r = R();
    if (!r || active()) return { error: 'already running' };
    const o = opts || {}, d0 = r.data(), gt0 = gtOf(d0);
    if (!gt0) return { error: 'no General tasks card' };
    st = GtAuto.start(waitingOf(d0), maxTasks(d0)); usageHit = ''; halted = false;
    const before = waitingOf(d0);
    RunUI.openConsole(); RunUI.addLine('> Auto run (General tasks)', gt0.name);
    repaint();
    for (;;) {
      const d = r.data(), gt = gtOf(d), w = waitingOf(d);
      if (!GtAuto.next(st, w)) break;
      const kinds = window.GtAdd ? GtAdd.activeKinds(gt) : [];
      const w0 = w; usageHit = '';
      repaint();
      const res = (await r.runOne({ ...r.optsFor(gt, false), kinds })) || { error: 'could not start' };
      await r.reload();
      GtAuto.after(st, { ...res, stopped: !!res.stopped || halted, usage: !!usageHit, usageText: usageHit, before: w0, after: waitingOf(r.data()) });
    }
    const fin = st, left = waitingOf(r.data()), cap = GtAuto.capLine(fin, left);
    if (cap) fin.halt = cap;
    RunUI.addLine(GtAuto.endLine(fin) + (fin.halt ? ': ' + fin.halt : ''), gt0.name, GtAuto.needsYou(fin) ? 'console-needs' : null);
    if (!o.noSummary) await summary(fin);
    st = null; repaint(); r.reload();
    return { done: fin.done, halt: fin.halt, usage: !!fin.halt && /^usage/.test(fin.halt), failed: fin.failed.length > 0, stopped: halted || fin.halt === 'stopped by you', before, after: waitingOf(r.data()) };
  }
  async function summary(fin) {
    try { const w = await window.api.autoAllSummary({ ...GtAuto.summaryState(fin) }); if (!w || !w.ok) RunUI.addLine('Owner Inbox summary not written: ' + ((w && w.error) || 'unknown error')); }
    catch (e) { RunUI.addLine('Owner Inbox summary not written: ' + e.message); }
  }
  async function go() {
    if (active() || view().disabled || !(await confirmStart())) return;
    await loop();
  }
  function init() {
    // The usage rule inside a run halts the loop (never loosened by moving on).
    if (window.api && window.api.onRunLine) window.api.onRunLine(({ line }) => { if (st && window.AutoAll && AutoAll.USAGE.test(String(line || ''))) usageHit = String(line).trim().slice(0, 160); });
  }
  // runui.js stop() calls this for General tasks: the current task ends and the loop halts.
  const halt = () => { if (st) halted = true; };
  document.addEventListener('DOMContentLoaded', init);
  return { view, active, go, loop, halt };
})();
window.GtAutoUI = GtAutoUI;
