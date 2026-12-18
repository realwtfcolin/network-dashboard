'use strict';
// "Right now" panel: STATUS NOW (this moment) and HISTORY (what already happened), built in the main process (src/core/now.js).
// Text via textContent only. Running lines show the real step, an elapsed timer and an activity line (Activity, src/core/activity.js).
const NowUI = (() => {
  const box = () => document.getElementById('now');
  const HISTORY_MAX = 5;
  let seq = 0, histPop = null, ticker = null;
  const lastLine = new Map(); // project -> { text, at } newest real console line
  let liveEls = []; // [{ step, since, sub, act }] for the 1 s timer

  // Called by the console code for every run line.
  function noteLine(project, line) {
    const t = String(line || '').trim();
    if (project && t) lastLine.set(project, { text: t, at: Date.now() });
  }

  function lineEl(l, onPick, extra) {
    const el = document.createElement('div');
    el.className = 'nowline ' + l.kind + (extra ? ' ' + extra : '');
    if (l.full) el.title = l.full;
    if (l.when) { const w = document.createElement('span'); w.className = 'nowwhen'; w.textContent = l.when + ' '; el.append(w); }
    el.append(...(window.Money ? Money.nodes(l.brief || l.text, document) : [document.createTextNode(l.brief || l.text)]));
    if (l.kind === 'wait' && /your OK/.test(l.text)) el.addEventListener('click', () => FixUI.open());
    else if (l.nodes && l.nodes.length) el.addEventListener('click', () => onPick(l.nodes[0], l.nodes[1]));
    return el;
  }

  // A running line: main sentence, elapsed time, activity text (real log line, or a muted italic rotating phrase).
  function runEl(l, onPick) {
    const el = lineEl({ ...l, brief: l.main || l.text }, onPick);
    const sub = document.createElement('div'); sub.className = 'nowsub';
    const act = document.createElement('div'); act.className = 'nowact';
    el.append(sub, act);
    liveEls.push({ project: l.project, step: l.step || '', since: l.since || 0, sub, act });
    return el;
  }

  // R5z13: checklist block for a running project (phases, round items, one small real log line).
  const checkEls = []; // [{ l, box, rowsEl, sub, logEl, sig }]
  const expanded = new Set(); // projects whose finished phases are expanded
  const prevState = new Map(); // row key -> last drawn state (to animate only fresh changes)
  const SVG = 'http://www.w3.org/2000/svg';
  function iconEl(state) {
    const s = document.createElement('span'); s.className = 'ck ' + state;
    if (state === 'done' || state === 'est') {
      const svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('viewBox', '0 0 12 12'); svg.setAttribute('width', '14'); svg.setAttribute('height', '14');
      const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', 'M2.5 6.5 5 9l4.5-5.5'); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.8'); p.setAttribute('stroke-linecap', 'round');
      svg.append(p); s.append(svg);
    }
    return s;
  }
  // R5z15: agent-to-agent messages per running project, from log phase changes and new Handoffs lines (real only).
  const track = new Map(); // project -> { step, report: bool, msgs: [{ key, from, to, tag, text, at, after, plain }] }
  let hPrev = null; // last seen handoff list
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function addMsgs(t, rows) {
    for (const m of rows) {
      if (t.msgs.some((x) => x.key === m.key)) continue;
      t.msgs.push(m);
      if (!reduced() && typeof Graph !== 'undefined' && Graph.pulseEdge) Graph.pulseEdge(m.from, m.to, Checklist.MSG_COLOR[m.tag] || Checklist.MSG_COLOR.other);
    }
  }
  function trackFor(project) {
    let t = track.get(project);
    if (!t) { t = { step: '', report: false, msgs: [] }; track.set(project, t); }
    return t;
  }
  // Called by app.js after every vault load with data.handoffs.
  function setHandoffs(list) {
    const next = Array.isArray(list) ? list : [];
    if (hPrev && track.size) { const rows = Checklist.messageRows(hPrev, next, [], Date.now()); if (rows.length) { for (const t of track.values()) addMsgs(t, rows); refresh(); } }
    hPrev = next;
  }
  function noteStep(project, step, round, lastLine, now) {
    const t = trackFor(project);
    if (t.step !== step) {
      if (t.step) addMsgs(t, Checklist.messageRows([], [], Checklist.phaseEvents(t.step, step, round, lastLine), now));
      t.step = step; t.report = false;
    }
    if (step === 'pm-review' && !t.report && /^Report:/i.test(lastLine || '')) { t.report = true; addMsgs(t, Checklist.messageRows([], [], Checklist.phaseEvents('pm-review', '', round, lastLine), now)); }
  }

  function rowEl(r, prefix, onToggle) {
    const el = document.createElement('div');
    if (r.type === 'msg') {
      el.className = 'ckrow msg ' + r.state;
      el.title = r.from + ' → ' + r.to;
      const ar = document.createElement('span'); ar.className = 'msgarrow'; ar.style.color = r.color; ar.textContent = '➜';
      el.append(r.state === 'done' ? iconEl('done') : ar, document.createTextNode(r.label));
      el.style.setProperty('--msg', r.color);
      return el;
    }
    const fresh = prevState.has(prefix + r.key) && prevState.get(prefix + r.key) !== r.state && (r.state === 'done' || r.state === 'est');
    el.className = `ckrow ${r.type} ${r.state}${fresh ? ' fresh' : ''}`;
    el.title = r.state === 'est' ? 'estimated' : r.state === 'done' ? 'done' : '';
    if (r.type === 'more') { el.classList.add('clickable'); el.tabIndex = 0; el.setAttribute('role', 'button'); el.addEventListener('click', onToggle); el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onToggle(); } }); }
    el.append(r.type === 'more' ? document.createElement('span') : iconEl(r.state), document.createTextNode(r.label));
    prevState.set(prefix + r.key, r.state);
    return el;
  }
  function checkEl(l, color, onPick) {
    const box = document.createElement('div'); box.className = 'nowline run ckbox';
    const head = document.createElement('div'); head.className = 'ckhead';
    const dot = document.createElement('span'); dot.className = 'ckdot'; if (color) dot.style.background = color;
    const name = document.createElement('strong'); name.textContent = l.project;
    const sub = document.createElement('span'); sub.className = 'nowsub nowtimer';
    const modelEl = document.createElement('span'); modelEl.className = 'ckmodel';
    const top = document.createElement('div'); top.className = 'ckname'; top.append(dot, name);
    const meta = document.createElement('div'); meta.className = 'ckmeta';
    head.append(top, meta);
    if (l.version) {
      const vs = document.createElement('span'); vs.className = 'nowsub nowver' + (l.dirty ? ' dirty' : '');
      vs.textContent = l.version + (l.dirty ? ' *' : ''); vs.title = l.dirty ? 'Uncommitted changes since ' + l.version : 'Version from the latest git tag';
      top.append(vs);
    }
    if (l.round) {
      const full = (l.roundNum || 'Round: N/A') + (l.roundTitle ? ': ' + l.roundTitle : '');
      const rt = document.createElement('span'); rt.className = 'nowsub nowround';
      rt.textContent = full; rt.title = full;
      meta.append(rt);
    }
    meta.append(sub);
    head.append(modelEl);
    if (l.nodes && l.nodes.length) { head.style.cursor = 'pointer'; head.addEventListener('click', () => onPick(l.nodes[0], l.nodes[1])); }
    const rowsEl = document.createElement('div'); rowsEl.className = 'ckrows';
    const logEl = document.createElement('div'); logEl.className = 'cklog';
    const autoEl = document.createElement('div');   // V1.2.15: filled only while Run until done is active
    box.append(head, autoEl, rowsEl, logEl);
    const e = { l, box, rowsEl, sub, logEl, modelEl, autoEl, ak: '', sig: '', asig: '' };
    checkEls.push(e);
    return box;
  }
  // V1.2.15: "Running on its own until done" block: progress, stop rules, Stop button (reuses RunUI.stop). Empty for a normal run.
  function paintAuto(e, act) {
    const AL = window.AutoLook, p = e.l.project, look = AL ? AL.look(p) : '';
    const mode = act && act.role ? act.role : '';
    const sig = look + '|' + (look ? AL.progress(p, mode) : '') + (window.RunUI && RunUI.isStopping && RunUI.isStopping(p) ? '|stopping' : '');
    if (sig === e.asig) return;
    e.asig = sig;
    if (!look) { e.autoEl.replaceChildren(); e.autoEl.className = ''; return; }
    e.autoEl.className = 'autoBox' + (look === 'wait' ? ' wait' : '');
    const head = document.createElement('div'); head.className = 'autoHead';
    const icon = document.createElement('span'); icon.className = 'autoIcon'; icon.textContent = '∞'; icon.setAttribute('aria-hidden', 'true');
    head.append(icon, look === 'wait' ? 'Waiting for you · ' + AL.progress(p, mode) : AL.progress(p, mode));
    const prog = document.createElement('div'); prog.textContent = look === 'wait' ? '' : 'Running on its own until...'; prog.hidden = look === 'wait';
    const ul = document.createElement('div'); ul.className = 'autoTree';
    for (const s of AL.STOPS) { const li = document.createElement('div'); li.className = 'autoLeaf'; li.textContent = s; ul.append(li); }
    const stop = document.createElement('button'); stop.className = 'autoStop'; stop.textContent = window.RunUI && RunUI.isStopping && RunUI.isStopping(p) ? 'Stop now' : 'Stop';   // V1.2.36
    stop.addEventListener('click', () => { if (window.RunUI && RunUI.stop) RunUI.stop(p); });
    e.autoEl.replaceChildren(head, prog, ul, stop);
  }
  function paintCheck(e, now) {
    e.sub.textContent = e.l.since ? Activity.elapsed(now - e.l.since) : '';
    e.sub.dataset.lvl = e.l.since ? Activity.timerLevel(now - e.l.since, window.TIMER_LIMITS) : 0;   // V1.2.43
    const ll = lastLine.get(e.l.project);
    e.logEl.textContent = ll ? Activity.shorten(ll.text, 80) : '';
    // R5z18: the real model of the active step (Plan, Build, Review), from the run log.
    const act = window.RunUI && RunUI.activeFor ? RunUI.activeFor(e.l.project) : null;
    const ak = act ? act.label + act.role + act.model + act.effort : '';
    if (ak !== e.ak) {
      e.ak = ak;
      e.modelEl.replaceChildren(...(act && window.Chips ? [Chips.chip(act.label + ': ' + act.role, act.model, act.effort, liveColor(e.l.project), true, true)] : []));
    }
    paintAuto(e, act);
    noteStep(e.l.project, e.l.step || '', liveRound(e.l.project), ll && ll.text, now);
    const list = Checklist.buildChecklist({ step: e.l.step, round: liveRound(e.l.project), since: e.l.since, lastLine: ll && ll.text }, e.l.tweaks, now);
    const rows = Checklist.visibleRows(list, expanded.has(e.l.project), 8, trackFor(e.l.project).msgs, now);
    const sig = rows.map((r) => r.key + r.state + r.label).join('|');
    if (sig === e.sig) return;
    e.sig = sig;
    const toggle = () => { if (expanded.has(e.l.project)) expanded.delete(e.l.project); else expanded.add(e.l.project); e.sig = ''; paintCheck(e, Date.now()); };
    e.rowsEl.replaceChildren(...rows.map((r) => rowEl(r, e.l.project + ':', toggle)));
  }
  const liveRound = (project) => { const a = lastArgs && lastArgs[0]; const x = a && a.find((v) => v.project === project); return x ? x.round : ''; };
  const liveColor = (project) => { const a = lastArgs && lastArgs[0]; const x = a && a.find((v) => v.project === project); return x ? x.color : ''; };

  function tick() {
    const now = Date.now();
    for (const e of checkEls) paintCheck(e, now);
    for (const e of liveEls) {
      e.sub.textContent = e.since ? 'This step: ' + Activity.elapsed(now - e.since) : '';
      const ll = lastLine.get(e.project) || {};
      const a = Activity.activity(e.step, ll.text, ll.at, now);
      e.act.className = 'nowact ' + (a.real ? 'real' : 'sim');
      e.act.textContent = a.text;
      if (!a.real) { const d = document.createElement('span'); d.className = 'dots'; d.textContent = '...'; e.act.append(d); }
    }
  }

  function closeHist() { if (histPop) { histPop.remove(); histPop = null; document.removeEventListener('keydown', onKey, true); document.removeEventListener('mousedown', onDown, true); } }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeHist(); } }
  function onDown(e) { if (histPop && !histPop.contains(e.target)) closeHist(); }
  function openHist(history, onPick) {
    closeHist();
    const pop = document.createElement('div'); pop.className = 'popover histPop';
    const x = document.createElement('button'); x.className = 'popX'; x.textContent = '×'; x.setAttribute('aria-label', 'Close'); x.addEventListener('click', closeHist);
    const h3 = document.createElement('h3'); h3.textContent = 'History';
    pop.append(x, h3);
    if (!history.length) { const e = document.createElement('div'); e.className = 'nowline idle hist'; e.textContent = 'Nothing yet.'; pop.append(e); }
    for (const l of history) pop.append(lineEl(l, (a, b) => { closeHist(); onPick(a, b); }, 'hist'));
    const close = document.createElement('button'); close.className = 'histClose'; close.textContent = 'Close'; close.addEventListener('click', closeHist);
    pop.append(close);
    document.body.append(pop); histPop = pop;
    document.addEventListener('keydown', onKey, true); document.addEventListener('mousedown', onDown, true);
    close.focus();
  }

  // live: { project, step, round, since } or null. onPick(a, b) selects graph nodes.
  let lastArgs = null;
  const refresh = () => { if (lastArgs) render(lastArgs[0], lastArgs[1]); };
  async function render(live, onPick) {
    lastArgs = [live, onPick];
    const my = ++seq;
    let res = { status: [], history: [] };
    try { const r = await window.api.now(live || null); if (r && Array.isArray(r.status)) res = r; } catch {}
    if (my !== seq || !box()) return; // a newer render is on its way
    box().replaceChildren();
    liveEls = [];
    checkEls.length = 0;
    const runningNow = new Set(res.status.filter((l) => l.kind === 'run' && l.project).map((l) => l.project));
    for (const k of Array.from(track.keys())) if (!runningNow.has(k)) track.delete(k); // run ended: its messages go with the checklist
    const b = box();
    // STATUS NOW
    const running = res.status.some((l) => l.kind === 'run');
    const attention = res.status.some((l) => l.kind === 'paused' || l.kind === 'wait');
    const h = document.createElement('h2'); h.className = 'nowhead';
    const dot = document.createElement('span');
    dot.className = 'nowdot ' + (running ? 'on' : attention ? 'warn' : 'idle');
    h.append(dot, document.createTextNode('STATUS NOW'));
    b.append(h);
    for (const l of res.status) b.append(l.kind === 'run' && l.project ? checkEl(l, liveColor(l.project), onPick) : lineEl(l, onPick));
    if (window.NightlyUI) { const nl = document.createElement('div'); nl.className = 'nowline idle'; nl.textContent = NightlyUI.summary(); nl.dataset.nightly = '1'; b.append(nl); } // V1.0.21: last and next nightly pass
    if (window.RecentUI) RecentUI.build(b); // Recent changes under STATUS NOW
    // HISTORY lives under Overview (#histBox, own scroll): newest 5, then More opens the full list in a pop-up.
    const hbox = document.getElementById('histBox') || b;
    if (hbox !== b) hbox.replaceChildren();
    const h3 = document.createElement('h3'); h3.className = 'nowhead hist'; h3.textContent = 'HISTORY'; hbox.append(h3);
    const hist = res.history.slice(0, HISTORY_MAX);
    if (!hist.length) { const e = document.createElement('div'); e.className = 'nowline idle hist'; e.textContent = 'Nothing yet.'; hbox.append(e); }
    for (const l of hist) hbox.append(lineEl(l, onPick, 'hist'));
    if (res.history.length > HISTORY_MAX) {
      const more = document.createElement('button'); more.className = 'nowmore';
      more.textContent = `More (${res.history.length - HISTORY_MAX})`;
      more.addEventListener('click', () => openHist(res.history, onPick));
      hbox.append(more);
    }
    if (window.HistRuns) HistRuns.build(hbox);
    if (window.HistHandoffs) HistHandoffs.build(hbox);   // V1.2.56-3
    const note = document.createElement('div'); note.className = 'nowhint';
    note.textContent = 'The full list of finished runs is in the Reports tab.';
    hbox.append(note);
    tick();
    if (!ticker) ticker = setInterval(tick, 1000);
  }
  return { render, noteLine, refresh, setHandoffs };
})();
