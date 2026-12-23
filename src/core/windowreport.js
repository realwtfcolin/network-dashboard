'use strict';
// V1.5.115: one usage report per finished 5-hour window (pure; no file access, no model call, so it costs no tokens).
// The caller keeps `state` and calls step() with what the dashboard already has; usage-live.json only holds the current
// window, so the state remembers each window and its readings until the reset has passed.
const A = require('./usageattrib');
const RunLog = require('./runlog');

const FIVE_MS = 5 * 3600e3;
const SAME = 30 * 60e3;   // two reset times this close are the same window (they jitter between readings)
const NA = 'Not assigned';
const round1 = (n) => Math.round(n * 10) / 10;
const same = (a, b) => Math.abs(a - b) < SAME;

/** Runs of one `Run Log.md` with their time span, project and outcome. `project` '' = the vault's task log. */
function runsIn(text, project) {
  return String(text || '').split(/\r?\n/).flatMap((line) => {
    const e = RunLog.parseLine(line), r = A.runsFrom(line, project)[0];
    return e && r ? [{ from: r.from, to: r.to, project: r.project, version: e.version, role: e.role, outcome: e.result, summary: e.summary, minutes: Number(e.minutes) || 0 }] : [];
  });
}

const nameOf = (r) => (/^[VR]\d/.test(r.version) ? `${r.project} ${r.version}` : String(r.summary || r.project).slice(0, 80));

/** The report for the window ending at `reset`, or null when it was not used (no runs, 5-hour reading never above 0). */
function build({ reset, samples = [], points = [], runs = [], roundProject = {} }) {
  const start = reset - FIVE_MS;
  const real = points.filter((p) => !p.est);
  const inside = [...real.filter((p) => p.t > start && p.t <= reset), ...samples].sort((a, b) => a.t - b.t);
  const ran = runs.filter((r) => r.from < reset && r.to > start).sort((a, b) => a.from - b.from).map((r) => ({ ...r, used: 0 }));
  const latestFirst = [...ran].reverse();
  const sums = {};
  let used = 0;
  for (const p of inside) {
    const d = Math.max(0, p.five - used);
    if (!d) continue;
    used += d;
    const run = latestFirst.find((r) => p.t >= r.from && p.t <= r.to);
    if (run) run.used += d;
    const who = p.project || (p.label && roundProject[p.label]) || (run && run.project) || NA;
    sums[who] = (sums[who] || 0) + d;
  }
  if (!ran.length && !(used > 0)) return null;
  const base = real.filter((p) => p.t <= start && p.t > start - FIVE_MS).pop() || inside[0];
  const last = inside[inside.length - 1];
  const weekly = base && last && Number.isFinite(last.weekly) && Number.isFinite(base.weekly) ? round1(Math.max(0, last.weekly - base.weekly)) : 0;
  const shares = Object.entries(sums).map(([project, n]) => ({ project, points: round1(n), pct: Math.round((n / used) * 100) })).sort((a, b) => b.points - a.points);
  const list = ran.map((r) => ({ name: nameOf(r), project: r.project, role: r.role, outcome: r.outcome, minutes: r.minutes, used: round1(r.used) }));
  const biggest = [...list].sort((a, b) => b.used - a.used || b.minutes - a.minutes)[0] || null;
  const count = (o) => list.filter((r) => r.outcome === o).length;
  const lines = [
    `Used ${round1(used)}% of the 5-hour window, adding ${weekly}% to the week.`,
    shares.length ? `Most of it: ${shares[0].project} (${shares[0].pct}% of the usage).` : 'The readings show no usage.',
    list.length ? `${list.length} run${list.length === 1 ? '' : 's'}: ${count('OK')} OK, ${count('WARN')} WARN, ${count('FAILED')} FAILED.` : 'No round or task ran (chat use).',
  ];
  return { id: reset, start, end: reset, used: round1(used), weekly, shares, runs: list, biggest, summary: lines.join('\n') };
}

/** Remember the current window, then report the windows whose reset has passed. Returns { state, changed }. */
function step(state, { live, points, runs, roundProject }, now) {
  const s = { windows: [...((state && state.windows) || [])], done: [...((state && state.done) || [])], reports: [...((state && state.reports) || [])] };
  let changed = false;
  const reset = live && live.fiveResets;
  if (reset && Number.isFinite(reset) && !s.done.some((d) => same(d, reset))) {
    let i = s.windows.findIndex((w) => same(w.reset, reset));
    if (i < 0) { i = s.windows.push({ reset, samples: [] }) - 1; changed = true; }
    const w = s.windows[i], prev = w.samples[w.samples.length - 1];
    if (Number.isFinite(live.five) && live.at > reset - FIVE_MS && live.at <= reset && (!prev || (live.at > prev.t && (live.five !== prev.five || live.weekly !== prev.weekly)))) {
      s.windows[i] = { reset: w.reset, samples: [...w.samples, { t: live.at, five: live.five, weekly: live.weekly }].slice(-200) };
      changed = true;
    }
  }
  const due = s.windows.filter((w) => w.reset <= now).sort((a, b) => b.reset - a.reset);
  if (due.length) {
    changed = true;
    for (const w of due) {   // only the newest missed window that had usage gets a report
      const r = build({ reset: w.reset, samples: w.samples, points, runs, roundProject });
      if (r) { s.reports = [r, ...s.reports].slice(0, 20); break; }
    }
    s.done = [...s.done, ...due.map((w) => w.reset)].slice(-50);
    s.windows = s.windows.filter((w) => w.reset > now);
  }
  return { state: s, changed };
}

function selfTest() {
  const f = [];
  const at = (h, m = 0) => new Date(2026, 11, 20, h, m).getTime();
  const runs = runsIn('- 2026-12-20 10:00 | V1.0.0 | OK | Builder | sonnet | medium | 10 | $1.00 | 2 | done', 'App');
  const reset = at(14);
  const points = [{ t: at(10, 5), five: 12, weekly: 3, label: '', project: '' }, { t: at(12), five: 20, weekly: 4, label: '', project: '' }];
  const live = { five: 20, weekly: 4, fiveResets: reset, at: at(12) };
  const input = { live, points, runs, roundProject: {} };
  let a = step({}, input, at(13));
  if (a.state.reports.length) f.push('no report before the reset');
  a = step(a.state, input, at(15));
  const r = a.state.reports[0];
  if (!r || r.used !== 20 || r.weekly !== 1 || r.shares.map((x) => `${x.project}:${x.points}`).join() !== 'App:12,Not assigned:8') f.push('used window: ' + JSON.stringify(r));
  else if (!r.biggest || r.biggest.name !== 'App V1.0.0' || r.runs[0].outcome !== 'OK') f.push('runs and biggest');
  const again = step(a.state, input, at(16));
  if (again.changed || again.state.reports.length !== 1) f.push('a second call for the same window must add nothing');
  const empty = step({}, { live: { five: 0, weekly: 4, fiveResets: reset, at: at(12) }, points: [], runs: [], roundProject: {} }, at(15));
  if (empty.state.reports.length || !empty.state.done.length) f.push('an empty window makes no report');
  return f;
}

module.exports = { build, step, runsIn, selfTest };
