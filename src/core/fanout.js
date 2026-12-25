'use strict';
// V1.3.9-1: the safe splitter for parallel workers (Fan Out). Plain Node, no files, no network: it only decides.
// plan(input) returns { ok: true, plan } or { ok: false, reasons: [plain words] }. Nothing here loosens a safeguard:
// every refusal below is checked, and the usage stop (UsageLimit.MAX_FIVE) is checked on top of the fan-out gate.
const UL = require('./usagelimit');
const M = require('./usagemodel');

const FANOUT_MAX_FIVE = 60;        // do not split when the 5-hour window is already above this percent
const FANOUT_MAX_WEEK = 90;        // ... or the weekly window is above this percent
const READING_MAX_AGE_MS = 2 * 3600e3;   // the usage reading must be newer than 2 hours
const MIN_WORKERS = 3, MAX_WORKERS = 3;
const WORKER_MODEL = 'sonnet', WORKER_EFFORT = 'low';
const WORKER_BUDGET_USD = 1, MERGE_BUDGET_USD = 2, WORKER_MINUTES = 15, MERGE_MINUTES = 20;

const norm = (p) => String(p || '').trim().replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const slug = (s) => clean(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'task';

// The file a worker writes is always its own temp note, so two workers can never share one.
const workerFile = (task, n) => `notes/fan-out-${slug(task)}-${n}.md`;

// input: { task, pieces: [{ name, question, reads: [file], writes: file, readHeavy: bool, role? }], workers?, mergeRole?,
//          usage: { five, weekly, at(ms) } | null, now?, paused?, locked?, model? (usagemodel scaled model) }
function plan(input) {
  const x = input || {};
  const pieces = Array.isArray(x.pieces) ? x.pieces : [];
  const now = Number.isFinite(Number(x.now)) ? Number(x.now) : Date.now();
  const why = [];
  const most = Number(x.maxWorkers) > 0 ? Math.min(6, Math.floor(Number(x.maxWorkers))) : MAX_WORKERS;   // V1.6.12: the agent count
  const asked = x.workers == null ? pieces.length : Number(x.workers);

  if (!clean(x.task)) why.push('There is no task to split.');
  if (pieces.length < MIN_WORKERS) why.push(`Splitting needs at least ${MIN_WORKERS} separate pieces; this task has ${pieces.length}.`);
  if (!Number.isFinite(asked) || asked > most || pieces.length > most) why.push(`At most ${most} workers can run at once (${Number.isFinite(asked) ? Math.max(asked, pieces.length) : '?'} were asked for).`);

  // Files: no two pieces may write the same file, and no piece may read a file another writes (or its own).
  const writes = pieces.map((p) => norm(p && p.writes));
  pieces.forEach((p, i) => {
    const nm = clean(p && p.name) || `piece ${i + 1}`;
    if (!writes[i]) why.push(`${nm} does not name the one file it writes.`);
    if (!p || p.readHeavy !== true) why.push(`${nm} is not read-heavy work, so it cannot be split off.`);
    if (p && /builder/i.test(String(p.role || ''))) why.push(`${nm} names the Builder role; only read-heavy roles can be split off.`);
    if (!clean(p && p.question)) why.push(`${nm} has no single question to answer.`);
    const rd = ((p && p.reads) || []).map(norm);
    if (writes[i] && rd.includes(writes[i])) why.push(`${nm} reads and writes the same file.`);
    for (let j = 0; j < pieces.length; j++) {
      if (j === i || !writes[j]) continue;
      if (writes[i] && writes[i] === writes[j] && j > i) why.push(`${nm} and ${clean(pieces[j] && pieces[j].name) || `piece ${j + 1}`} write the same file (${writes[i]}).`);
      if (rd.includes(writes[j])) why.push(`${nm} reads a file that ${clean(pieces[j] && pieces[j].name) || `piece ${j + 1}`} writes (${writes[j]}).`);
    }
  });

  // Gate: pause, lock, a fresh reading, and the fan-out limits.
  if (x.paused) why.push('A pause is on for this work; resume it first.');
  if (x.locked) why.push('Another run is in progress (lock file); wait for it to finish.');
  const u = x.usage;
  const at = u && Number(u.at) > 0 ? (Number(u.at) < 1e12 ? Number(u.at) * 1000 : Number(u.at)) : NaN;
  const five = u ? Number(u.five) : NaN, week = u ? Number(u.weekly) : NaN;
  if (!u || !Number.isFinite(at) || !(Number.isFinite(five) || Number.isFinite(week))) why.push('There is no recent usage reading; log one first.');
  else if (now - at > READING_MAX_AGE_MS) why.push('The usage reading is more than 2 hours old; log a fresh one first.');
  else {
    if (Number.isFinite(five) && five > FANOUT_MAX_FIVE) why.push(`The 5-hour window is at ${Math.round(five)}%, above the ${FANOUT_MAX_FIVE}% limit for splitting.`);
    if (Number.isFinite(week) && week > FANOUT_MAX_WEEK) why.push(`The weekly window is at ${Math.round(week)}%, above the ${FANOUT_MAX_WEEK}% limit for splitting.`);
  }

  // Estimated usage from the app's own model (null when it has no model yet; the gate above still applies).
  const n = pieces.length;
  const maxCost = n * WORKER_BUDGET_USD + MERGE_BUDGET_USD;
  const est = M.estimate(x.model, maxCost);
  if (est && Number.isFinite(five) && five + est.five >= UsageLimitFive()) why.push(`It could push the 5-hour window to the ${UsageLimitFive()}% stop (now ${Math.round(five)}%, about +${est.five}%).`);

  if (why.length) return { ok: false, reasons: why };
  const mergeRole = clean(x.mergeRole) || 'Project Manager';
  const workers = pieces.map((p, i) => ({
    n: i + 1,
    name: clean(p.name) || `Piece ${i + 1}`,
    brief: [`Question: ${clean(p.question)}`, `May read only: ${(p.reads || []).map(clean).filter(Boolean).join(', ') || 'nothing else'}`, `Writes only: ${workerFile(x.task, i + 1)}`],
    reads: (p.reads || []).map(clean).filter(Boolean),
    writes: workerFile(x.task, i + 1),
    role: clean(p.role) || 'Researcher',
    model: WORKER_MODEL, effort: WORKER_EFFORT, budgetUsd: WORKER_BUDGET_USD, minutes: WORKER_MINUTES,
  }));
  return { ok: true, plan: { task: clean(x.task), count: n, workers, mergeRole, merge: { budgetUsd: MERGE_BUDGET_USD, minutes: MERGE_MINUTES }, estFivePct: est ? est.five : null, estWeekPct: est ? est.week : null, maxCostUsd: maxCost, gate: { five: Number.isFinite(five) ? Math.round(five) : null, weekly: Number.isFinite(week) ? Math.round(week) : null, maxFive: FANOUT_MAX_FIVE, maxWeek: FANOUT_MAX_WEEK } } };
}
function UsageLimitFive() { return UL.MAX_FIVE; }

function selfTest() {
  const f = [];
  const now = 1e12 + 5e9, fresh = { five: 20, weekly: 30, at: now - 600e3 };
  const mk = (i, over) => Object.assign({ name: 'P' + i, question: 'What is in area ' + i + '?', reads: ['a' + i + '.md'], writes: 'notes/fan-out-t-' + i + '.md', readHeavy: true, role: 'Researcher' }, over || {});
  const base = () => ({ task: 'Survey', pieces: [mk(1), mk(2), mk(3)], usage: fresh, now, model: { kFive: 2, kWeek: 0.5, errFive: 1, errWeek: 1, n: 5 } });
  const t = (name, input, okWant, re) => {
    const r = plan(input);
    if (r.ok !== okWant) { f.push(`${name}: expected ok=${okWant}, got ${JSON.stringify(r)}`); return; }
    if (!okWant && re && !r.reasons.some((s) => re.test(s))) f.push(`${name}: no reason matched ${re}: ${r.reasons.join(' / ')}`);
  };
  t('accepts a good plan', base(), true);
  const good = plan(base());
  if (good.ok && (good.plan.count !== 3 || good.plan.workers[0].model !== 'sonnet' || good.plan.workers[0].brief.length !== 3 || good.plan.estFivePct == null)) f.push('plan shape is wrong: ' + JSON.stringify(good.plan));
  t('fewer than 3 pieces', Object.assign(base(), { pieces: [mk(1), mk(2)] }), false, /at least 3/);
  t('more than 3 pieces', Object.assign(base(), { pieces: [mk(1), mk(2), mk(3), mk(4)] }), false, /At most 3/);
  t('more than 3 workers asked', Object.assign(base(), { workers: 4 }), false, /At most 3/);
  t('same write file', Object.assign(base(), { pieces: [mk(1), mk(2, { writes: 'notes/fan-out-t-1.md' }), mk(3)] }), false, /same file/);
  t('read-write between pieces', Object.assign(base(), { pieces: [mk(1), mk(2, { reads: ['notes/fan-out-t-1.md'] }), mk(3)] }), false, /reads a file/);
  t('not read-heavy', Object.assign(base(), { pieces: [mk(1), mk(2, { readHeavy: false }), mk(3)] }), false, /not read-heavy/);
  t('names the Builder', Object.assign(base(), { pieces: [mk(1), mk(2, { role: 'Builder' }), mk(3)] }), false, /Builder/);
  t('five-hour gate', Object.assign(base(), { usage: { five: 61, weekly: 10, at: now - 1000 } }), false, /5-hour window is at 61%/);
  t('weekly gate', Object.assign(base(), { usage: { five: 10, weekly: 91, at: now - 1000 } }), false, /weekly window is at 91%/);
  t('stale reading', Object.assign(base(), { usage: { five: 10, weekly: 10, at: now - 3 * 3600e3 } }), false, /2 hours old/);
  t('no reading', Object.assign(base(), { usage: null }), false, /no recent usage reading/);
  t('pause', Object.assign(base(), { paused: true }), false, /pause/);
  t('lock', Object.assign(base(), { locked: true }), false, /lock/);
  t('would reach the usage stop', Object.assign(base(), { usage: { five: 59, weekly: 10, at: now - 1000 }, model: { kFive: 20, kWeek: 1, errFive: 1, errWeek: 1, n: 5 } }), false, /stop/);
  if (FANOUT_MAX_FIVE >= UL.MAX_FIVE) f.push('the fan-out limit must stay below the usage stop');
  return f;
}

const T = { plan, workerFile, selfTest, FANOUT_MAX_FIVE, FANOUT_MAX_WEEK, READING_MAX_AGE_MS, MAX_WORKERS, MIN_WORKERS, WORKER_MODEL, WORKER_EFFORT };
module.exports = T;
