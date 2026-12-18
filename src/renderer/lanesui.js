'use strict';
// V1.2.54: assistant lanes for the Subagents tab (logic in src/core/lanes.js). Each Deploy starts its own lane:
// one General task for the role, then run-task.mjs with --role and --lane N (own lock, Stop file and live log).
// This module keeps what the dashboard knows about the lanes it started (role, task, log lines) and handles their run
// lines and exit; the live list of running lanes comes from the roster (lock files), so lanes also show after a restart.
const LanesUI = (() => {
  const lanes = new Map();   // n -> { n, role, text, level, log[], started }
  const MAXLOG = 300;
  const subs = [];
  const changed = () => subs.forEach((f) => { try { f(); } catch { /* a listener must never break a run */ } });

  const handles = (project) => !!(window.Lanes && Lanes.isLaneKey(project));
  function line(project, text) {
    const l = lanes.get(Lanes.laneNum(project));
    if (!l) return;
    l.log.push(String(text));
    if (l.log.length > MAXLOG) l.log.shift();
    changed();
  }
  // Called by runui.js on a lane's exit. Returns the plain result line shown under the Deploy box.
  function exit(r) {
    const n = Lanes.laneNum(r.project), l = lanes.get(n);
    lanes.delete(n);
    const who = `${Lanes.laneName(n)}${l ? ' (' + l.role + ')' : ''}`;
    const text = r.error ? `${who}: could not run (${r.error})` : r.stopped ? `${who}: stopped by you` : r.code === 0 ? `${who}: finished OK` : r.code === 4 ? `${who}: stopped by you` : `${who}: did not finish (see its log)`;
    changed();
    return text;
  }
  const gate = () => { try { const g = typeof SetupUI === 'undefined' ? null : SetupUI.gate(); return g && !g.unlocked ? g.line || 'The startup check has not passed.' : ''; } catch { return ''; } };
  const latestPoint = (d) => { const pts = (d && d.usagePoints) || []; return pts[pts.length - 1] || null; };

  // The lanes in use right now: the ones this window started plus the ones the roster sees (lock files).
  function inUse(rosterRuns) {
    const m = new Map();
    for (const r of rosterRuns || []) if (r.lane) m.set(r.lane, { n: r.lane, role: r.role || '' });
    for (const l of lanes.values()) m.set(l.n, { n: l.n, role: l.role });
    return Array.from(m.values());
  }
  // One Deploy of one role. o: { text, role, level, data, rosterRuns, blocked }. Every check can refuse with a plain reason.
  async function start(o) {
    const used = inUse(o.rosterRuns), capValue = o.data && o.data.config && o.data.config.AGENT_LANES_MAX;
    const g = gate();
    if (g) return { ok: false, error: g };
    if (o.blocked) return { ok: false, error: o.blocked };
    const dup = Lanes.conflict(used, o.role);
    if (dup) return { ok: false, error: dup };
    const n = Lanes.nextFree(used, capValue);
    if (!n) return { ok: false, full: true, error: `${Lanes.cap(capValue)} assistants are already running (the most at once). The next Deploy works once one has finished.` };
    const why = Lanes.usageGate(latestPoint(o.data), Date.now());   // the usage rule, before every lane
    if (why) return { ok: false, error: why };
    const lane = { n, role: o.role, text: o.text, level: o.level, log: [], started: Date.now() };
    lanes.set(n, lane);   // claim the number before any await, so a quick second click gets the next one
    try {
      if (!o.existing) {   // V1.2.60: a Subagent slot runs a task that is already waiting, so nothing is added
        const a = await window.api.taskAdd(o.text, o.role);
        if (!a || !a.ok) throw new Error((a && a.error) || 'Could not add the task.');
      }
      const r = await window.api.runStart({ project: 'General tasks', dryRun: false, level: ['low', 'medium', 'high'].includes(o.level) ? o.level : 'medium', kinds: [], role: o.role, lane: n });
      if (!r || !r.ok) throw new Error(((r && r.error) || 'Could not start.') + ' The task stays in the queue.');
    } catch (e) { lanes.delete(n); return { ok: false, error: String((e && e.message) || e) }; }
    changed();
    return { ok: true, lane: n, running: used.length + 1, capValue };
  }
  // Graceful Stop first (the lane ends after its current step); a second click ends it right away.
  async function stop(n, force) { try { return await window.api.runStop(Lanes.laneKey(n), !!force); } catch { return { ok: false }; } }
  const logOf = (n) => (lanes.get(n) ? lanes.get(n).log.slice(-40) : []);
  const taskOf = (n) => (lanes.get(n) ? lanes.get(n).text : '');
  return { handles, line, exit, start, stop, logOf, taskOf, onChange: (f) => subs.push(f) };
})();
window.LanesUI = LanesUI;
