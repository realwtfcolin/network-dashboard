'use strict';
// V1.2.35: top-bar "Auto run" for everything waiting: queued General tasks first (lessons, changes, findings),
// then each project with work, one at a time, through the existing Run until done loop (its stop rules unchanged).
// Pure logic in src/core/autoall.js (window.AutoAll). Text via textContent only.
const AutoAllUI = (() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
  let st = null, cur = '', usageHit = '', halted = false;
  const R = () => window.RunUI && RunUI.auto;
  const active = () => !!st;

  function paint() {
    const b = $('autoAllBtn'), s = $('autoAllStop'), r = R();
    if (!b || !r || !window.AutoAll) return;
    const d = r.data(), pl = AutoAll.plan(d ? d.projects : []);
    const v = AutoAll.buttonView(pl, { active: active(), busy: r.busy(), gate: r.gateOpen() ? '' : r.gateLine() });
    b.disabled = v.disabled || active(); b.title = v.tip; b.classList.toggle('going', v.running);
    b.lastChild.textContent = v.running ? 'Auto running' : 'Auto run';
    if (s) s.hidden = !active();
    paintNow();
  }
  // Right now: which project or task the Auto run is on.
  function paintNow() {
    const box = $('autoAllNow');
    if (!box) return;
    if (!st) { box.hidden = true; box.replaceChildren(); return; }
    box.hidden = false; box.className = 'autoBox';
    const left = st.projects.slice(st.idx).join(', ');
    box.replaceChildren(
      h('div', 'autoHead', h('span', 'autoIcon', '∞'), 'Auto run (everything)'),
      h('div', null, 'Now on: ' + (cur || 'starting')),
      h('div', 'muted', 'Next: ' + (left || 'nothing after this')),
      ...(st.parked.length ? [h('div', 'warnText', 'Parked: ' + st.parked.join(', '))] : []));
  }

  async function confirmStart() {
    const r = R(), d = r.data(), pl = AutoAll.plan(d.projects);
    if (!pl.any) return false;
    const lv = (name) => { const p = d.projects.find((x) => x.name === name); return p ? r.levelOf(p) : 'auto'; };
    const chip = (name) => { const p = d.projects.find((x) => x.name === name); return p ? RunUI.chipsFor(lv(name), p) : null; };
    const gt = d.projects.find((p) => p.general);
    return RunUI.confirmModal('Auto run everything waiting?', [
      h('div', null, `Queued General tasks: ${pl.tasks}. Projects with work: ${pl.projects.length ? pl.projects.join(', ') : 'none'}.`),
      h('div', 'muted', 'Order:'), h('ol', null, ...AutoAll.orderText(pl).map((t) => h('li', null, t))),
      h('div', 'muted', 'Each project runs Run until done: the Project Manager plans, the Builder builds and checks, the Project Manager reviews, round after round. A local git checkpoint is made before each round (never a push).'),
      h('div', 'muted', 'Stop rules (unchanged):'), h('ul', null, ...AutoAll.STOPS.map((s) => h('li', null, s))),
      h('div', 'muted', 'A stuck item is parked in your Owner Inbox and the run moves on. One summary goes to your Owner Inbox at the end.'),
      h('div', 'muted', 'Effort and model:'),
      ...(pl.tasks && gt ? [h('div', null, 'General tasks: ', r.levelInfo(r.levelOf(gt)).label), chip(gt.name)] : []),
      ...pl.projects.flatMap((n) => [h('div', null, `${n}: ${r.levelInfo(lv(n)).label}`), chip(n)]),
      ...(pl.projects.some((n) => lv(n) === 'high') ? [h('div', 'warnText', 'At least one project is on High: stronger models and more effort use more of your usage.')] : []),
    ], 'Auto run');
  }

  const liveOf = (d) => {
    const gt = d.projects.find((p) => p.general);
    return { gt, tasks: gt && !gt.paused ? Number(gt.waiting) || 0 : 0, has: (n) => { const p = d.projects.find((x) => x.name === n); return !!(p && p.hasWork && !p.paused && !p.running); } };
  };
  async function go() {
    const r = R();
    if (!r || active() || !(await confirmStart())) return;
    st = AutoAll.start(AutoAll.plan(r.data().projects)); cur = ''; halted = false;
    RunUI.openConsole(); RunUI.addLine('> Auto run (everything)');
    paint(); r.refresh();
    for (;;) {
      const live = liveOf(r.data()), step = AutoAll.next(st, live);
      if (!step) break;
      cur = step.kind === 'task' ? 'General tasks (next queued task)' : step.name; usageHit = ''; paint();
      let res;
      if (step.kind === 'task') {
        const before = live.tasks;
        // V1.2.44: the task phase is the General tasks Auto run (same stop rules); its own summary is skipped here.
        const g = window.GtAutoUI ? await GtAutoUI.loop({ noSummary: true }) : { error: 'General tasks run missing' };
        await r.reload();
        res = { code: g.error || g.failed ? 1 : g.halt ? 3 : 0, error: g.error, stopped: g.stopped, usage: g.usage, usageText: g.halt, before, after: liveOf(r.data()).tasks };
        if (g.halt && !g.stopped && !g.usage) res.after = Math.max(res.after, before);   // parked: the task phase ends
      } else {
        const p = r.data().projects.find((x) => x.name === step.name);
        res = (p && (await r.runOne({ ...r.optsFor(p, false), untilDone: true }))) || { error: 'could not start' };
        await r.reload();
      }
      AutoAll.after(st, step, { ...res, stopped: !!res.stopped || halted, usage: !!usageHit, usageText: usageHit });
    }
    const fin = st; cur = '';
    RunUI.addLine(AutoAll.endLine(fin), undefined, AutoAll.needsYou(fin) ? 'console-needs' : null);
    try { const w = await window.api.autoAllSummary({ done: fin.done, parked: fin.parked, failed: fin.failed, halt: fin.halt }); if (!w || !w.ok) RunUI.addLine('Owner Inbox summary not written: ' + ((w && w.error) || 'unknown error')); } catch (e) { RunUI.addLine('Owner Inbox summary not written: ' + e.message); }
    st = null; paint(); r.refresh(); r.reload();
  }
  function stopAuto() {
    if (!st) return;
    halted = true; st.halt = 'stopped by you';
    const r = R(), d = r.data();
    for (const p of (d ? d.projects : [])) if (RunUI.isRunning(p.name)) RunUI.stop(p.name);
    paint();
  }

  function init() {
    const b = $('autoAllBtn'), s = $('autoAllStop');
    if (b) b.addEventListener('click', go);
    if (s) s.addEventListener('click', stopAuto);
    // The usage rule inside a project's loop halts the whole Auto run (never loosened by moving on).
    window.api.onRunLine(({ line }) => { if (st && window.AutoAll && AutoAll.USAGE.test(String(line || ''))) usageHit = String(line).trim().slice(0, 160); });
    paint();
  }
  document.addEventListener('DOMContentLoaded', init);
  return { paint, active };
})();
window.AutoAllUI = AutoAllUI;
