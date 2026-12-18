'use strict';
// Subagents tab: every role note in Claude/Agents, what each one is doing right now, and a Deploy box that puts one
// or more roles onto a task. Deploying reuses the existing machinery: one General task per role (Tasks.md) and the
// General tasks run at the chosen Low / Medium / High level. All vault text goes in via textContent (never innerHTML).
const AgentsUI = (() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, cls, ...kids) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    for (const k of kids) if (k != null) e.append(k);
    return e;
  };
  const LEVELS = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']];
  const POLL_MS = 5000;
  let roster = null, level = 'medium', busy = false, loading = false, built = false, err = '', lastData = null;
  const picked = new Set();
  let els = null;   // persistent parts of the pane (so typing in the task box is never interrupted by a refresh)

  const visible = () => { const p = $('paneAgents'); return !!p && !p.hidden; };
  const clock = (ms) => {
    const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000)), hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return (hh ? hh + ':' + String(mm).padStart(2, '0') : String(mm)) + ':' + String(ss).padStart(2, '0');
  };
  const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
  const setting = (m, e) => `${cap(m) || 'default model'}, ${e || 'default'} effort`;

  function build() {
    if (built) return;
    const pane = $('paneAgents');
    if (!pane) return;
    const refreshBtn = h('button', 'agRefresh', 'Refresh');
    refreshBtn.title = 'Read the roles and running work again';
    refreshBtn.addEventListener('click', () => refresh());
    const prov = h('div', 'agProv muted');
    const task = h('textarea', 'agTask');
    task.rows = 3; task.maxLength = 600; task.placeholder = 'What should they do? One clear task.';
    task.setAttribute('aria-label', 'Task for the picked roles');
    task.addEventListener('input', paintDeploy);
    const sel = h('select', 'agLevel');
    sel.setAttribute('aria-label', 'Level');
    for (const [v, label] of LEVELS) { const o = h('option', null, label); o.value = v; if (v === level) o.selected = true; sel.append(o); }
    sel.addEventListener('change', () => { level = sel.value; paintDeploy(); });
    const who = h('span', 'agWho muted');
    const go = h('button', 'agGo', 'Deploy');
    go.addEventListener('click', deploy);
    const note = h('div', 'agNote muted');
    const msg = h('div', 'agMsg');
    const box = h('div', 'agDeploy', h('h2', null, 'Deploy onto a task'), task, h('div', 'agRow', h('label', 'agLevelLab', 'Level ', sel), who, go), note, msg);
    const runs = h('div', 'agRuns'), list = h('div', 'agList');
    pane.replaceChildren(h('div', 'agHead', h('h2', null, 'Subagents'), refreshBtn), prov, box, h('h2', null, 'Running now'), runs, h('h2', null, 'Roles'), list);
    els = { prov, task, sel, who, go, note, msg, runs, list };
    built = true;
  }

  function paintDeploy() {
    if (!els) return;
    const roles = pickedRoles();
    els.who.textContent = roles.length ? roles.join(', ') : 'Pick one or more roles below';
    const lane = roster && roster.lane;
    els.go.disabled = busy || !roles.length || !els.task.value.trim() || !(lane && lane.exists);
    els.go.textContent = busy ? 'Deploying...' : roles.length > 1 ? `Deploy ${roles.length} roles` : 'Deploy';
    const r0 = roster && roster.roles.find((r) => r.title === roles[0]);
    const lv = r0 && r0.levels && r0.levels[level];
    let note = 'Each picked role starts as its own assistant at the chosen level, and they run at the same time.';
    if (roles.length === 1 && lv) note = `${roles[0]} will run on ${setting(lv.model, lv.effort)}.`;
    if (lane && lane.paused) note = 'The General tasks lane is paused: no assistant starts until you click Resume.';
    else if (lane && lane.busy) note = 'A General task is running now: the next Deploy starts another assistant beside it.';
    els.note.textContent = note;
  }
  const pickedRoles = () => (roster ? roster.roles.filter((r) => picked.has(r.title) && r.deployable).map((r) => r.title) : []);

  function runLine(r, withRole) {
    const bits = [r.stepText + (r.round ? ' ' + r.round : ''), r.project];
    if (withRole && r.role) bits.push(r.role);
    if (r.model || r.effort) bits.push(setting(r.model, r.effort));
    const line = h('div', 'agDoing', h('span', 'agDot'), h('span', 'agDoingText', bits.filter(Boolean).join(' · ')));
    if (r.task) line.title = r.task;
    if (r.started) { const t = h('span', 'agTime'); t.dataset.started = String(r.started); t.textContent = clock(Date.now() - r.started); t.title = 'Since this run started'; line.append(t); }
    return line;
  }

  // V1.2.54: one running assistant lane: its own name, elapsed timer, Stop button and a small log (opens on click).
  const stopping = new Set();
  function laneBlock(r) {
    const name = Lanes.laneName(r.lane);
    const box = h('div', 'agLane');
    const line = runLine({ ...r, project: name }, true);
    const stop = h('button', 'agStop', stopping.has(r.lane) ? 'Stop now' : 'Stop');
    stop.title = stopping.has(r.lane) ? 'End this assistant right away' : 'Stop this assistant after its current task step';
    stop.addEventListener('click', async () => {
      const force = stopping.has(r.lane);
      stopping.add(r.lane);
      const res = await LanesUI.stop(r.lane, force);
      if (els) els.msg.textContent = res && res.ok ? (res.graceful ? `${name} will stop after its current step. Click Stop now to end it right away.` : `${name} stopped.`) : `${name}: could not stop (it may have just finished).`;
      refresh();
    });
    line.append(stop);
    box.append(line);
    const log = LanesUI.logOf(r.lane);
    if (log.length) {
      const d = h('details', 'agLog', h('summary', null, 'Log'), h('pre', null, log.join('\n')));
      if (openLogs.has(r.lane)) d.open = true;
      d.addEventListener('toggle', () => { if (d.open) openLogs.add(r.lane); else openLogs.delete(r.lane); });
      box.append(d);
    }
    return box;
  }
  const openLogs = new Set();

  function render() {
    build();
    if (!els) return;
    if (!roster) { els.list.replaceChildren(h('div', 'muted', err || 'Loading...')); els.runs.replaceChildren(); paintDeploy(); return; }
    // Providers: one quiet line.
    els.prov.replaceChildren();
    (roster.providers || []).forEach((p, i) => { const s = h('span', 'agProvItem', p.text); if (p.detail) s.title = p.detail; if (i) els.prov.append(' · '); els.prov.append(s); });
    // Running now: every live run, also ones no role note matches (a run that is still starting, or an outside run).
    els.runs.replaceChildren();
    for (const n of Array.from(stopping)) if (!roster.runs.some((x) => x.lane === n)) stopping.delete(n);
    if (!roster.runs.length) els.runs.append(h('div', 'muted', 'Nothing is running.'));
    for (const r of roster.runs) {
      if (r.lane) { els.runs.append(laneBlock(r)); continue; }
      const l = runLine(r, true); l.title = (r.task ? r.task + '\n' : '') + (r.source === 'dashboard' ? 'Started from this dashboard' : 'Started outside this window (or before it opened)'); els.runs.append(l);
    }
    // Roles.
    els.list.replaceChildren();
    for (const name of Array.from(picked)) if (!roster.roles.some((r) => r.title === name && r.deployable)) picked.delete(name);
    if (!roster.roles.length) els.list.append(h('div', 'muted', 'No role notes found in Claude/Agents.'));
    for (const r of roster.roles) {
      const on = picked.has(r.title);
      const state = h('span', 'chip agState ' + r.state, r.state === 'running' ? 'Running' : r.state === 'queued' ? `${r.waiting} waiting` : 'Idle');
      const row1 = h('div', 'cardRow1');
      if (window.Avatars) { try { const a = Avatars.get(r.title, 22, r.state === 'running' ? { running: true } : null); a.classList.add('agAvatar'); row1.append(a); } catch { /* no avatar: name only */ } }
      row1.append(h('span', 'name', r.title), state);
      const row2 = h('div', 'cardRow2');
      if (window.Chips) row2.append(Chips.chip(r.title, r.model, r.effort, null, false, r.state === 'running'));
      row2.append(h('span', 'chip', r.kind === 'mode' ? 'Mode' : 'Specialist'));
      const pv = (roster.providers || []).find((p) => p.id === r.provider);
      row2.append(h('span', 'chip', pv ? pv.label : 'Claude Code'));
      if (r.state === 'running' && r.waiting) row2.append(h('span', 'chip', `${r.waiting} waiting`));
      const card = h('div', 'card agCard' + (on ? ' sel' : '') + (r.state === 'running' ? ' agRunning' : '') + (r.deployable ? '' : ' agOff'), row1, row2);
      for (const run of r.running) card.append(runLine(run, false));
      if (r.purpose) card.append(h('div', 'agPurpose muted', r.purpose));
      const cb = h('input'); cb.type = 'checkbox'; cb.checked = on; cb.disabled = !r.deployable || busy;
      const lab = h('label', 'agPick', cb, r.deployable ? ' Deploy this role' : ' Not deployed from here');
      if (!r.deployable) lab.title = r.whyNot;
      const toggle = () => { if (!r.deployable || busy) return; if (picked.has(r.title)) picked.delete(r.title); else picked.add(r.title); render(); };
      cb.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
      lab.addEventListener('click', (e) => e.stopPropagation());
      card.addEventListener('click', toggle);
      card.title = r.deployable ? `Low: ${setting(r.levels.low.model, r.levels.low.effort)}\nMedium: ${setting(r.levels.medium.model, r.levels.medium.effort)}\nHigh: ${setting(r.levels.high.model, r.levels.high.effort)}` : r.whyNot;
      card.append(lab);
      els.list.append(card);
    }
    paintDeploy();
  }

  async function refresh() {
    if (loading) return;
    loading = true;
    try {
      const r = await window.api.agentsList();
      if (r && r.ok) { roster = r; err = ''; } else err = (r && r.error) || 'Could not read the roles.';
    } catch (e) { err = 'Could not read the roles.'; }
    loading = false;
    if (visible()) render();
  }

  async function deploy() {
    const roles = pickedRoles(), text = els.task.value.trim();
    if (busy || !roles.length || !text || !window.RunUI || !RunUI.deployRole) return;
    const lvLabel = (LEVELS.find((l) => l[0] === level) || LEVELS[1])[1];
    const ok = await RunUI.confirmModal(roles.length > 1 ? `Deploy ${roles.length} roles?` : `Deploy ${roles[0]}?`, [
      h('div', null, 'Task: ' + (text.length > 200 ? text.slice(0, 199) + '…' : text)),
      h('div', null, `Roles: ${roles.join(', ')}. Level: ${lvLabel}.`),
      h('div', 'muted', 'Each role starts as its own assistant (Assistant 1, 2, 3, ...) and they run at the same time. You can press Deploy again while they work, up to the limit of assistants at once. Each one has its own Stop button.'),
      level === 'high' ? h('div', 'warnText', 'High uses the stronger model and more of your usage.') : null], 'Deploy');
    if (!ok) return;
    busy = true; els.msg.textContent = ''; render();
    const out = [];
    const gt = roster && roster.lane;
    const blocked = gt && gt.paused ? 'The General tasks lane is paused: click Resume on its card first.' : window.GtAutoUI && GtAutoUI.active() ? 'Auto run is working through the General tasks queue: wait for it, or stop it first.' : '';
    for (const role of roles) {
      let r;
      try { r = await LanesUI.start({ text, role, level, data: lastData, rosterRuns: roster ? roster.runs : [], blocked }); }
      catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
      if (r.ok) out.push(Lanes.startedLine(r.lane, role, r.running, r.capValue));
      else { out.push(`${role}: not started (${r.error})`); if (r.full || blocked) break; }
    }
    busy = false;
    els.msg.textContent = out.join(' · ');
    if (out.length && out.every((x) => !/not started/.test(x))) { els.task.value = ''; picked.clear(); }
    refresh(); render();
  }
  // A lane ended (called from runui.js): say so under the Deploy box and re-read the running list.
  function laneEnded(text) { if (els) els.msg.textContent = text; refresh(); }

  // Called by HandoffsUI.showTab.
  function shown(on) { if (on) { render(); refresh(); } }
  // New vault data arrived (app.js load): the roster may have changed.
  function setData(d) { if (d) lastData = d; if (visible()) refresh(); }

  setInterval(() => { if (visible() && !document.hidden) refresh(); }, POLL_MS);
  setInterval(() => {
    if (!visible() || !els) return;
    const now = Date.now();
    for (const t of $('paneAgents').querySelectorAll('.agTime')) t.textContent = clock(now - Number(t.dataset.started));
  }, 1000);

  // Settings dialog: one quiet line with the provider status (no switches until a second provider can really run).
  async function paintSettings() {
    const el = $('settingsProviders');
    if (!el || !window.api.providersStatus) return;
    try {
      const r = await window.api.providersStatus(true);
      el.replaceChildren();
      if (r && r.ok) r.providers.forEach((p, i) => { const s = h('span', null, p.text); if (p.detail) s.title = p.detail; if (i) el.append(' · '); el.append(s); });
    } catch { /* the line stays empty */ }
  }
  const sb = $('settingsBtn');
  if (sb) sb.addEventListener('click', paintSettings);

  let laneTimer = null;   // log lines arrive often: repaint at most twice a second
  if (window.LanesUI) LanesUI.onChange(() => { if (laneTimer) return; laneTimer = setTimeout(() => { laneTimer = null; if (visible()) render(); }, 500); });
  return { shown, setData, refresh, render, laneEnded };
})();
window.AgentsUI = AgentsUI;
