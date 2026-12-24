'use strict';
// Subagents roster (main process, plain Node, no Electron): every role note in Claude/Agents plus what each role is
// doing right now. "Doing" comes from the same facts the rest of the dashboard trusts: a live lock file
// (.lock-<slug>, pid alive) and the step lines of that run's live log (live-<slug>.log), so runs started outside the
// dashboard show up too. Read-only: this module never writes, never starts or stops a process.
const fs = require('fs');
const path = require('path');
const { parseLine } = require('../core/logparse');
const priority = require('../core/priority');
const { readLock } = require('../core/reattach');

const TAIL_BYTES = 64 * 1024;
const STEP_TEXT = { 'pm-plan': 'Planning', builder: 'Building', 'build-check': 'Build check', 'pm-review': 'Reviewing', task: 'Working on a task', deploy: 'Deploying' };
const STEP_ROLE = { 'pm-plan': 'Project Manager', 'pm-review': 'Project Manager', builder: 'Builder', 'build-check': 'Builder', deploy: 'Production Director' };
// Roles the tab will not deploy onto a General task, and why (same safeguards as Automation/delegate.mjs).
const NOT_DEPLOYABLE = { 'production director': 'Deploys go through the Deploy button, which always asks you first.', 'spec writer': 'Merged into the Project Manager.' };

// Last `max` bytes of a file as text ('' when missing). Never reads a whole large log.
function tailText(file, max = TAIL_BYTES) {
  let fd = null;
  try {
    const size = fs.statSync(file).size;
    if (!size) return '';
    const len = Math.min(size, max), buf = Buffer.alloc(len);
    fd = fs.openSync(file, 'r');
    fs.readSync(fd, buf, 0, len, size - len);
    const t = buf.toString('utf8');
    return size > len ? t.slice(t.indexOf('\n') + 1) : t;   // drop the first, possibly cut, line
  } catch { return ''; } finally { if (fd != null) { try { fs.closeSync(fd); } catch {} } }
}

// Pure: the newest step of a run from its log text -> { step, role, model, effort, round, task, ended }.
function lastActivity(logText) {
  const out = { step: '', role: '', model: '', effort: '', round: '', task: '', ended: false };
  for (const raw of String(logText || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const gt = line.match(/^=== General task: (.+?) ===$/);
    if (gt) { out.task = gt[1].replace(/^\[lane \w+\]\s*/, ''); continue; }
    const e = parseLine(line);
    if (!e) continue;
    if (e.type === 'round') out.round = e.round;
    else if (e.type === 'step') {
      out.step = e.step; out.ended = false;
      out.role = e.role || (e.step === 'task' ? e.round : STEP_ROLE[e.step]) || '';
      out.model = e.model || ''; out.effort = e.effort || '';
      if (e.step !== 'task' && e.round) out.round = e.round;
    } else if (e.type === 'end') out.ended = true;
  }
  return out;
}

// Pure: build the roster from already-loaded facts.
//   data: loadVault() result. runs: [{ project, slug, kind: 'run'|'deploy', pid, started(ms|null), source, activity }].
//   providers: registry.statusAll() result.
//   tasks: every waiting General task [{ text, role }] (the vault data only carries the first 20).
function buildRoster(data, runs, providers, now = Date.now(), tasks = null) {
  const agents = (data && data.agents) || [], table = (data && data.priorityTable) || {};
  const general = ((data && data.projects) || []).find((p) => p.general) || null;
  const waiting = new Map();
  for (const t of tasks || (general && general.tasks) || []) waiting.set(t.role, (waiting.get(t.role) || 0) + 1);
  const liveRuns = (runs || []).map((r) => {
    const a = r.activity || {};
    return { lane: r.lane || 0, project: r.project, kind: r.kind, pid: r.pid || null, source: r.source || 'external', started: r.started || null, elapsedMs: r.started ? Math.max(0, now - r.started) : null,
      step: a.step || '', stepText: a.ended ? 'Finishing' : STEP_TEXT[a.step] || 'Starting', role: a.ended ? '' : a.role || '', model: a.model || '', effort: a.effort || '', round: a.round || '', task: a.task || '' };
  });
  const MODES = ['Project Manager', 'Builder', 'Vault Librarian'];
  const roles = agents.map((a) => {
    const mine = liveRuns.filter((r) => r.role && r.role.toLowerCase() === a.title.toLowerCase());
    const levels = {};
    for (const lv of ['low', 'medium', 'high']) levels[lv] = priority.effective(lv, table, a);
    const no = NOT_DEPLOYABLE[a.title.toLowerCase()] || '';
    return { title: a.title, purpose: a.purpose || '', skills: a.skills || '', kind: MODES.includes(a.title) ? 'mode' : 'specialist',
      model: String(a.model || '').toLowerCase(), effort: String(a.effort || '').toLowerCase(), levels,
      provider: 'claude',   // every role runs on Claude Code today; a role note may name another provider in a later phase
      state: mine.length ? 'running' : (waiting.get(a.title) || 0) > 0 ? 'queued' : 'idle',
      running: mine, waiting: waiting.get(a.title) || 0, deployable: !no, whyNot: no };
  });
  return { ok: true, at: now, roles, runs: liveRuns, providers: providers || [],
    lane: { exists: !!general, busy: !!(general && general.running), paused: !!(general && general.paused), waiting: general ? general.allWaiting ?? general.waiting ?? 0 : 0 } };
}

// Reads the lock and live log of every running project (and deploy) and returns the runs list for buildRoster.
// Every waiting General task (not only the first 20 the vault data carries), or null when Tasks.md cannot be read.
function waitingTasks(data) {
  try { return require('../core/tasks').parseTasks(fs.readFileSync(path.join(data.brain, 'notes', 'Tasks.md'), 'utf8').replace(/\r\n/g, '\n')); } catch { return null; }
}

function collectRuns(data, ownPids = new Set()) {
  const A = data && data.automation, runs = [];
  if (!A) return runs;
  for (const p of data.projects || []) {
    for (const deploy of [false, true]) {
      if (deploy ? !p.deploying : !p.running) continue;
      const base = `${p.slug}${deploy ? '-deploy' : ''}`;
      let lock = null;
      try { lock = readLock(fs.readFileSync(path.join(A, `.lock-${base}`), 'utf8')); } catch { /* lock went away */ }
      const activity = lastActivity(tailText(path.join(A, `live-${base}.log`)));
      if (deploy && !activity.step) { activity.step = 'deploy'; activity.role = 'Production Director'; }
      runs.push({ project: p.name, slug: p.slug, kind: deploy ? 'deploy' : 'run', pid: lock ? lock.pid : null, started: lock && lock.started ? lock.started.getTime() : null, source: lock && ownPids.has(lock.pid) ? 'dashboard' : 'external', activity });
    }
  }
  // V1.5.136-1: the debug and vault queue slots.
  for (const p of (data.projects || []).filter((x) => x.general)) for (const q of ['debug', 'vault']) {
    if (!p.slots?.[q]) continue;
    const slug = `General_tasks_${q}`;
    let lock = null;
    try { lock = readLock(fs.readFileSync(path.join(A, `.lock-${slug}`), 'utf8')); } catch { continue; }
    runs.push({ project: p.name, slug, kind: 'run', pid: lock ? lock.pid : null, started: lock && lock.started ? lock.started.getTime() : null, source: lock && ownPids.has(lock.pid) ? 'dashboard' : 'external', activity: lastActivity(tailText(path.join(A, `live-${slug}.log`))) });
  }
  // V1.2.54: assistant lanes (Subagents tab Deploy): one lock and live log per lane, so every lane shows up here.
  try {
    for (const f of fs.readdirSync(A)) {
      const m = /^\.lock-General_tasks_lane([1-9])$/.exec(f);
      if (!m) continue;
      const n = Number(m[1]);
      let lock = null;
      try { lock = readLock(fs.readFileSync(path.join(A, f), 'utf8')); } catch { continue; }
      runs.push({ project: 'General tasks', slug: `General_tasks_lane${n}`, kind: 'run', lane: n, pid: lock ? lock.pid : null, started: lock && lock.started ? lock.started.getTime() : null, source: lock && ownPids.has(lock.pid) ? 'dashboard' : 'external', activity: lastActivity(tailText(path.join(A, `live-General_tasks_lane${n}.log`))) });
    }
  } catch { /* no Automation folder */ }
  return runs.sort((a, b) => (a.lane || 0) - (b.lane || 0));
}

function selfTest() {
  const f = [];
  const log = ['=== Round V1.2.51 ===', '> Project Manager: plan from pending changes (opus, low) ...', 'noise', '> Builder: round V1.2.51 (sonnet, medium) ...'].join('\r\n');
  let a = lastActivity(log);
  if (a.step !== 'builder' || a.role !== 'Builder' || a.model !== 'sonnet' || a.effort !== 'medium' || a.round !== 'V1.2.51' || a.ended) f.push('builder step ' + JSON.stringify(a));
  a = lastActivity(log + '\nOK: Finished 1 round(s). CURRENT ROUND is now: none.');
  if (!a.ended) f.push('end line not seen');
  a = lastActivity('=== General task: Tidy the notes ===\n> Task for Vault Librarian: Tidy the notes (sonnet, low) ...');
  if (a.step !== 'task' || a.role !== 'Vault Librarian' || a.task !== 'Tidy the notes' || a.round) f.push('task step ' + JSON.stringify(a));
  if (lastActivity('').step || lastActivity(null).role) f.push('empty log');
  const data = { agents: [{ title: 'Builder', model: 'Sonnet', effort: 'medium', purpose: 'Builds.' }, { title: 'Vault Librarian', model: 'sonnet', effort: 'low' }, { title: 'Production Director', model: 'sonnet', effort: 'low' }],
    priorityTable: { Builder: { high: { model: 'opus', effort: 'medium' } } },
    projects: [{ general: true, name: 'General tasks', running: false, paused: false, waiting: 2, tasks: [{ text: 'x', role: 'Vault Librarian' }, { text: 'y', role: 'Vault Librarian' }] }] };
  const now = 1000000;
  const r = buildRoster(data, [{ project: 'Network Dashboard', kind: 'run', pid: 7, started: now - 60000, source: 'dashboard', activity: lastActivity(log) }], [{ id: 'claude' }], now);
  const by = (t) => r.roles.find((x) => x.title === t);
  if (r.roles.length !== 3) f.push('role count');
  if (by('Builder').state !== 'running' || by('Builder').running[0].elapsedMs !== 60000 || by('Builder').running[0].stepText !== 'Building') f.push('running role');
  if (by('Vault Librarian').state !== 'queued' || by('Vault Librarian').waiting !== 2) f.push('queued role');
  if (by('Builder').levels.high.model !== 'opus' || by('Builder').levels.medium.model !== 'sonnet' || by('Builder').kind !== 'mode') f.push('levels / kind');
  if (by('Production Director').deployable || !by('Production Director').whyNot || !by('Builder').deployable) f.push('deployable flags');
  if (!r.lane.exists || r.lane.busy || r.lane.waiting !== 2 || r.runs.length !== 1) f.push('lane / runs');
  const fin = buildRoster(data, [{ project: 'P', kind: 'run', activity: { ...lastActivity(log), ended: true } }], [], now);
  if (fin.roles.some((x) => x.state === 'running') || fin.runs[0].stepText !== 'Finishing') f.push('finished run still shown on a role');
  if (buildRoster(null, null, null, now).roles.length !== 0) f.push('empty data');
  if (buildRoster(data, [], [], now, [{ text: 'z', role: 'Builder' }]).roles.find((x) => x.title === 'Builder').waiting !== 1) f.push('full task list not used');
  try {
    const os = require('os'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-roster-'));
    const file = path.join(dir, 'live.log');
    fs.writeFileSync(file, 'x'.repeat(300) + '\nlast line\n');
    if (tailText(file, 50) !== 'last line\n') f.push('tail must drop the cut first line: ' + JSON.stringify(tailText(file, 50)));
    if (tailText(path.join(dir, 'nope')) !== '') f.push('missing log');
    fs.writeFileSync(path.join(dir, '.lock-P'), `${process.pid} 2026-12-18T10:00:00.000Z`);
    fs.writeFileSync(path.join(dir, 'live-P.log'), log + '\n');
    const runs = collectRuns({ automation: dir, projects: [{ name: 'P', slug: 'P', running: true }, { name: 'Q', slug: 'Q', running: false }] }, new Set([process.pid]));
    if (runs.length !== 1 || runs[0].pid !== process.pid || runs[0].source !== 'dashboard' || runs[0].activity.role !== 'Builder' || !runs[0].started) f.push('collectRuns ' + JSON.stringify(runs));
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) { f.push('roster file test threw ' + e.message); }
  return f;
}

module.exports = { buildRoster, collectRuns, waitingTasks, lastActivity, tailText, STEP_TEXT, selfTest };
