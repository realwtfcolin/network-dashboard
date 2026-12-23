'use strict';
// V1.2.60: count badges on the three sidebar tabs and the Subagent slots (rules in ../core/slots.js).
// A slot is off and grayed until Colin enables it (after a confirm card). An enabled slot starts one assistant on the next
// independent waiting task, then the next, and switches itself off when no task is left. Each start goes through
// LanesUI.start, so the startup gate, the 5-hour usage rule (UsageLimit.MAX_FIVE) and the role / lane limits all apply; writes to shared
// notes stay in run-task.mjs (safe-write.mjs). All vault text goes in via textContent (never innerHTML).
const SlotsUI = (() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, ...kids) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null) e.append(k);
    return e;
  };
  const POLL_MS = 6000, GRACE_MS = 15000;
  let data = null, runs = [], runsAt = 0, slots = Slots.makeSlots(), polling = false, ticking = false;
  const held = new Map();   // slot n -> { lane, role, task, at } (the assistant a slot started)
  const msgs = new Map();   // slot n -> short status line
  let sec = null;

  const gtOf = () => (data && data.projects ? data.projects.find((p) => p.general) : null) || null;
  const names = () => (data && data.projects ? data.projects.filter((p) => !p.general).map((p) => p.name) : []);
  const short = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
  const clean = (t) => String(t || '').replace(/\s*\[hq \w+ \w+\]$/, '');

  // --- tab badges ---
  const TABS = [['ltTasks', 'tasks'], ['ltProjects', 'projects'], ['ltAgents', 'agents']];
  function counts() {
    const g = gtOf();
    return {
      tasks: g ? (g.allWaiting != null ? g.allWaiting : (g.tasks || []).length) : 0,
      projects: data && data.projects ? data.projects.filter((p) => !p.general).reduce((a, p) => a + (Number(p.inboxNew) || 0), 0) : 0,
      agents: runs.length,
    };
  }
  function paintBadges() {
    const c = counts();
    for (const [id, kind] of TABS) {
      const btn = $(id);
      if (!btn) continue;
      let b = btn.querySelector('.tabBadge');
      if (!b) { b = h('span', 'tabBadge'); btn.append(b); }
      const v = Slots.badge(kind, c[kind]);
      b.hidden = v.hidden; b.textContent = v.text; b.title = v.title;
    }
  }

  // --- roster poll (who is running) ---
  async function poll() {
    if (polling || !window.api || !window.api.agentsList) return;
    polling = true;
    try { const r = await window.api.agentsList(); if (r && r.ok) { runs = r.runs || []; runsAt = Date.now(); } } catch { /* keep the last list */ }
    polling = false;
    for (const [n, hd] of Array.from(held)) if (Date.now() - hd.at > GRACE_MS && !runs.some((r) => r.lane === hd.lane)) { held.delete(n); }
    paintBadges(); tick(); paint();
  }

  // --- the engine ---
  const liveRuns = () => {
    const m = runs.filter((r) => r.role).map((r) => ({ role: r.role, task: r.task || '' }));
    for (const hd of held.values()) if (!runs.some((r) => r.lane === hd.lane)) m.push({ role: hd.role, task: hd.task });
    return m;
  };
  async function tick() {
    if (ticking || !data) return;
    ticking = true;
    try {
      const g = gtOf();
      const blocked = g && g.paused ? 'The General tasks lane is paused: click Resume on its card first.' : window.GtAutoUI && GtAutoUI.active() ? 'Auto run is working through the General tasks queue.' : '';
      for (const s of slots.slice()) {
        if (!s.on) continue;
        if (held.has(s.n)) { msgs.delete(s.n); continue; }
        const pick = Slots.pickTask(g ? g.tasks : [], liveRuns(), names());
        const after = Slots.settle(s, false, pick);
        if (!after.on) { slots = Slots.setSlot(slots, s.n, false); msgs.set(s.n, 'No task is left: switched off.'); continue; }
        if (!pick.task) { msgs.set(s.n, 'Waiting: every waiting task needs a role or project that is busy.'); continue; }
        const t = pick.task;
        const r = await LanesUI.start({ text: clean(t.text), role: t.role, level: 'medium', data, rosterRuns: runs, blocked, existing: true });
        if (r.ok) { held.set(s.n, { lane: r.lane, role: t.role, task: clean(t.text), at: Date.now() }); msgs.delete(s.n); }
        else msgs.set(s.n, 'Waiting: ' + r.error);
      }
    } finally { ticking = false; }
  }

  async function toggle(n, want) {
    if (!want) {
      slots = Slots.setSlot(slots, n, false); msgs.delete(n);
      const hd = held.get(n);
      if (hd) { try { await LanesUI.stop(hd.lane, false); msgs.set(n, 'Stopping after its current step.'); } catch { /* ignore */ } }
      paint(); return;
    }
    const ok = await RunUI.confirmModal('Turn on this subagent slot?', [
      h('div', null, 'This starts a new Claude session for each task it takes, and uses more of your tokens than working on one task at a time.'),
      h('div', 'muted', `It works on the next independent task (not the same role or project as a task another assistant has open), then the next, until none are left, then it switches itself off. It will not start while your 5-hour usage is at about ${UsageLimit.MAX_FIVE}% or higher. Stop ends it after its current step.`)], 'Turn on');
    if (!ok) return;
    slots = Slots.setSlot(slots, n, true); msgs.delete(n);
    paint(); tick().then(paint);
  }

  // --- the Subagents section (placed in the Subagents tab by agentsui.js) ---
  function paint() {
    if (!sec) return;
    const g = gtOf(), waiting = g ? (g.allWaiting != null ? g.allWaiting : (g.tasks || []).length) : 0;
    const anyRun = runs.length > 0;
    sec.replaceChildren();
    for (const s of slots) {
      const hd = held.get(s.n), running = !!hd;
      const lit = s.on || running;
      const card = h('div', 'card slotCard' + (lit ? ' slotOn' : ' slotOff') + (running ? ' agRunning' : ''));
      const cb = h('input'); cb.type = 'checkbox'; cb.checked = s.on;
      const canEnable = s.on || waiting > 0 || anyRun;   // grayed and disabled until something waits or runs
      cb.disabled = !canEnable;
      cb.setAttribute('aria-label', `Enable subagent slot ${s.n}`);
      cb.addEventListener('change', () => toggle(s.n, cb.checked).then(paint));
      const lab = h('label', 'slotSwitch', cb, ' Enable');
      lab.title = canEnable ? 'Work through waiting tasks on its own (asks first)' : 'Disabled until a task is waiting or something is running';
      const row = h('div', 'cardRow1', h('span', 'name', `Subagent ${s.n}`), lab);
      card.append(row);
      if (running) {
        const line = h('div', 'agDoing', h('span', 'agDot'), h('span', 'agDoingText', `${Lanes.laneName(hd.lane)} · ${hd.role} · ${short(hd.task, 60)}`));
        line.title = hd.task;
        const stop = h('button', 'agStop', 'Stop');
        stop.title = 'Switch this slot off and stop its assistant after its current step';
        stop.addEventListener('click', () => toggle(s.n, false));
        line.append(stop); card.append(line);
      } else {
        card.append(h('div', 'muted slotNote', msgs.get(s.n) || (s.on ? 'On: looking for the next independent task.' : 'Off')));
      }
      sec.append(card);
    }
  }
  function section() {
    if (!sec) sec = h('div', 'slotList');
    paint();
    return sec;
  }

  function setData(d) {
    if (!d) return;
    data = d;
    const want = Slots.slotCount(d.config && d.config.SUBAGENT_SLOTS);
    if (slots.length !== want) { const next = Slots.makeSlots(want); for (const s of next) { const o = slots.find((x) => x.n === s.n); if (o) s.on = o.on; } slots = next; }
    paintBadges(); paint(); tick().then(paint);
  }
  setInterval(() => { if (!document.hidden) poll(); }, POLL_MS);
  setTimeout(poll, 1500);
  return { setData, section, paint, paintBadges, poll, runs: () => runs.slice() };
})();
window.SlotsUI = SlotsUI;
