'use strict';
// V1.2.35: top-bar "Auto run" for everything. Pure planning and stop logic; the per-project safeguards stay in
// run-round.mjs --until-done (definition of done, 8 rounds, 2 failed rounds, usage, git checkpoint, ask before push/deploy/delete).
// Works in Node (selfTest) and the renderer (window.AutoAll).
(() => {
  const STOPS = ['the definition of done is met (per project)', '8 rounds per project', 'two failed rounds in a row', 'about 90% of the 5-hour usage (real or recently calibrated numbers; otherwise it asks you to log a reading)', 'before any push, deploy or real delete it asks you first'];
  // V1.5.62: "Claude Code could not run" (the account limit, sign-in, network; NO_RUN in Claude/Automation/parking.mjs) halts the
  // whole Auto run the same way: nothing was parked for it, and every next step would fail for the same reason.
  const USAGE = /Run until done (stopped: 5-hour usage|ask: needs you: log a usage reading)|Claude Code could not run/i;
  const one = (s) => String(s || '').replace(/[|\r\n]+/g, ' ').trim();

  // What is waiting: queued General tasks first, then each project with pending changes or a current round.
  function plan(projects) {
    const ps = projects || [], gt = ps.find((p) => p.general);
    const tasks = gt && !gt.paused ? Number(gt.waiting) || 0 : 0;
    const projs = ps.filter((p) => !p.general && p.hasWork && !p.paused).map((p) => p.name);
    return { tasks, projects: projs, any: tasks > 0 || projs.length > 0 };
  }
  function buttonView(pl, o) {
    const x = o || {};
    if (x.active) return { disabled: false, running: true, tip: 'Auto run is working through everything waiting' };
    if (x.gate) return { disabled: true, running: false, tip: x.gate };
    if (!pl || !pl.any) return { disabled: true, running: false, tip: 'Nothing to do' };
    if (x.busy) return { disabled: true, running: false, tip: 'A run is in progress' };
    return { disabled: false, running: false, tip: 'Do all waiting work on its own' };
  }
  // Kind order for queued tasks: lessons, then changes, then findings (oldest first inside a kind; [] = oldest of any kind).
  const taskKinds = (counts) => { const k = ['lesson', 'change', 'finding', 'note'].find((x) => ((counts || {})[x] || 0) > 0); return k ? [k] : []; };
  const orderText = (pl) => [pl.tasks ? `${pl.tasks} General task${pl.tasks === 1 ? '' : 's'} (lessons, changes, findings)` : '', ...pl.projects.map((n) => `${n} (Run until done)`)].filter(Boolean);

  // Run state: General tasks first (stop that phase when a task is stuck), then projects one at a time.
  const start = (pl) => ({ projects: pl.projects.slice(), idx: 0, taskRuns: 0, taskCap: Math.max(0, pl.tasks) + 2, taskStuck: false, done: [], parked: [], failed: [], halt: '' });
  // live: { tasks: waiting now, has: (name) => still has work }. Returns { kind: 'task' } | { kind: 'project', name } | null.
  function next(st, live) {
    if (st.halt) return null;
    if (!st.taskStuck && st.taskRuns < st.taskCap && live && live.tasks > 0) return { kind: 'task' };
    while (st.idx < st.projects.length) {
      const n = st.projects[st.idx++];
      if (!live || !live.has || live.has(n)) return { kind: 'project', name: n };
    }
    return null;
  }
  // r: { code, error, stopped, usage, before, after } (before/after = waiting tasks, for kind 'task').
  function after(st, step, r) {
    const x = r || {}, name = step.kind === 'task' ? 'General tasks' : step.name;
    if (step.kind === 'task') st.taskRuns++;
    if (x.stopped) { st.halt = 'stopped by you'; return st; }
    if (x.usage) { st.halt = 'usage: ' + (x.usageText || 'the usage rule stopped the run'); if (!st.parked.includes(name)) st.parked.push(name); return st; }
    const ok = !x.error && x.code === 0;
    // V1.5.39-3: exit 3 = that one task was parked in Tasks.md (the picker skips it): note it and keep the task phase going.
    if (step.kind === 'task' && !x.error && x.code === 3) { if (!st.parked.includes(name)) st.parked.push(name); return st; }
    if (step.kind === 'task' && (!ok ||(x.after != null && x.before != null && x.after >= x.before))) { st.taskStuck = true; if (!st.parked.includes(name)) st.parked.push(name); return st; }
    if (ok) { if (!st.done.includes(name)) st.done.push(name); } else if (!x.error && x.code === 3) st.parked.push(name); else st.failed.push(name);
    return st;
  }
  const needsYou = (st) => !!(st.halt || st.parked.length || st.failed.length);
  const endLine = (st) => (needsYou(st) ? 'Stopped: needs you' : 'Finished: nothing left');
  function summaryLine(date, st) {
    const nv = needsYou(st), list = (a) => one(a.join(', ')) || 'nothing', lb = one(st.label) || 'Auto run (everything)';
    return `- ${date} | from Builder | to Colin | finding | In short: ${lb} ended: ${nv ? 'stopped, needs you' : 'nothing left'}. ` +
      `Title: ${lb} ended Asking you to: ${nv ? 'read what stopped or was parked; each failure went to the Debugger once and nothing repeats on its own' : 'test the builds and mark this done'}. ` +
      `Suggested decision: ${nv ? 'Decline - Something was parked or stopped; check it first.' : 'Approve - Everything waiting was done.'} ` +
      `Details: Done: ${list(st.done)}. Parked: ${list(st.parked)}. Failed: ${list(st.failed)}.${st.halt ? ' Halted: ' + one(st.halt) + '.' : ''} Each project's own Run until done summary is in the Owner Inbox too. needs Colin`;
  }
  // V1.2.49-4: true when an OPEN line with the same from, to, kind and text (date ignored) is already there.
  const lineKey = (l) => String(l).trim().replace(/^-\s*[^|]*\|/, '').trim();
  function hasOpen(text, line) {
    const open = String(text).replace(/\r\n/g, '\n').split(/^## Done/m)[0] || '', k = lineKey(line);
    return open.split('\n').some((l) => /^\s*-\s/.test(l) && lineKey(l) === k);
  }
  // Insert a line at the end of the "## Open" section of Handoffs.md text (before the next "## " heading).
  function appendOpen(text, line) {
    const ls = String(text).split('\n'), i = ls.findIndex((l) => /^## Open\b/.test(l));
    if (i < 0) return null;
    let j = i + 1; while (j < ls.length && !/^## /.test(ls[j])) j++;
    let k = j; while (k > i + 1 && ls[k - 1].trim() === '') k--;
    ls.splice(k, 0, line);
    return ls.join('\n');
  }

  function selfTest() {
    const f = [];
    const P = (o) => ({ name: 'X', hasWork: false, paused: false, ...o });
    const none = plan([P({ general: true, name: 'General tasks', waiting: 0 }), P({ name: 'A' })]);
    if (none.any || !buttonView(none, {}).disabled || buttonView(none, {}).tip !== 'Nothing to do') f.push('disabled when nothing is waiting');
    if (plan([P({ name: 'A', hasWork: true, paused: true })]).any) f.push('paused project counted');
    const pl = plan([P({ name: 'A', hasWork: true }), P({ general: true, name: 'General tasks', waiting: 2 }), P({ name: 'B', hasWork: true })]);
    if (buttonView(pl, {}).disabled || !buttonView(pl, { busy: true }).disabled || buttonView(pl, { active: true }).disabled) f.push('button states');
    // Order of work: tasks first, then projects in order.
    let st = start(pl), tasks = 2; const seen = [];
    const live = () => ({ tasks, has: () => true });
    for (let s = next(st, live()); s; s = next(st, live())) {
      seen.push(s.kind === 'task' ? 'T' : s.name);
      if (s.kind === 'task') { after(st, s, { code: 0, before: tasks, after: tasks - 1 }); tasks--; } else after(st, s, { code: s.name === 'A' ? 3 : 0 });
    }
    if (seen.join(',') !== 'T,T,A,B') f.push('order of work ' + seen.join(','));
    if (taskKinds({ lesson: 0, change: 1, finding: 3 }).join() !== 'change' || taskKinds({ lesson: 2, finding: 1 }).join() !== 'lesson' || taskKinds({}).length) f.push('task kind order');
    // A parked item does not stop the whole run, but the end line is never OK.
    if (!st.parked.includes('A') || !st.done.includes('B') || endLine(st) !== 'Stopped: needs you') f.push('parked item must not stop the run');
    // A stuck task stops the task phase only.
    st = start(pl); tasks = 2;
    let s = next(st, live()); after(st, s, { code: 0, before: 2, after: 2 });
    s = next(st, live()); if (!s || s.kind !== 'project' || s.name !== 'A') f.push('stuck task should move on to projects');
    // V1.5.39-5: a parked first task (exit 3) does not end the task phase; the second task still runs.
    st = start(pl); tasks = 2;
    s = next(st, live()); after(st, s, { code: 3, before: 2, after: 1 }); tasks = 1;
    s = next(st, live()); if (!s || s.kind !== 'task' || !st.parked.includes('General tasks') || st.taskStuck) f.push('parked task must not end the task phase');
    // Stop rules still enforced: usage halts everything, Stop halts everything.
    st = start(pl); tasks = 0; s = next(st, live()); after(st, s, { code: 3, usage: true });
    if (next(st, live()) !== null || endLine(st) !== 'Stopped: needs you') f.push('usage rule must halt the run');
    if (!USAGE.test('Stopped: needs you: Run until done stopped: 5-hour usage is about 80%') || !USAGE.test('Run until done ask: needs you: log a usage reading (estimate)') || USAGE.test('Run until done done: the definition of done is met')) f.push('usage regex');
    st = start(pl); s = next(st, { tasks: 0, has: () => true }); after(st, s, { stopped: true });
    if (next(st, live()) !== null) f.push('stop must halt the run');
    // V1.5.62: failures never repeat. A project is taken once per Auto run whatever its result (parked exit 3, failed exit 1),
    // and the next project still starts; "Claude Code could not run" (the account limit) halts everything like the usage rule.
    st = start(pl); tasks = 0; const order = [];
    for (let q = next(st, live()); q; q = next(st, live())) { order.push(q.name); after(st, q, { code: q.name === 'A' ? 1 : 3 }); }
    if (order.join() !== 'A,B' || !st.failed.includes('A') || !st.parked.includes('B') || endLine(st) !== 'Stopped: needs you') f.push('a failed or parked project must run once and the next must start: ' + order.join());
    if (!USAGE.test('STOPPED: Claude Code could not run: the account limit was reached. Nothing was parked.') || USAGE.test('V9.1.1 failed at the Builder step: sent to the Debugger once.')) f.push('could-not-run line must halt, a parked failure must not');
    if (/run again/i.test(summaryLine('2026-12-20', { done: [], parked: ['A'], failed: [], halt: '' }))) f.push('the summary must not tell Colin to run a failure again');
    st = start(pl); tasks = 0; for (let q = next(st, live()); q; q = next(st, live())) after(st, q, { code: 0 });
    if (endLine(st) !== 'Finished: nothing left') f.push('clean end line');
    const sl = summaryLine('2026-12-18', st);
    for (const k of ['| to Colin |', 'In short:', 'Title:', 'Asking you to:', 'Suggested decision:', 'Details:', 'needs Colin']) if (!sl.includes(k)) f.push('summary ' + k);
    const ap = appendOpen('# H\n\n## Open\n- a\n\n## Done\n- b', '- new');
    if (ap !== '# H\n\n## Open\n- a\n- new\n\n## Done\n- b') f.push('appendOpen ' + JSON.stringify(ap));
    if (appendOpen('no open', '- x') !== null) f.push('appendOpen without Open');
    if (!hasOpen('## Open\n- 2026-12-17 | from A | to B | finding | T\n## Done\n', '- 2026-12-18 | from A | to B | finding | T') || hasOpen('## Open\n## Done\n- 2026-12-17 | from A | to B | finding | T\n', '- 2026-12-18 | from A | to B | finding | T') || hasOpen('## Open\n- 2026-12-17 | from A | to C | finding | T\n', '- 2026-12-18 | from A | to B | finding | T')) f.push('hasOpen');
    return f;
  }

  const T = { STOPS, USAGE, plan, buttonView, taskKinds, orderText, start, next, after, needsYou, endLine, summaryLine, appendOpen, hasOpen, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.AutoAll = T;
})();
