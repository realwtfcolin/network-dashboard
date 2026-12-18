'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  let data = null;

  const refreshPanels = () => {
    const sel = Graph.selected();
    Panels.renderLeft(data, sel, (id) => Graph.select(id));
    Panels.renderRight(data, sel, (a, b) => Graph.select(a, b));
    NowUI.render(liveArr(), (a, b) => Graph.select(a, b));
    HandoffsUI.render(data, (a, b) => Graph.select(a, b));
  };
  // One entry per running project: { project, step, round, since, from, to, color }.
  const liveBy = new Map();
  const liveArr = () => (liveBy.size ? Array.from(liveBy.values()) : null);
  // R5z35: effort level of the step really running (chosen priority, or the step's own level under Auto).
  const lvlOf = (l) => {
    const p = data && data.projects.find((x) => x.name === l.project);
    return window.Density.stepLevel((data && data.priorities && data.priorities[l.project]) || 'auto', l.step, p && p.auto);
  };
  const pushSteps = () => {
    const arr = Array.from(liveBy.values());
    const q = window.RoleQueue.queueForRole(arr.map((l) => ({ project: l.project, role: l.to, since: Number(l.since) || 0 })));
    Graph.setSteps(arr.map((l) => ({ from: l.from, to: l.to, live: true, color: l.color, level: lvlOf(l), project: l.project, auto: window.AutoLook ? AutoLook.look(l.project) : '', prog: window.AutoLook && AutoLook.active(l.project) ? AutoLook.progress(l.project) : '', autoNode: (data && (data.projects.find((x) => x.name === l.project) || {}).id) || '', queued: window.RoleQueue.isQueued(q, l.to, l.project) })));
    if (data) NowUI.render(liveArr(), (a, b) => Graph.select(a, b));
  };
  setInterval(() => { if (data && (live || liveBy.size)) NowUI.render(liveArr(), (a, b) => Graph.select(a, b)); }, 10000);
  HandoffsUI.initSettings(() => data && data.vaultPath, async () => {
    const r = await window.api.chooseVault();
    if (r && r.ok) { await load(); return true; }
    return false;
  });
  let live = false;

  // Live mode: highlight the real current step of a running round.
  window.api.onLive(({ events, locks }) => {
    if (!data) return;
    const was = live;
    live = locks.length > 0;
    // The log tail cannot tell projects apart: use it only for one run started outside the dashboard.
    const proj = locks.length === 1 ? data.projects.find((p) => locks.includes(p.slug)) : null;
    if (proj && !RunUI.isRunning(proj.name)) for (const ev of events) applyEvent(ev, proj);
    if (was && !live) { liveBy.clear(); pushSteps(); load(); }
    else if (data) NowUI.render(liveArr(), (a, b) => Graph.select(a, b));
  });

  // key: V1.2.54 an assistant lane ("General tasks lane2") shows on the graph as its own step beside the other lanes.
  function applyEvent(ev, proj, key) {
    if (!proj) return;
    const k = key || proj.name;
    if (ev.type === 'step' && ev.edge) {
      const r = (n) => (n === '{project}' ? proj.id : n), old = liveBy.get(k);
      liveBy.set(k, { project: k, step: ev.step, round: ev.round || (old && old.round) || proj.currentRound || '', since: Date.now(), from: r(ev.edge.from), to: r(ev.edge.to), color: ev.step === 'deploy' ? '#FF9800' : proj.color });
    } else if (ev.type === 'round' && liveBy.has(k)) liveBy.get(k).round = ev.round;
    else if (ev.type === 'end') liveBy.delete(k);
    else return;
    pushSteps();
  }
  RunUI.init({
    refresh: () => data && refreshPanels(),
    reload: () => load(),
    applyEvent: (ev, name) => { if (!data) return; const lane = window.Lanes && Lanes.isLaneKey(name); applyEvent(ev, data.projects.find((p) => p.name === (lane ? 'General tasks' : name)), lane ? name : undefined); },
    autoChanged: () => pushSteps(),
    runEnded: (name) => { if (liveBy.delete(name)) pushSteps(); },
  });

  async function load() {
    const d = await window.api.loadVault();
    if (!d || d.error) { $('updated').textContent = (d && d.error) || 'Load failed.'; return; }
    const first = !data;
    data = d;
    if (first) { Resize.init(d.layout); $('layoutReset').addEventListener('click', () => Resize.reset()); }
    if (first && d.panels && d.panels.consoleCollapsed === false) $('console').classList.remove('collapsed');
    RunUI.setData(d);
    if (window.NightlyUI) NightlyUI.setData(d);
    if (window.SlotsUI) SlotsUI.setData(d);
    NowUI.setHandoffs(d.handoffs);
    FixUI.setData(d, () => load());
    ReportsUI.setData(d);
    RecentUI.setData(d);
    if (window.HistRuns) HistRuns.setData(d);
    if (window.HistHandoffs) HistHandoffs.setData(d);
    if (window.AgentsUI) AgentsUI.setData(d);
    Popover.setData(d, (a, b) => Graph.select(a, b));
    $('vaultPath').textContent = d.vaultPath;
    $('updated').textContent = 'updated ' + new Date().toLocaleTimeString('en-GB');
    RunAlert.update(d);
    const ld = Load.loadLevel(d.projects.filter((p) => p.running).length);
    $('loadFill').style.width = (ld.fill * 100) + '%';
    $('loadFill').dataset.level = ld.level;
    $('loadLabel').textContent = ld.label;
    $('loadCount').hidden = ld.count < 1;
    $('loadCount').textContent = ld.count + ' running';
    if (window.UsageChart) window.UsageChart.setPoints(d.usagePoints);
    const uv = Usage.usageView(d.usage, Date.now());
    const um = $('usageMeter');
    um.title = uv.tooltip;
    um.classList.toggle('old', !!d.usage && uv.old);
    $('usageNone').hidden = !!d.usage;
    um.querySelectorAll('.um').forEach((e) => { e.hidden = !d.usage; });
    const plan = String(uv.planLabel || '').toLowerCase();
    $('usagePlan').textContent = uv.planLabel;
    $('usagePlan').className = 'umPlan' + (/^(free|pro|max)$/.test(plan) ? ' plan-' + plan : '');
    $('usagePlan').hidden = !(d.usage && uv.planLabel);
    $('usage5').style.width = uv.five + '%'; $('usage5').style.background = uv.color5;
    $('usageW').style.width = uv.week + '%'; $('usageW').style.background = uv.colorWeek;
    if (window.UsageChart && window.UsageChart.decorate) window.UsageChart.decorate(d.usagePoints);
    window.GIT_LIMITS = d.config.GIT_LIMITS;
    window.TIMER_LIMITS = d.config.TIMER_LIMITS;
    window.STOP_WAIT_MS = d.config.STOP_WAIT_MS;
    Graph.render(d, d.config);
    refreshPanels();
    FixUI.autoOpen();
    // The "Vault Librarian filed a lesson" line lasts 10 s: redraw Right now once it should be gone.
    if (d.lessonFiledAt && Date.now() - d.lessonFiledAt < 10000) setTimeout(() => data && NowUI.render(liveArr(), (a, b) => Graph.select(a, b)), 10500 - (Date.now() - d.lessonFiledAt));
  }

  Graph.init($('graph'), $('tip'), { onSelect: () => data && refreshPanels(), onNodeClick: (id, rect) => (id ? Popover.show(id, rect) : Popover.close()),onPositions: (p) => window.api.savePositions(p) });
  $('fit').addEventListener('click', () => Graph.fit());
  $('reorg').addEventListener('click', () => Graph.reorganize());
  $('jump').addEventListener('click', () => Graph.jumpToCurrent());
  $('motion').addEventListener('click', () => Graph.toggleMode());
  $('follow').addEventListener('click', () => Graph.setFollow(!Graph.isFollow()));
  $('consoleToggle').addEventListener('click', () => {
    $('console').classList.toggle('collapsed');
    window.api.savePanels({ consoleCollapsed: $('console').classList.contains('collapsed') });
  });
  window.api.onVaultChanged(load);
  ObsUI.init();
  load();
})();
