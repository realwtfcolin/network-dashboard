'use strict';
// V1.2.60: pure rules for the sidebar tab count badges and the Subagent slots (UI in src/renderer/slotsui.js).
// Works in Node (selfTest) and the renderer (window.Slots).
(() => {
  const MIN_SLOTS = 3, MAX_SLOTS = 5, DEFAULT_SLOTS = 4;
  const slotCount = (c) => { const n = Math.floor(Number(c)); return Number.isFinite(n) ? Math.max(MIN_SLOTS, Math.min(MAX_SLOTS, n)) : DEFAULT_SLOTS; };

  // Tab badge: hidden at 0, 99+ above 99. kind: 'tasks' | 'projects' | 'agents'.
  const NOUN = { tasks: ['task waiting', 'tasks waiting'], projects: ['pending change', 'pending changes'], agents: ['assistant running', 'assistants running'] };
  function badge(kind, count) {
    const n = Math.max(0, Math.floor(Number(count)) || 0), w = NOUN[kind] || ['item', 'items'];
    return { hidden: n === 0, text: n > 99 ? '99+' : String(n), title: `${n} ${n === 1 ? w[0] : w[1]}` };
  }

  // The project a task text names (first known project name found), or '' for a vault-only task.
  function projectOf(text, names) {
    const t = String(text || '').toLowerCase();
    for (const n of names || []) if (n && t.includes(String(n).toLowerCase())) return n;
    return '';
  }
  // Which waiting task may start next. tasks: [{ text, role }] oldest first. running: [{ role, task }] (live assistants).
  // A task is independent when no running assistant has its role (a role takes its oldest task) and none works on the same project.
  // Returns { task } or { none: true, waiting: n } (waiting > 0 means: wait, do not switch off).
  function pickTask(tasks, running, names) {
    const list = Array.isArray(tasks) ? tasks.filter((t) => t && t.role) : [];
    const busyRoles = new Set((running || []).map((r) => r.role)), busyProj = new Set((running || []).map((r) => projectOf(r.task, names)).filter(Boolean));
    const seen = new Set();
    for (const t of list) {
      if (seen.has(t.role)) continue;   // a role always takes its oldest task
      seen.add(t.role);
      if (busyRoles.has(t.role)) continue;
      const p = projectOf(t.text, names);
      if (p && busyProj.has(p)) continue;
      return { task: t };
    }
    return { none: true, waiting: list.length };
  }
  // Slot list: [{ n, on }]. All start off.
  const makeSlots = (c) => Array.from({ length: slotCount(c) }, (_, i) => ({ n: i + 1, on: false }));
  const setSlot = (slots, n, on) => slots.map((s) => (s.n === n ? { ...s, on: !!on } : s));
  // After a tick: a slot that is on, not running and has no waiting task at all switches itself off.
  const settle = (slot, running, pick) => (slot.on && !running && pick && pick.none && !pick.waiting ? { ...slot, on: false } : slot);

  function selfTest() {
    const f = [];
    if (slotCount(undefined) !== 4 || slotCount(1) !== 3 || slotCount(9) !== 5 || slotCount(5) !== 5 || slotCount('x') !== 4) f.push('slot count clamp');
    if (!badge('tasks', 0).hidden || badge('tasks', 1).hidden || badge('tasks', 99).text !== '99' || badge('tasks', 100).text !== '99+' || badge('tasks', 5000).text !== '99+') f.push('badge hides at 0 and caps at 99+');
    if (badge('tasks', 2).title !== '2 tasks waiting' || badge('tasks', 1).title !== '1 task waiting' || badge('agents', 3).title !== '3 assistants running' || badge('projects', 1).title !== '1 pending change') f.push('badge tooltip');
    if (!badge('projects', -4).hidden || !badge('agents', 'x').hidden) f.push('badge bad input');
    const names = ['Network Dashboard', 'Pixel Game'];
    const T = [{ text: 'fix Network Dashboard bug', role: 'Builder' }, { text: 'tidy vault', role: 'Vault Librarian' }, { text: 'more Network Dashboard work', role: 'Art Director' }, { text: 'second builder job', role: 'Builder' }];
    if (!pickTask(T, [], names).task || pickTask(T, [], names).task.role !== 'Builder') f.push('pick: oldest first when nothing runs');
    if (pickTask(T, [{ role: 'Builder', task: 'x' }], names).task.role !== 'Vault Librarian') f.push('pick: skips a busy role');
    if (pickTask(T, [{ role: 'Vault Librarian', task: 'Network Dashboard thing' }, { role: 'Builder', task: 'q' }], names).task) f.push('pick: same project and busy role must wait');
    const w = pickTask([T[0]], [{ role: 'Builder', task: 'y' }], names);
    if (!w.none || w.waiting !== 1) f.push('pick: blocked but waiting');
    if (!pickTask([], [], names).none || pickTask([], [], names).waiting !== 0) f.push('pick: empty');
    let s = makeSlots(4);
    if (s.length !== 4 || s.some((x) => x.on)) f.push('slots start off');
    s = setSlot(s, 2, true);
    if (!s[1].on || s[0].on || s[2].on) f.push('slot enable');
    s = setSlot(s, 2, false);
    if (s[1].on) f.push('slot disable');
    s = setSlot(s, 3, true);
    if (settle(s[2], false, { none: true, waiting: 0 }).on) f.push('slot switches off when nothing is left');
    if (!settle(s[2], false, { none: true, waiting: 2 }).on || !settle(s[2], true, { none: true, waiting: 0 }).on) f.push('slot stays on while work waits or runs');
    // V1.2.60-1: the Nightly card (wrapper .schedWrap) is shown in the Tasks tab only: the Projects tab rule hides it.
    try {
      const fs = require('fs'), path = require('path'), r = path.join(__dirname, '..', 'renderer');
      const css = fs.readFileSync(path.join(r, 'style.css'), 'utf8'), ui = fs.readFileSync(path.join(r, 'nightlyui.js'), 'utf8'), pn = fs.readFileSync(path.join(r, 'panels.js'), 'utf8');
      if (!/'schedWrap'/.test(ui) || !/data-ltab="projects"\] #projects > \.schedWrap/.test(css)) f.push('Nightly card must be hidden in the Projects tab');
      if (!/NightlyUI\.build\(\)/.test(pn) || /data-ltab="tasks"\][^{]*\.schedWrap/.test(css)) f.push('Nightly card must show in the Tasks tab');
    } catch (e) { if (e && e.code !== 'ENOENT') f.push('tab check ' + e.message); }
    return f;
  }

  const T = { MIN_SLOTS, MAX_SLOTS, DEFAULT_SLOTS, slotCount, badge, projectOf, pickTask, makeSlots, setSlot, settle, selfTest };
  if (typeof module !== 'undefined' && module.exports) module.exports = T;
  else window.Slots = T;
})();
