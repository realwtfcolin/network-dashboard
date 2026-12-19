'use strict';
// Run buttons, console, Run all and pause controls (renderer side). All text via textContent.
const RunUI = (() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) if (k != null) e.append(k); return e; };
  let ctx = null, data = null, aborted = false, allMode = false;
  const running = new Set();   // projects with a run started from the dashboard
  const waiters = new Map();   // project -> resolve of its runOne promise
  const picks = new Map(); // project name -> level
  const startLevels = new Map(); // project name -> level its current dashboard run started with
  const startCaps = new Map();   // project name -> Auto caption at the start of its run (R5z18)
  const active = new Map();      // project name -> { role, model, effort, step } of the step running now (from the log)
  let lines = [], filter = '';

  // ---- console: every line carries its project, shown as a colored [Project] prefix ----
  const body = () => $('consoleBody');
  const colorOf = (name) => { const p = data && data.projects.find((x) => x.name === name); return (p && p.color) || '#9aa4b2'; };
  function lineEl(l) {
    const d = h('div', l.cls ? 'cline ' + l.cls : 'cline');
    if (l.cls === 'console-banner') d.style.color = colorOf(l.project);
    else if (l.project) { const s = h('span', 'cpref', `[${l.project}] `); s.style.color = colorOf(l.project); d.append(s); }
    if (l.parts) { // R5z52: banner with colored marks and a clickable Report line (one pre block)
      l.parts.forEach((p, i) => {
        if (i) d.append('\n');
        const from = p.from || 0;
        if (from) d.append(p.text.slice(0, from));
        const sp = h('span', (p.tone ? 'cb-' + p.tone : '') + (p.file ? ' cbLink' : ''), p.text.slice(from));
        if (p.file) { sp.title = 'Open this report'; sp.addEventListener('click', () => { if (window.ReportsUI) ReportsUI.show(l.project); window.api.openReport(l.project, p.file); }); }
        d.append(sp);
      });
      return d;
    }
    d.append(l.t);
    return d;
  }
  const shown = (l) => !filter || filter === '__mixed' || l.project === filter;
  // Split view (R5z19): one pane per running project (plus ended ones for 30 s), only the view is split.
  const paneState = {};
  const paneNames = () => (window.Panes ? Panes.visiblePanes(paneState, Date.now(), 30000) : []);
  const isSplit = () => filter === '' && paneNames().length >= 2;
  function paneEl(name) {
    const s = paneState[name], run = s.end == null;
    const dot = h('span', 'pdot' + (run ? ' on' : s.ok ? ' ok' : ' bad'));
    const pname = h('b', 'pname', name); pname.style.color = colorOf(name);
    const head = h('div', 'phead', dot, pname, h('span', 'pround', (() => { const pr = data && data.projects.find((x) => x.name === name); return (pr && pr.roundNum) || 'Round: N/A'; })()), h('span', 'ptime', Panes.clock((s.end || Date.now()) - s.start)));
    if (run) { const b = h('button', 'pstop', 'Stop'); b.addEventListener('click', () => stop(name)); head.append(b); }
    else { head.append(h('span', 'pres', s.ok ? 'Finished OK' : 'Failed')); const x = h('button', 'pclose', '×'); x.title = 'Close this pane'; x.addEventListener('click', () => { s.closed = true; renderConsole(); }); head.append(x); }
    const pb = h('div', 'pbody'); pb.dataset.pane = name;
    pb.replaceChildren(...Panes.splitByProject(lines, [name])[name].map(lineEl));
    const box = h('div', 'cpane', head, pb); box.dataset.box = name;
    return box;
  }
  function renderConsole() {
    const el = body();
    if (isSplit()) {
      el.classList.add('split');
      el.replaceChildren(...paneNames().map(paneEl));
      if (window.SplitDrag) SplitDrag.apply(el);
      for (const pb of el.querySelectorAll('.pbody')) pb.scrollTop = pb.scrollHeight;
      return;
    }
    el.classList.remove('split');
    el.replaceChildren(...lines.filter(shown).map(lineEl));
    el.scrollTop = el.scrollHeight;
  }
  function addLine(t, project, cls, parts) {
    const max = (data && data.config.CONSOLE_MAX_LINES) || 2000;
    const l = { t, project: project || null, cls: cls || '', parts: parts || null };
    lines.push(l);
    if (lines.length > max) { lines = lines.slice(-max); renderConsole(); return; }
    if (body().classList.contains('split')) {
      const pb = l.project && body().querySelector(`.pbody[data-pane="${CSS.escape(l.project)}"]`);
      if (pb) { pb.append(lineEl(l)); pb.scrollTop = pb.scrollHeight; }
      return;
    }
    if (shown(l)) { if (lines.length === 1) body().textContent = ''; body().append(lineEl(l)); body().scrollTop = body().scrollHeight; }
  }
  function openConsole() { $('console').classList.remove('collapsed'); }
  function clearConsole() { lines = []; body().textContent = ''; for (const k of Object.keys(paneState)) if (paneState[k].end != null) paneState[k].closed = true; }
  // Pane lifecycle: called from setBusy.
  function paneBusy(name, on, ok) {
    const p = data && data.projects.find((x) => x.name === name);
    if (on) paneState[name] = { start: Date.now(), end: null, ok: false, closed: false, round: (p && p.currentRound && p.currentRound !== 'none') ? p.currentRound : '' };
    else if (paneState[name] && paneState[name].end == null) { paneState[name].end = Date.now(); paneState[name].ok = !!ok; setTimeout(renderConsole, 30500); }
    renderConsole();
  }
  setInterval(() => {
    if (!body().classList.contains('split')) return;
    for (const box of body().querySelectorAll('.cpane')) {
      const s = paneState[box.dataset.box], t = box.querySelector('.ptime');
      if (s && t) t.textContent = Panes.clock((s.end || Date.now()) - s.start);
    }
  }, 1000);
  function updateNote() {
    const n = running.size;
    $('consoleNote').textContent = n >= 2 ? `${n} runs at once: your usage fills about ${n === 2 ? 'twice' : n + ' times'} as fast.` : '';
  }
  function fillFilter() {
    const sel = $('consoleFilter'), want = ['', '__mixed', ...data.projects.map((p) => p.name)];
    if (Array.from(sel.options).map((o) => o.value).join('|') === want.join('|')) return;
    sel.replaceChildren(...want.map((v) => { const o = h('option', null, v === '' ? 'All (split when 2+ run)' : v === '__mixed' ? 'All (mixed)' : v); o.value = v; return o; }));
    sel.value = want.includes(filter) ? filter : ''; filter = sel.value;
  }
  function copyConsole() {
    const t = lines.map((l) => (l.project ? `[${l.project}] ` : '') + l.t).join('\n');
    const ta = h('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); } catch {} ta.remove();
  }

  // ---- modal (Esc and click outside close; Cancel focused; red confirm) ----
  function confirmModal(title, kids, confirmText) {
    return new Promise((resolve) => {
      const ok = h('button', 'danger', confirmText), cancel = h('button', null, 'Cancel');
      const box = h('div', 'modal', h('h3', null, title), ...kids, h('div', 'modalBtns', cancel, ok));
      const back = h('div', 'backdrop', box);
      const close = (v) => { document.removeEventListener('keydown', onKey, true); back.remove(); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(false); } };
      back.addEventListener('mousedown', (e) => { if (e.target === back) close(false); });
      cancel.addEventListener('click', () => close(false));
      ok.addEventListener('click', () => close(true));
      document.addEventListener('keydown', onKey, true);
      document.body.append(back);
      cancel.focus();
    });
  }

  // ---- running ----
  function applyEvent(ev, name) { if (ev && ctx) ctx.applyEvent(ev, name); }
  const exitOk = new Map(); // project -> last exit was OK
  function setBusy(name, on) {
    if (on) running.add(name); else running.delete(name);
    paneBusy(name, on, exitOk.get(name));
    $('stopAll').hidden = !running.size;
    if ($('runAll')) $('runAll').disabled = !!allMode;
    updateNote();
    ctx.refresh();
    if (window.AutoAllUI) AutoAllUI.paint();
  }
  // V1.0.23: every run entry (Run round, Test run, task, handoff, nightly) passes here; locked until the startup gate opens.
  // Audit 2026-12-18: setupui.js fires 'gate:change' while its own `const SetupUI` is still being created, and reading it
  // then throws (an error in the console on every start). gateNow() returns null in that moment instead.
  const gateNow = () => { try { return typeof SetupUI === 'undefined' ? null : SetupUI.gate(); } catch (e) { return null; } };
  const gateOpen = () => { const g = gateNow(); return !g || g.unlocked; };
  const gateLine = () => { const g = gateNow(); return g ? g.line : ''; };
  function paintGate() {
    const el = $('gateLine'), open = gateOpen();
    if (el) { el.textContent = open ? '' : gateLine(); el.hidden = open; el.classList.toggle('bad', !open && !!(gateNow() && gateNow().failed.length)); }
    if (data && ctx) ctx.refresh();
  }
  document.addEventListener('gate:change', paintGate);
  async function runOne(opts) {
    const name = opts.project;
    if (running.has(name)) return null;
    if (!gateOpen()) { openConsole(); addLine(gateLine(), name); return null; }
    if (opts.level) startLevels.set(name, opts.level);
    stoppedAt.delete(name);
    const sp = data && data.projects.find((x) => x.name === name);
    startCaps.set(name, opts.level === 'auto' && sp && sp.autoCaption ? sp.autoCaption : '');
    active.delete(name);
    if (!opts.dryRun && sp && !sp.general && window.PendFx) { PendFx.markProcessed(sp.id, sp.inboxNew || 0); ctx.refresh(); }
    openConsole();
    addLine(`> ${opts.dryRun ? 'Test run' : name === 'General tasks' ? 'Run' : opts.untilDone ? 'Run until done' : 'Run round'}`, name);
    if (window.RunAlert) RunAlert.markDry(name, !!opts.dryRun);
    setBusy(name, true);
    if (opts.untilDone && window.AutoLook) AutoLook.start(name);
    if (!opts.dryRun && window.api.usagePreview) { try { const pv = await window.api.usagePreview(name); if (pv && pv.ok) addLine(pv.text, name); } catch {} }
    const r = await window.api.runStart(opts);
    if (!r.ok) { addLine('Could not start: ' + r.error, name); if (window.AutoLook) AutoLook.end(name); setBusy(name, false); return { code: -1 }; }
    return new Promise((res) => { waiters.set(name, res); });
  }
  // Deploy: confirm every time, then the fixed run-deploy.mjs job (build, then the whitelisted Netlify deploy).
  async function deploy(p) {
    if (running.has(p.name)) return;
    const n = p.deploy.roundsSince;
    const ok = await confirmModal(`Deploy ${p.name}?`, [h('div', null, `Rounds included: ${n} (last deployed: ${p.deploy.lastDeployed || 'N/A'}).`), h('div', 'warnText', 'This goes live to the public.'), h('div', 'muted', 'Runs npm run build first, then the Netlify deploy. No usage is spent.')], 'Deploy');
    if (!ok) return;
    openConsole();
    addLine(`> Deploy ${p.name}`, p.name);
    setBusy(p.name, true);
    const r = await window.api.deployStart(p.name);
    if (!r.ok) { addLine('Could not start: ' + r.error, p.name); setBusy(p.name, false); }
  }
  // Send report: adds one failure line to the project's pending changes (after a confirm). Never automatic.
  async function sendReport(name, file) {
    if (!file) return;
    const ok = await confirmModal(`Send this failure to Claude to look at?`, [h('div', null, `${name}: ${file.replace(/\.md$/, '')}`), h('div', 'muted', 'Adds one line to the pending changes. The next Run round plans a fix from it.')], 'Send report');
    if (!ok) return;
    const r = await window.api.sendReport(name, file);
    openConsole();
    if (!r || !r.ok) addLine('Could not send report: ' + ((r && r.error) || 'unknown error'), name);
    else addLine(r.already ? 'Already sent' : 'Report sent', name);
  }
  // V1.2.59-3: Fix with Debugger: one confirm card (it costs usage), then one General task for the Debugger. Never automatic.
  async function fixWithDebugger(name, file) {
    if (!file) return;
    const ok = await confirmModal('Fix this report with the Debugger?', [h('div', null, `${name}: ${file.replace(/\.md$/, '')}`),
      h('div', 'muted', 'Queues one General task for the Debugger (skill Fix a Report). It costs usage when it runs, and the usage rule applies: it does not start while the 5-hour usage is too high.')], 'Fix with Debugger');
    if (!ok) return;
    const r = await window.api.debugReport(name, file);
    openConsole();
    if (!r || !r.ok) addLine('Could not queue the Debugger: ' + ((r && r.error) || 'unknown error'), name);
    else addLine(r.duplicate ? 'The Debugger task for this report is already waiting' : 'Queued for the Debugger (General tasks)', name);
  }
  // Publish live (Netlify): confirm every time, then the fixed build + deploy job. Never automatic.
  const runInfo = new Map(); // project -> { round, models[] } gathered from step lines for the finish banner (R5z34)
  const nothingRuns = new Set(); // projects whose current run printed "Nothing to do" (cleared at exit)
  const liveUrls = new Map(); // project -> last live URL seen in this session
  async function publish(p) {
    if (running.has(p.name)) return;
    const ok = await confirmModal(`Publish ${p.name} to the live site?`, [h('div', 'warnText', 'This goes live to the public.'), h('div', 'muted', 'Runs npm run build, then the Netlify deploy. No usage is spent.')], 'Publish live');
    if (!ok) return;
    openConsole();
    addLine(`> Publish live ${p.name}`, p.name);
    setBusy(p.name, true);
    const r = await window.api.publishStart(p.name);
    if (!r.ok) { addLine('Could not start: ' + r.error, p.name); setBusy(p.name, false); }
  }
  // Take offline / Put online (R5z55): only for Netlify projects without a Deploy setting; confirm every time.
  async function siteToggle(p) {
    if (running.has(p.name)) return;
    const off = p.siteState === 'offline';
    const ok = await confirmModal(off ? `Put ${p.name} back online?` : `Take ${p.name} offline?`, [
      h('div', off ? null : 'warnText', off ? 'Builds the project and deploys it to the live site again.' : 'Replaces the live site with a plain "temporarily offline" page. Your site is not erased.'),
      h('div', 'muted', 'Each deploy also uses a few Netlify credits.')], off ? 'Put online' : 'Take offline');
    if (!ok) return;
    openConsole();
    addLine(`> ${off ? 'Put online' : 'Take offline'} ${p.name}`, p.name);
    setBusy(p.name, true);
    const r = await (off ? window.api.siteOnline(p.name) : window.api.siteOffline(p.name));
    if (!r.ok) { addLine('Could not start: ' + r.error, p.name); setBusy(p.name, false); }
  }
  // Deploy (R5z) wins over Publish live (R5z3) when a project has both.
  const canPub = (p) => !p.general && !!(p.deploy || p.publish);
  const publishLive = (p) => (p.deploy ? deploy(p) : publish(p));
  // V1.2.36: two-stage Stop. First click: the run finishes its current step, writes a stop note and stops (Stopping...).
  // Second click (Stop now) or about 60 s without stopping: forced stop, plus a stop note from what is known.
  const stopping = new Map(); // project -> { line, timer }
  const stoppedAt = new Map(); // project -> true after a stop: the Run button says Resume (continues from the stopped item)
  const waitMs = () => window.STOP_WAIT_MS || 60000;
  const whereNow = (name) => { const a = active.get(name), ri = runInfo.get(name); return `${a ? `the ${a.label} step` : 'the current step'}${ri && ri.round ? ' of ' + ri.round : ''}`; };
  function paintStop() { const b = $('stopAll'); if (b) { b.textContent = stopping.size ? 'Stop now' : 'Stop'; b.title = stopping.size ? 'End the runs right away (forced stop)' : 'Stop every run after its current step'; } }
  function endStopping(name) { const s = stopping.get(name); if (s) clearTimeout(s.timer); stopping.delete(name); paintStop(); }
  function beginStopping(name, line, onTimeout) {
    stopping.set(name, { line, timer: setTimeout(onTimeout, waitMs()) });
    addLine(`Stopping... ${line}, then stopping. Click Stop now to end it right away.`, name);
    paintStop(); ctx.refresh();
  }
  async function stop(name) {
    aborted = true;
    if (window.GtAutoUI) GtAutoUI.halt();   // V1.2.44: Stop on an Auto run of the General tasks ends the whole loop
    if (stopping.has(name)) return forceStop(name, false);
    const r = await window.api.runStop(name);
    if (!r.ok) { addLine('Could not stop: ' + (r.error || 'not running'), name); return; }
    if (!r.graceful) { addLine('Stop requested. A partial round may exist; check the project before running again.', name); return; }
    beginStopping(name, `Finishing ${whereNow(name)}`, () => { if (running.has(name)) forceStop(name, true); else endStopping(name); });
  }
  async function forceStop(name, timedOut) {
    endStopping(name);
    addLine(timedOut ? 'It did not stop within about 60 seconds: forcing the stop.' : 'Stop now: forcing the stop.', name);
    const r = await window.api.runStop(name, true);
    if (!r.ok) addLine('Could not stop: ' + (r.error || 'not running'), name);
    ctx.refresh();
  }
  // The top-bar Stop asks every run the dashboard started to stop; a second click forces them.
  function stopAll() { for (const n of Array.from(running)) stop(n); }
  async function stopExternal(p) {
    if (stopping.has(p.name)) return forceExternal(p, false);
    const ok = await confirmModal(`Stop the run in progress for ${p.name}?`, [h('div', null, 'It finishes its current step, saves where it was, then stops. Click Stop now to end it right away.')], 'Stop');
    if (!ok) return;
    openConsole();
    const r = await window.api.runStopExternal(p.name);
    if (!r.ok) { addLine('Could not stop: ' + r.error, p.name); return; }
    if (!r.graceful) { stoppedAt.set(p.name, true); ctx.reload(); return; }
    beginStopping(p.name, 'Finishing the current step', () => {
      const q = data && data.projects.find((x) => x.name === p.name);
      if (q && q.running) forceExternal(p, true); else { endStopping(p.name); stoppedAt.set(p.name, true); ctx.reload(); }
    });
  }
  async function forceExternal(p, timedOut) {
    endStopping(p.name);
    addLine(timedOut ? 'It did not stop within about 60 seconds: forcing the stop.' : 'Stop now: forcing the stop.', p.name);
    const r = await window.api.runStopExternal(p.name, true);
    if (!r.ok) addLine('Could not stop: ' + r.error, p.name);
    else { stoppedAt.set(p.name, true); addLine('Stopped by you (forced). Click Resume to continue from where it stopped.', p.name); }
    ctx.reload();
  }
  async function clearLock(p) {
    const ok = await confirmModal(`Clear the lock for ${p.name}?`, [h('div', null, 'Only the lock file is deleted. Use this only if no run is really going.')], 'Clear lock');
    if (!ok) return;
    const r = await window.api.runClearLock(p.name);
    addLine(r.ok ? 'Lock cleared.' : 'Could not clear lock: ' + r.error, p.name);
    ctx.reload();
  }
  const levelOf = (p) => picks.get(p.name) || (data.priorities && data.priorities[p.name]) || 'auto';
  // Level the Build step will use: the chosen level, or under Auto the round's recommended level (Medium if missing).
  const buildLevel = (p, lv) => (lv === 'auto' ? (p && p.auto && p.auto.build) || 'medium' : lv);
  const levelInfo = (id) => (data.priorityLevels || []).find((l) => l.id === id) || { id, label: id, desc: '', gauge: 2, describe: '' };
  const sugLine = (p) => p.general ? h('div', 'muted', 'Runs the first waiting task.') : h('div', 'muted', `Suggested effort for ${p.roundNum || 'Round: N/A'}: `, window.Chips && Chips.levelIcon((p.suggested && p.suggested.level) || 'low'), ` ${levelInfo((p.suggested && p.suggested.level) || 'low').label}`);
  // Compact model + effort chips for the Builder and Project Manager at a level (from the priority table).
  // Under Auto: Builder at the Build level, Project Manager at the Plan level (Review when nothing to plan).
  function chipsFor(level, p) {
    const tbl = data.priorityTable || {}, line = h('div', 'chipLine');
    const a = (p && p.auto) || {}, lvFor = (role) => (level !== 'auto' ? level : role === 'Builder' ? a.build || 'medium' : a.plan || a.review || 'low');
    for (const role of ['Builder', 'Project Manager']) {
      const c = tbl[role] && tbl[role][lvFor(role)];
      if (!c) continue;
      line.append(window.Chips.chip(role, c.model, c.effort, p && p.color, true, !!(p && p.running)));
    }
    return line;
  }
  const optsFor =(p, dryRun) => ({ project: p.name, dryRun, level: levelOf(p), ...(p.general && window.GtAdd ? { kinds: GtAdd.activeKinds(p) } : {}) });
  const sugHigh = (p) => !!(p.suggested && p.suggested.level === 'high');
  // A real run at High asks first, unless the suggestion is also High.
  async function highOk(p, dryRun) {
    if (dryRun || levelOf(p) !== 'high') return true;
    // V1.0.16-4: a high or stale 5-hour reading asks for a new number first (optional to fill in).
    const pts = (data && data.usagePoints) || [];
    const warn = window.UsageLog ? window.UsageLog.highWarning(pts[pts.length - 1] || null, Date.now()) : '';
    if (warn) {
      const a = h('input'), b = h('input');
      for (const [i, ph] of [[a, '5-hour %'], [b, 'Weekly %']]) { i.type = 'number'; i.min = 0; i.max = 100; i.placeholder = ph; i.style.width = '90px'; i.style.marginRight = '6px'; }
      const ok = await confirmModal('Run on High?', [h('div', 'warnText', warn), h('div', null, 'Please log a new reading from the usage page (optional):'), h('div', null, a, b), h('div', null, `${p.name}: High uses more of your usage. Continue?`)], 'Run on High');
      if (ok && a.value !== '' && b.value !== '') await window.api.usageLog(window.UsageLog.clamp(a.value), window.UsageLog.clamp(b.value));
      return ok;
    }
    if (sugHigh(p)) return true; // High is what the round recommends: no warning
    return confirmModal('Run on High?', [h('div', null, `${p.name}: High uses more of your usage (stronger models, more effort). ${levelInfo('high').describe}`), chipsFor('high', p), sugLine(p), h('div', null, 'Continue?')], 'Run on High');
  }
  // R5z43: "Run <Role>" on an Open handoff: queue one General task for that role, then start the General tasks run.
  const gtCard = () => data && data.projects.find((p) => p.general);
  const busyLanes = () => (data ? data.projects.filter((p) => p.running || running.has(p.name)) : []).map((p) => ({ project: p.name }));
  const canRunHandoff = (x) => !!(window.HandoffRun && gtCard() && HandoffRun.handoffTask(x) && HandoffRun.canRun(x.to, busyLanes()) && !gtCard().paused);
  async function runHandoff(x) {
    const gt = gtCard(), t = window.HandoffRun && HandoffRun.handoffTask(x, '[[Handoffs]]');
    if (!gt || !t || !HandoffRun.canRun(t.role, busyLanes())) return;
    const lv = levelOf(gt), lvl = levelInfo(buildLevel(gt, lv));
    const ok = await confirmModal(`Have ${t.role} handle this now?`, [
      h('div', null, `"${(x.summary || x.text || '').slice(0, 120)}"`),
      h('div', 'muted', `Adds one General task for ${t.role} and starts the General tasks run. Effort and model: ${lv === 'auto' ? 'Auto' : lvl.label} (${lvl.label} for this task).`),
      chipsFor(lv, gt), h('div', 'muted', 'The role moves the handoff to Done itself.')], `Run ${t.role}`);
    if (!ok) return;
    const r = await window.api.taskAdd(t.text, t.role);
    if (!r || !r.ok) { openConsole(); addLine('Could not add the task: ' + ((r && r.error) || 'unknown error'), 'General tasks'); return; }
    startOne(gt, false);
  }
  // V1.0.21: unattended nightly pass: queue one fixed Vault Librarian task and start the General tasks run (no prompts).
  async function runNightly(text, role) {
    const gt = gtCard();
    if (!gt || gt.paused || gt.running || running.has(gt.name)) return { ok: false, error: 'The General tasks lane is busy or paused.' };
    if (!gateOpen()) return { ok: false, error: gateLine() };
    const r = await window.api.taskAdd(text, role);
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'Could not add the task.' };
    runOne(optsFor(gt, false));
    return { ok: true };
  }
  // Subagents tab: queue one General task for a role, then run THAT role's task at the chosen level (low / medium / high).
  // Returns { ok, queued } when the lane cannot start now (the task waits in the queue), or { ok, started, code } after the run.
  async function deployRole(text, role, level) {
    const gt = gtCard();
    if (!gt) return { ok: false, error: 'There is no General tasks card.' };
    const r = await window.api.taskAdd(text, role);
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'Could not add the task.' };
    const why = gt.paused ? 'the General tasks lane is paused' : gt.running || running.has(gt.name) ? 'a General task is running' : !gateOpen() ? 'the startup check has not passed' : window.GtAutoUI && GtAutoUI.active() ? 'Auto run is working through the queue' : '';
    if (why) return { ok: true, queued: true, why };
    const res = await runOne({ project: gt.name, dryRun: false, level: ['low', 'medium', 'high'].includes(level) ? level : 'medium', kinds: [], role });
    return res ? { ok: true, started: true, code: res.code } : { ok: true, queued: true };
  }
  async function startOne(p, dryRun) { if (await highOk(p, dryRun)) runOne(optsFor(p, dryRun)); }
  // V1.2.8: Run until done: one confirm, then the run script loops by itself and stops on its own rules.
  async function startUntilDone(p) {
    const ok = await confirmModal('Run until done: ' + p.name + '?', [
      h('div', null, 'The Project Manager plans a round, the Builder builds and checks it, and the Project Manager compares the result with the definition of done, round after round.'),
      h('div', 'muted', 'Before each round the run script makes a local git checkpoint (commit and tag, never a push).'),
      h('div', 'muted', `It stops and asks you when the definition of done is met, after 8 rounds, above about ${UsageLimit.MAX_FIVE}% 5-hour usage, after 2 failed rounds in a row, or before any push, deploy or delete. A summary goes to your Owner Inbox.`),
      chipsFor(levelOf(p), p)], 'Run until done');
    if (ok && await highOk(p, false)) runOne({ ...optsFor(p, false), untilDone: true });
  }

  async function runAll() {
    const list = data.projects.filter((p) => !p.general && p.hasWork && !p.paused && !p.running && !running.has(p.name));
    if (!gateOpen()) { openConsole(); addLine(gateLine()); return; }
    if (!list.length) { openConsole(); addLine('Run all: no project has work.'); return; }
    const caps = data.config.CAPS;
    const ok = await confirmModal('Run all projects?', [
      h('div', 'muted', 'One round each. All of these start at the same time and run together.'),
      h('ul', null, ...list.map((p) => { const l = levelInfo(levelOf(p)); return h('li', null, `${p.name} (${p.roundNum || 'Round: N/A'}, Pending notes: ${p.inboxNew}) -${l.label} `, chipsFor(levelOf(p), p)); })),
      ...(list.some((p) => levelOf(p) === 'high' && !sugHigh(p)) ? [h('div', 'warnText', 'At least one project is on High: stronger models and more effort use more of your usage.')] : []),
      h('div', null, `Spending caps per step: Builder $${caps.builderUsd}, Project Manager $${caps.pmUsd}.`),
      h('div', 'warnText', `Running together uses more of your usage window at once: it fills about ${list.length + running.size} times as fast.`),
    ], 'Run all');
    if (!ok) return;
    aborted = false; allMode = true;
    $('runProgress').textContent = `Run all: ${list.length} running together`;
    await Promise.all(list.map((p) => runOne({ ...optsFor(p, false), rounds: 1 })));
    allMode = false; $('runProgress').textContent = '';
  }

  // ---- project card controls ----
  // Icon button with a short text label and a tooltip (at least 32 px high via CSS).
  function btn(text, fn, disabled, cls, icon, tip) {
    const b = h('button', 'ibtn' + (cls ? ' ' + cls : ''), icon ? h('span', 'ico', icon) : null, text);
    b.disabled = !!disabled; b.title = tip || text;
    b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
    return b;
  }
  // Priority: three buttons Low / Medium / High, one line under them with what the agents will use.
  function priorityControl(p) {
    const view = window.PrioView.priorityView(p, { mine: running.has(p.name), startLevel: running.has(p.name) ? startLevels.get(p.name) : '' }, levelOf(p));
    const cur = view.level, box = h('div', 'prio'), seg = h('div', 'tgroup');
    // Blue ring: under Auto the level the Build step will use; otherwise the round's suggestion.
    // R5z24: under Auto no ring; the manual levels are dimmed but stay clickable.
    const ringLevel = cur === 'auto' ? '' : p.suggested && p.suggested.level;
    for (const l of data.priorityLevels || []) {
      let bars = h('span', 'pbars');
      if (l.id === 'auto') bars = h('span', 'pbars pauto' + (cur === 'auto' ? ' autoOn' : ''), 'A');
      const sg = !view.locked && ringLevel === l.id;
      const sug = sg && cur !== l.id;
      const b = h('button', 'tbtn pbtn' + (cur === l.id ? ' on' : '') + (sug ? ' suggested' : '') + (cur === 'auto' && l.id !== 'auto' ? ' dimmed' : '') + (view.autoPick && view.autoPick === l.id ? ' autoPick' : ''), bars, h('span', null, l.label));
      b.setAttribute('aria-pressed', cur === l.id ? 'true' : 'false');
      if (view.locked) { b.disabled = true; b.title = 'The level is locked until this run finishes'; seg.append(b); continue; }
      const rnd = p.roundNum || 'Round: N/A';
      b.title = sg && cur === 'auto' ? `Auto will use ${l.label} for the Build step of ${rnd}` : sg && p.suggested ? `Suggested for ${rnd}: ${p.suggested.reason === 'guess' ? 'best guess' : (p.suggested.reason || 'recommended in TWEAKS.md')}` : `${l.label}: ${l.desc}`;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        picks.set(p.name, l.id); window.api.setPriority(p.name, l.id); ctx.refresh();
      });
      seg.append(b);
    }
    const sc = startCaps.get(p.name) || '';
    const lbl = view.locked ? (view.startLevel ? 'Running on ' + (view.startLevel === 'auto' && sc ? sc : levelInfo(view.startLevel).label) : 'Running') : 'Effort and model';
    const lvIc = view.locked && view.startLevel && window.Chips ? Chips.levelIcon(view.startLevel === 'auto' && sc ? (/(low|medium|high)/i.exec(sc) || [])[1] : view.startLevel) : null;
    box.append(h('div', 'muted', lvIc, lvIc ? ' ' : null, lbl), seg);
    if (!view.locked && cur === 'auto' && !p.general && p.autoCaption) box.append(h('div', 'muted autoCap', p.autoCaption));
    // While running: the real model of the active step (Plan, Build, Review) from the log, when known.
    const act = view.locked && active.get(p.name);
    if (act && window.Chips) {
      const line = h('div', 'chipLine', h('span', 'muted', act.label + ':'));
      line.append(window.Chips.chip(act.role, act.model, act.effort, p.color, true, true));
      box.append(line);
    } else if (!view.locked || view.startLevel) box.append(chipsFor(cur, p));
    return box;
  }
  function decorate(card, p) {
    const mine = running.has(p.name), locked = p.running || p.deploying || mine;
    const row = h('div', 'row');
    card.style.setProperty('--accent', p.color || '#8d88a3');
    const busyTip = 'A run is in progress';
    const idle = !locked && window.NoWork.nothingToRun(p);
    const state = locked ? 'running' : p.paused ? 'stopped' : idle ? 'nothing' : 'idle';
    const noGen = p.general && !p.waiting;
    const doResume = async () => {
      const l = levelInfo(levelOf(p));
      const ok = await confirmModal('Resume ' + p.name + '?', [h('div', null, `Clear the pause (delete PAUSED-${p.slug}.txt) and run ${p.general ? 'the next task' : (p.roundNum || 'Round: N/A')} at priority ${l.label}.`), chipsFor(levelOf(p), p), sugLine(p)], 'Resume');
      if (!ok) return;
      const r = await window.api.clearPause(p.name);
      if (!r.ok) { openConsole(); addLine('Resume failed, pause not cleared: ' + r.error, p.name); ctx.reload(); return; }
      addLine('Pause cleared.', p.name);
      await ctx.reload();
      startOne(p, false);
    };
    let stopLine = null;
    for (const d of window.Cardbuttons.cardButtons(state, p.pauseText)) {
      let fn, dis = d.disabled, cls = d.cls, label = d.label, tip = d.tip;
      if (d.id === 'stop') {
        fn = mine ? () => stop(p.name) : () => stopExternal(p); dis = !mine && !p.running; if (!mine) tip = 'Stop the run in progress (started outside the dashboard)';
        const sg = stopping.get(p.name);   // V1.2.36: Stopping... line, the button becomes Stop now
        if (sg) { label = 'Stop now'; tip = 'End it right away (forced stop)'; dis = false; stopLine = h('div', 'stoppingLine', `Stopping... ${sg.line}, then stopping`); }
      }
      else if (d.id === 'resume') { fn = doResume; if (!gateOpen()) dis = true, tip = gateLine(); }
      else if (d.id === 'until') continue;   // V1.2.14: Run until done is now an icon next to the GitHub icons (ghrow.js)
      else if (d.id === 'test') { fn = () => startOne(p, true); if (state === 'nothing') tip = window.NoWork.TIP; else if (state === 'running') dis = true, tip = busyTip; else dis = dis || noGen; }
      else {
        fn = () => startOne(p, false);
        if (!p.general) { const ui = untilInfo(p); const ab = btn('Auto run', () => startUntilDone(p), ui.disabled, 'autoRun', '∞', ui.tip); ab.setAttribute('aria-label', 'Auto run'); row.append(ab); }   // V1.2.16: left of Run
        if (p.general && window.GtAutoUI) { const gv = GtAutoUI.view(); const ab = btn('Auto run', () => GtAutoUI.go(), gv.disabled || state === 'running' || state === 'stopped', 'autoRun', '∞', gv.tip); ab.setAttribute('aria-label', 'Auto run'); row.append(ab); }   // V1.2.44: left of Run
        if (p.general) { label = 'Run'; tip =window.HQueue && window.GtAdd ? HQueue.runView(p.waiting, GtAdd.kindsOn(), p.kinds).tip : 'Run the first waiting task'; }
        if (state === 'nothing') tip = p.general ? 'No tasks are waiting' : window.NoWork.TIP; else dis = dis || noGen;
        if (state === 'idle' && !p.general && p.inboxNew > 0) cls = 'nudge runGo';
        if (state === 'idle' && stoppedAt.has(p.name)) { label = 'Resume'; tip = 'Continue from where you stopped'; }   // V1.2.36
      }
      if (d.id !== 'stop' && !gateOpen()) { dis = true; tip = gateLine(); }
      row.append(btn(label, fn, dis, cls, d.icon, tip));
    }
    if (p.running && !mine) row.append(btn('Clear lock', () => clearLock(p), false, 'grayBtn', '🔓', 'Delete only the lock file if this run is stuck'));
    if (!allMode && $('runAll')) {
      const ra = $('runAll'), none = !data.projects.some((q) => !q.general && q.hasWork && !q.paused && !q.running && !running.has(q.name));
      ra.disabled = none || !gateOpen(); ra.title = !gateOpen() ? gateLine() : none ? window.NoWork.TIP : 'Run one round for every project with work';
    }
    card.classList.toggle('running-glow', !!locked);
    if (p.general && window.GtAutoUI && GtAutoUI.active()) {   // V1.2.44: orange Auto run look with progress while the task loop runs
      card.classList.add('gtAutoOn');
      const pg = h('div', 'cardRow2 gtAutoProg', h('span', 'autoIcon', '∞'), 'Auto run: ' + GtAutoUI.view().progress);
      card.append(pg);
    } else card.classList.remove('gtAutoOn');
    if (stopLine) card.append(stopLine);
    card.append(row);
    // Publish live lives in the heading (rocket) and the info pop-up, not in this button row.
    const r1 = card.querySelector('.cardRow1');
    if (r1 && canPub(p)) {
      const many = p.deploy && p.deploy.roundsSince >= 5;
      const rv = !p.deploy && p.publish ? Sitebtn.rocketView(p.siteState) : Sitebtn.rocketView();
      const rk = h('button', 'rocketBtn' + (many ? ' warn' : '') + (rv.cls ? ' ' + rv.cls : ''), rv.icon);
      rk.disabled = locked || p.paused || !!p.deploying; rk.title = rv.label + (many ? ' (5 or more rounds since the last deploy)' : '');
      rk.setAttribute('aria-label', rv.label);
      rk.addEventListener('click', (e) => { e.stopPropagation(); (rv.action === 'publish' ? publishLive(p) : siteToggle(p)); });
      const col = h('div', 'rocketCol', rk);
      r1.append(col);
      if (!p.deploy && p.publish) {
        const sv = Sitebtn.siteBtnView(p.siteState);
        const sb = h('span', 'siteBtn ' + sv.cls);
        sb.append(h('span', 'siteDot'), h('span', 'siteLbl', sv.label));
        sb.title = 'Site status: ' + sv.label;
        col.prepend(sb);
      }
    }
    if (!p.general) {
      const rep = btn('Reports', () => ReportsUI.show(p.name), locked, 'grayBtn', '☰', locked ? busyTip : 'Show this project\'s reports');
      const minor = h('div', 'row minor', rep);
      if (p.lastReport && p.lastReportInfo && p.lastReportInfo.problem) minor.append(btn('Send report', () => sendReport(p.name, p.lastReport), locked, 'grayBtn', '✉', locked ? busyTip : 'Send this failure to Claude to look at'));
      card.append(minor);
    }
    if (!p.general) {
      const url = liveUrls.get(p.name) || p.liveUrl || (p.publish && p.publish.liveUrl);
      const a = h('button', 'liveLink', url ? 'Live: ' + url.replace(/^https?:\/\//, '') : 'Live: no URL found');
      a.disabled = !url; a.title = url ? 'Open the live site in your browser' : 'No live URL has been found';
      if (url) a.addEventListener('click', async (e) => { e.stopPropagation(); const r = await window.api.openLive(url); if (!r.ok) { openConsole(); addLine('Could not open link: ' + r.error, p.name); } });
      card.append(h('div', 'row', a));
    }
    card.append(priorityControl(p));
  }

  function init(c) {
    ctx = c;
    Panels.decorate = decorate;
    if ($('runAll')) $('runAll').addEventListener('click', runAll);
    $('stopAll').addEventListener('click', stopAll);
    $('consoleCopy').addEventListener('click', copyConsole);
    $('consoleClear').addEventListener('click', clearConsole);
    $('consoleFilter').addEventListener('change', (e) => { filter = e.target.value; renderConsole(); });
    window.api.onRunLine(({ line, event, project }) => {
      if (window.LanesUI && LanesUI.handles(project)) { LanesUI.line(project, line); applyEvent(event, project); return; }   // V1.2.54: an assistant lane keeps its own log (Subagents tab)
      addLine(line, project); applyEvent(event, project);
      if (project && window.AutoLook) { // V1.2.15: auto / waiting look while Run until done is active
        const ch = AutoLook.noteLine(project, line) | (event && event.type === 'step' && AutoLook.stepStarted(project));
        if (ch && ctx.autoChanged) ctx.autoChanged();
      }
      if (project && event && event.type === 'step' && event.role) {
        const STEP = { 'pm-plan': 'Plan', builder: 'Build', 'pm-review': 'Review', task: 'Task' };
        const label = STEP[event.step] || 'Step';
        active.set(project, { role: event.role, model: event.model, effort: event.effort, label });
        const ri = runInfo.get(project) || { round: '', models: [], start: Date.now() };
        if (event.step !== 'task' && event.round) ri.round = event.round;
        if (event.model && !ri.models.some((m) => m.label === label && m.model === event.model && m.effort === event.effort)) ri.models.push({ label, model: event.model, effort: event.effort || '' });
        runInfo.set(project, ri);
        ctx.reload(); // re-read the real pending count on each step change
        ctx.refresh();
      }
      const pl = project && /^(Parked|Left): (.+)$/.exec(line); // V1.2.22: parked items and what is left, for the banner
      if (pl) { const ri = runInfo.get(project) || { round: '', models: [], start: Date.now() }; ri[pl[1].toLowerCase()] = pl[2]; runInfo.set(project, ri); }
      if (window.NowUI && NowUI.noteLine) NowUI.noteLine(project, line);
      const lm = project && /^Live: (https:\/\/\S+)$/.exec(line);
      if (lm) liveUrls.set(project, lm[1]);
      if (project && window.Nothing && Nothing.isNothingToDo(line)) nothingRuns.add(project);
    });
    setTimeout(() => { try { window.api.runReattach(); } catch {} }, 800); // pick up runs that kept going while the dashboard was closed
    window.api.onRunExit((r) => {
      if (window.LanesUI && LanesUI.handles(r.project)) { const t = LanesUI.exit(r); if (window.AgentsUI) AgentsUI.laneEnded(t); if (ctx.runEnded) ctx.runEnded(r.project); ctx.reload(); return; }
      const nothing = nothingRuns.delete(r.project) && !r.error && r.code === 0 && !r.stopped;
      if (nothing) addLine('○ Oops, nothing to do: no round pending and no pending changes.', r.project, 'console-nothing');
      else addLine(r.error ? `Failed to run: ${r.error}` : ExitWord.exitLine(r.code), r.project);
      // V1.2.36: exit 4 = stopped by you at a safe point (not a failure); stopped = forced stop.
      const byYou = !r.error && r.code === 4;
      endStopping(r.project);
      if (byYou || r.stopped) stoppedAt.set(r.project, true);
      if (r.stopped) addLine('Stopped by you (forced). Click Resume to continue from where it stopped.', r.project);
      else if (byYou) addLine('Click Resume to continue from where it stopped.', r.project);
      const ri = runInfo.get(r.project); runInfo.delete(r.project);
      if (!r.install && !r.publish && !r.deploy && !r.dryRun && !r.stopped && window.api.usageEstRun) window.api.usageEstRun(r.project).catch(() => {}); // V1.0.31: est. log entry
      if (!r.install && !r.publish && !r.deploy && !r.dryRun && !r.stopped && !byYou && !nothing && window.Banner) {
        const okRun = !r.error && r.code === 0;
        const show = (summary) => {
          const kind = okRun ? 'ok' : !r.error && r.code === 3 ? 'parked' : 'failed'; // V1.2.22: exit 3 = parked / not finished
          const parts = Banner.buildBannerLines(kind, ri && ri.round, ri && ri.models, summary, { parked: ri && ri.parked, left: ri && ri.left });
          if (parts.length) addLine(parts.map((p) => p.text).join('\n'), r.project, 'console-banner', parts);
        };
        if (window.RunSummary) {
          const end = Date.now();
          window.api.listReports(r.project).then((res) => {
            const rep = res && res.ok && res.reports && res.reports[0];
            show(RunSummary.buildSummary(rep ? rep.text : '', [], ri && ri.start, end, rep ? rep.file : ''));
          }).catch(() => show());
        } else show();
      }
      if (r.install) { ctx.reload(); return; }
      active.delete(r.project);
      if (window.AutoLook) AutoLook.end(r.project);
      const xp = data && data.projects.find((x) => x.name === r.project);
      if (xp && window.PendFx) PendFx.clearProcessed(xp.id);
      exitOk.set(r.project, !r.error && r.code === 0);
      setBusy(r.project, false);
      if (ctx.runEnded) ctx.runEnded(r.project);
      ctx.reload();
      const w = waiters.get(r.project);
      if (w) { waiters.delete(r.project); w(r); }
    });
  }
  const setData = (d) => { data = d; fillFilter(); if (window.AutoAllUI) AutoAllUI.paint(); };
  // V1.2.14: used by the Run until done icon in ghrow.js (same rules as the old card button).
  const untilInfo = (p) => {
    if (running.has(p.name) || p.running) return { disabled: true, tip: 'A run is in progress' };
    if (p.paused) return { disabled: true, tip: 'Paused: use Resume first' };
    if (window.NoWork.nothingToRun(p)) return { disabled: true, tip: window.NoWork.TIP };
    if (!gateOpen()) return { disabled: true, tip: gateLine() };
    return { disabled: false, tip: 'Run until done in Claude Code' };
  };
  // V1.2.35: used by the top-bar Auto run (autoallui.js).
  const auto = { runOne, optsFor, levelOf, levelInfo, data: () => data, reload: () => (ctx ? ctx.reload() : null), refresh: () => ctx && ctx.refresh(), gateOpen, gateLine, busy: () => running.size > 0 || !!(data && data.projects.some((p) => p.running)) };
  return { deployRole, auto, stop, untilInfo, startUntilDone, runNightly, runHandoff, canRunHandoff, init, setData, sendReport, fixWithDebugger, canPub, publishLive, chipsFor, confirmModal, addLine, openConsole, isRunning: (n) => running.has(n), isStopping: (n) => stopping.has(n), activeFor: (n) => active.get(n) || null };
})();
window.RunUI = RunUI;   // V1.2.14: ghrow.js reads window.RunUI (a top-level const is not a window property)
