'use strict';
// V1.5.70: the run meter's maths (pure, no DOM). Three rules that were wrong before:
//  1. "Usual" length = a robust average of recent REAL runs of the same kind (not skipped "nothing to build" runs, not failed ones, not
//     outliers); with fewer than MIN_RUNS of them there is no estimate at all (the meter says so instead of guessing 12 minutes).
//  2. Progress comes from the stages that are finished (Plan, Build, Check, UI build, Review, delegated tasks), not from elapsed time
//     alone; running past the usual length never pushes the bar toward 100% ("taking longer than usual" instead).
//  3. The label is the OPEN stage (so "Delegated to <role>" is named while it runs, never "Review" after Review is done), and a run
//     with no new output for a long time says so.
const MIN_RUNS = 3, KEEP = 8, STUCK_MS = 20 * 60000;
const SHARE = { plan: 0.1, build: 0.55, check: 0.1, ui: 0.1, review: 0.15, task: 0.1 };   // each stage's share of the bar
const CAP_RUNNING = 0.95;   // a run that is still going never shows more than this
const ROUND_PART = 0.85, DELEG_SLICE = 0.05;   // the round's own stages fill up to 85%; each delegated task adds up to 5% above that

const num = (s) => { const x = parseFloat(String(s == null ? '' : s).replace(/[^0-9.]/g, '')); return Number.isFinite(x) ? x : NaN; };

/** Minutes a typical run of this kind takes, or null when there are not enough real runs.
 *  entries: runlog rows (newest first) with version, result, minutes, cost. kind: 'round' (default) or 'task'. */
function usualMin(entries, kind, role) {
  const want = kind === 'task' ? 'task' : 'round';
  // V1.5.79: history of the SAME run type only: a Vault check is timed against past Vault Librarian runs, Debugging tasks against Debugger runs, other tasks against the other roles' task runs
  const sameType = (e) => { if (kind !== 'task' || role === undefined) return true; const t = (r) => (r === 'Vault Librarian' ? 'vault' : r === 'Debugger' ? 'debug' : 'task'); return t(String(e.role || '').trim()) === t(String(role || '').trim()); };
  const v = (entries || []).filter((e) => {
    const isTask = /^task$/i.test(String(e.version || '').trim());
    if ((want === 'task') !== isTask || !sameType(e)) return false;
    if (/^FAIL/i.test(String(e.result || ''))) return false;       // failed runs end early and say nothing about a normal run
    if (!(num(e.cost) > 0)) return false;                           // "nothing to build" and skipped runs cost $0.00
    const m = num(e.minutes);
    return Number.isFinite(m) && m >= 1 && m < 240;
  }).map((e) => num(e.minutes)).slice(0, KEEP);
  if (v.length < MIN_RUNS) return null;
  const s = [...v].sort((a, b) => a - b), mid = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  const kept = v.filter((x) => x >= mid * 0.4 && x <= mid * 2.5);   // drop outliers around the median
  if (kept.length < MIN_RUNS) return null;
  return kept.reduce((a, b) => a + b, 0) / kept.length;
}

const shareOf = (s) => SHARE[s.id && s.id.startsWith('task:') ? 'task' : s.id] || 0.1;

/** { frac 0..0.95, where, longer, known, elapsedMs, usualMs|null }. stages: [{ id, label, startedAt, endedAt?, status }]. */
function progress(stages, startedAt, usualMin0, now) {
  const list = stages || [];
  const open = [...list].reverse().find((s) => s.status === 'running');
  const known = !!(usualMin0 && usualMin0 > 0);
  const usualMs = known ? usualMin0 * 60000 : null;
  const elapsedMs = Math.max(0, now - startedAt);
  // The round's own stages fill 0..ROUND_PART of the bar; delegated tasks (after the round) add a little above that, never to the cap.
  const own = list.filter((s) => !s.id.startsWith('task:') || s.id === 'build'), deleg = list.filter((s) => s.id.startsWith('task:') && s.id !== 'build');
  const regTotal = ['plan', 'build', 'check', 'review'].reduce((a, k) => a + SHARE[k], 0) + (list.some((s) => s.id === 'ui') ? SHARE.ui : 0);
  const part = (s, mul) => {
    if (s.status === 'done' || s.status === 'skipped') return 1;
    if (s.status !== 'running') return 0;
    return known ? Math.min(0.9, Math.max(0.05, (now - s.startedAt) / Math.max(1, usualMs * shareOf(s) * mul))) : 0.5;   // an open stage never counts as finished
  };
  // V1.5.79: a task run (General tasks, Vault check, Debugging tasks) is ONE step: its whole bar is that step (up to the running cap), never a slice of a round
  if (list.length && list.every((s) => s.id === 'task')) {
    const s = list[0], done = s.status === 'done';
    const only = done ? 1 : s.status === 'running' ? (known ? Math.min(0.9, Math.max(0.05, (now - s.startedAt) / Math.max(1, usualMs))) : 0.5) : 0;
    return { frac: done ? CAP_RUNNING : Math.min(CAP_RUNNING, Math.max(0.02, only)), where: open ? open.label : '', longer: known && elapsedMs > usualMs * 1.05, known, elapsedMs, usualMs };
  }
  let frac = ROUND_PART * Math.min(1, own.reduce((a, s) => a + shareOf(s) * part(s, 1), 0) / regTotal);
  frac += Math.min(CAP_RUNNING - ROUND_PART, deleg.reduce((a, s) => a + DELEG_SLICE * part(s, 1), 0));
  frac = Math.min(CAP_RUNNING, Math.max(list.length ? 0.02 : 0, frac));
  return { frac, where: open ? open.label : '', longer: known && elapsedMs > usualMs * 1.05, known, elapsedMs, usualMs };
}

/** Quiet time: { quiet: bool, ms } from the time of the last output line of the run. */
function quiet(lastAt, now, limitMs) {
  const ms = lastAt ? Math.max(0, now - lastAt) : 0;
  return { quiet: ms >= (limitMs || STUCK_MS), ms };
}

function selfTest() {
  const f = [], row = (minutes, cost, o) => ({ version: 'V1.5.1', result: 'WARN', minutes: String(minutes), cost: cost, ...(o || {}) });
  // the real log behind Colin's screenshot: two $0.00 "nothing to build" runs among the last eight
  const real = [row(1, '$0.00', { version: 'n/a' }), row(1, '$0.00', { version: 'n/a' }), row(5, '$2.41'), row(5, '$1.92'), row(2, '$0.83'), row(4, '$1.11'), row(5, '$1.37'), row(3, '$0.87')];
  const u = usualMin(real);
  if (u === null || Math.abs(u - 4) > 0.01) f.push('skipped $0.00 runs must not count: usual of 5,5,2,4,5,3 should be 4, got ' + u);
  if (usualMin([row(5, '$1.00'), row(4, '$1.00')]) !== null) f.push('fewer than 3 real runs: no estimate');
  if (usualMin([row(3, '$1.00', { result: 'FAILED' }), row(3, '$1.00', { result: 'FAILED' }), row(3, '$1.00', { result: 'FAILED' })]) !== null) f.push('failed runs must not count');
  const wild = usualMin([row(4, '$1'), row(5, '$1'), row(4, '$1'), row(5, '$1'), row(200, '$9'), row(1, '$1')]);
  if (wild === null || wild > 6 || wild < 3.5) f.push('outliers (200 min, 1 min) must be dropped, got ' + wild);
  if (usualMin([row(5, '$1', { version: 'Task' }), row(5, '$1', { version: 'Task' }), row(5, '$1', { version: 'Task' })]) !== null) f.push('task runs must not count for a round');
  if (usualMin([row(2, '$1', { version: 'Task' }), row(3, '$1', { version: 'Task' }), row(4, '$1', { version: 'Task' })], 'task') !== 3) f.push('task kind uses task rows');

  const T0 = 1000000, min = (m) => T0 + m * 60000;
  const st = (id, label, a, b, status) => ({ id, label, startedAt: min(a), endedAt: b == null ? undefined : min(b), status });
  // normal: Plan, Build done, Check running
  let p = progress([st('plan', 'Plan', 0, 1, 'done'), st('build', 'Build', 1, 5, 'done'), st('check', 'Check', 5, null, 'running')], T0, 6, min(6));
  if (p.where !== 'Check' || p.frac < 0.64 || p.frac > 0.95 || p.longer) f.push('normal run: ' + JSON.stringify(p));
  // very long: way over the usual: the bar stays under the cap and says "longer"
  p = progress([st('plan', 'Plan', 0, 1, 'done'), st('build', 'Build', 1, null, 'running')], T0, 3, min(90));
  if (!p.longer || p.frac >= 0.95 || p.where !== 'Build') f.push('very long run must read longer, not 100%: ' + JSON.stringify(p));
  // very short: finished stages count, not the clock
  p = progress([st('plan', 'Plan', 0, 0.1, 'done'), st('build', 'Build', 0.1, 0.3, 'done'), st('check', 'Check', 0.3, 0.4, 'done'), st('review', 'Review', 0.4, null, 'running')], T0, 20, min(0.5));
  if (p.frac < 0.7 || p.longer) f.push('short run with finished stages should be far along: ' + JSON.stringify(p));
  // delegated after Review: the label is the open delegated stage, and 97% is never reached
  p = progress([st('plan', 'Plan', 0, 1, 'done'), st('build', 'Build', 1, 5, 'done'), st('check', 'Check', 5, 5.4, 'done'), st('review', 'Review', 5.4, 5.5, 'done'), st('task:Art Director:0', 'Delegated to Art Director', 5.5, null, 'running')], T0, 3.25, min(9));
  if (p.where !== 'Delegated to Art Director' || p.frac >= 0.95 || !p.longer) f.push('delegated stage must be named, bar below the cap: ' + JSON.stringify(p));
  // V1.5.79: a task run is ONE step; history of the same run type only
  const T0b = 1000000, one = (status, a, b) => [{ id: 'task', label: 'Vault check', startedAt: T0b + a * 60000, endedAt: b == null ? undefined : T0b + b * 60000, status }];
  p = progress(one('running', 0), T0b, 4, T0b + 2 * 60000);
  if (p.where !== 'Vault check' || p.frac < 0.4 || p.frac > 0.6 || p.longer) f.push('a lone task step fills the whole bar by its own time: ' + JSON.stringify(p));
  p = progress(one('running', 0), T0b, 2, T0b + 60 * 60000);
  if (!p.longer || p.frac >= 0.95) f.push('a task run far over its usual reads longer, not 100%: ' + JSON.stringify(p));
  p = progress(one('running', 0), T0b, null, T0b + 5 * 60000);
  if (p.known || p.frac !== 0.5) f.push('a task run with no history sits at half, no guess: ' + JSON.stringify(p));
  const trow = (role, minutes) => ({ version: 'Task', result: 'OK', role, minutes: String(minutes), cost: '$0.20' });
  const hist = [trow('Vault Librarian', 6), trow('Debugger', 1), trow('Vault Librarian', 5), trow('Debugger', 2), trow('Vault Librarian', 7), trow('Project Manager', 3), trow('Debugger', 1), trow('Project Manager', 4), trow('Project Manager', 3)];
  if (usualMin(hist, 'task', 'Vault Librarian') !== 6 || usualMin(hist, 'task', 'Project Manager') !== 3.3333333333333335) f.push('usual length must use the same run type only: ' + usualMin(hist, 'task', 'Vault Librarian') + ' / ' + usualMin(hist, 'task', 'Project Manager'));
  if (usualMin(hist, 'task', 'Art Director') !== usualMin(hist, 'task', 'Project Manager')) f.push('any other role is the plain task type');
  // no history: no time-based guess
  p = progress([st('plan', 'Plan', 0, null, 'running')], T0, null, min(30));
  if (p.known || p.longer || p.usualMs !== null || p.frac > 0.1) f.push('unknown usual must not guess: ' + JSON.stringify(p));
  // stuck
  if (quiet(min(0), min(25)).quiet !== true || quiet(min(0), min(5)).quiet !== false || quiet(null, min(99)).quiet) f.push('stuck detection');
  return f;
}

module.exports = { usualMin, progress, quiet, selfTest, MIN_RUNS, STUCK_MS, SHARE };
