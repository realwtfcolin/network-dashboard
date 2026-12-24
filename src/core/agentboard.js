'use strict';
// V1.6.0-1: the Agents board. Pure (no file access, main process and tests only): turns the facts the dashboard already has
// (live runs from services/roster.js, the queued rounds and tasks, parked marks, hand-off envelopes) into four columns of cards.
// V1.6.2-2: In queue (not started yet), Running, Review, Failed. Asks for Colin stay in the Inbox.
const PARKED = /\*\*needs Colin \(parked(?: \d{4}-\d{2}-\d{2})?\):\*\*/i;   // same mark as Claude/Automation/parking.mjs
const DONE = /\b(?:Done|Removed) (?:\([A-Za-z ]+\s+\d{4}-\d{2}-\d{2}|\d{4}-\d{2}-\d{2} \([A-Za-z ]+\))/;   // parking.mjs DONE_LINE
const GT = 'General tasks';
const STEP_TEXT = { 'pm-plan': 'Planning', builder: 'Building', 'build-check': 'Build check', 'pm-review': 'Reviewing', task: 'Working on a task', deploy: 'Deploying' };
const clip = (s, n) => { const t = String(s || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** The open parked items of one TWEAKS.md: [{ id, role, text, why }]. Items under "## Done" or marked done are not open. */
function parkedItems(tweaks) {
  const open = String(tweaks || '').replace(/\r\n/g, '\n').split(/^## Done\b/m)[0];
  const out = [];
  for (const line of open.split('\n')) {
    const m = /^- \*\*(V\d+\.\d+\.\d+-\d+)\*\*(?:\s*\(role:\s*([^)]+)\))?\.?\s*(.*)$/.exec(line);
    if (!m || !PARKED.test(line) || DONE.test(line)) continue;
    const [text, why = ''] = m[3].split(PARKED);
    out.push({ id: m[1], role: (m[2] || 'Builder').trim(), text: text.trim(), why: why.trim() });
  }
  return out;
}

/** One stop key per run, the same keys run:stop accepts. */
function stopKey(r) {
  if (r.lane) return require('./lanes').laneKey(r.lane);
  if (r.slug === 'General_tasks_debug') return `${GT} debug`;
  if (r.slug === 'General_tasks_vault') return `${GT} vault`;
  return r.project;
}

/** The task envelopes in the mailbox files [{ name, text }]; an unreadable or unrelated file is skipped. */
function readEnvelopes(files) {
  const out = [];
  for (const f of files || []) {
    try {
      const e = JSON.parse(f.text);
      if (e && e.v === 1 && e.id && e.to && e.to.role) out.push(e);
    } catch { /* unreadable: skipped */ }
  }
  return out;
}

/**
 * runs: roster.collectRuns() items (live), plus parked ones as { project, parked: { id, role, text, why } }.
 * queued: not started yet, in queue order: { project, id, role, title, text, round, current }. envelopes: readEnvelopes().
 * Returns { queued, running, review, failed }.
 */
function board({ runs = [], queued = [], envelopes = [], now = Date.now() } = {}) {
  const out = { at: now, queued: [], running: [], review: [], failed: [] };
  const seen = new Set();
  const add = (col, card) => { if (!seen.has(card.key)) { seen.add(card.key); out[col].push(card); } };
  const card = (c) => ({ key: '', role: '', model: '', project: '', step: '', startedAt: null, fromRole: '', waiting: false, detail: {}, ...c });
  for (const r of runs) {
    if (r.parked) {
      const p = r.parked;
      add('failed', card({ key: `failed:${r.project}:${p.id || p.text}`, role: p.role || '', project: r.project, step: clip(p.why || `${p.id || 'Task'} is parked`, 140),
        detail: { job: clip(`${p.id ? `${p.id}: ` : ''}${p.text || ''}`, 2000), log: r.log || [], chain: [], stop: null } }));
      continue;
    }
    const a = r.activity || {};
    if (a.ended) continue;   // finished: a successful run leaves the board
    const key = stopKey(r), review = r.kind === 'run' && r.project !== GT && a.step === 'pm-review';
    add(review ? 'review' : 'running', card({ key: `run:${key}:${r.kind}`, role: a.role || '', model: a.model || '', project: r.project,
      step: `${STEP_TEXT[a.step] || 'Starting'}${a.round ? ` ${a.round}` : ''}`, startedAt: r.started || null,
      detail: { job: clip(a.task || r.title || a.round || '', 2000), log: r.log || [], chain: [], stop: r.kind === 'run' ? { project: key } : null } }));
  }
  // A queue entry a live run is already on (its round, the project's current round, or the same task text) is not queued.
  const live = runs.filter((r) => !r.parked && r.kind !== 'deploy' && !(r.activity || {}).ended);
  const jobs = new Set(out.running.map((c) => c.detail.job));
  for (const q of queued) {
    if (q.round ? live.some((r) => r.project === q.project && (q.current || (r.activity || {}).round === q.id)) : jobs.has(clip(q.text, 2000))) continue;
    add('queued', card({ key: `q:${q.project}:${q.id}`, role: q.role || '', project: q.project, step: clip(q.round ? `${q.id}: ${q.title || ''}` : q.title || q.text, 140),
      detail: { job: clip(q.text || q.title || q.id, 2000), log: [], chain: [], stop: null } }));
  }
  const answered = new Set(envelopes.filter((e) => e.kind === 'result' && e.replyTo).map((e) => e.replyTo));
  for (const e of envelopes) {
    if (e.kind !== 'task' || answered.has(e.id)) continue;
    const from = (e.from && e.from.role) || '', project = (e.context && e.context.project) || '';
    // A Delegate pass the round is running itself is that round's card, not a second one.
    const own = e.inline && e.running && out.running.find((c) => c.project === project && c.role === e.to.role);
    if (own) { own.fromRole = from; own.detail.chain = [from, e.to.role]; continue; }
    const live = e.live;   // main-agents: the hand-off's own process is alive
    add(live || (e.inline && e.running) ? 'running' : 'queued', card({ key: `env:${e.id}`, role: e.to.role, project, step: clip(e.subject, 140), fromRole: from, waiting: !live,
      model: (live && live.model) || '', startedAt: (live && live.startedAt) || null,
      detail: { job: String(e.body || e.subject || '').slice(0, 2000), log: (live && live.log) || [], chain: [from, e.to.role].filter(Boolean), stop: live ? { project: `Handoff ${e.id}` } : null } }));
  }
  return out;
}

function selfTest() {
  const f = [];
  const run = (over, activity) => ({ project: 'P', slug: 'P', kind: 'run', started: 5, activity: { step: 'builder', role: 'Builder', model: 'sonnet', round: 'V1.0.0', ended: false, ...activity }, ...over });
  const n = (b) => [b.queued.length, b.running.length, b.review.length, b.failed.length].join();
  let b = board({ runs: [run()] });
  if (n(b) !== '0,1,0,0' ||b.running[0].detail.stop.project !== 'P' || b.running[0].step !== 'Building V1.0.0') f.push('running card ' + n(b));
  if (n(board({ runs: [run({}, { ended: true })] })) !== '0,0,0,0') f.push('a successful run must leave the board');
  const T = '## V1.0.0: x\n- **V1.0.0-1** (role: Builder). Do it. **needs Colin (parked 2026-12-20):** denied\n- **V1.0.0-2** (role: Builder). Open.\n## Done\n- **V0.9.0-1** **needs Colin (parked 2026-12-01):** old\n';
  const pk = parkedItems(T);
  if (pk.length !== 1 || pk[0].why !== 'denied') f.push('parkedItems ' + JSON.stringify(pk));
  if (n(board({ runs: pk.map((p) => ({ project: 'P', parked: p })) })) !== '0,0,0,1') f.push('a parked item stays in Failed');
  if (parkedItems(T.replace(/ \*\*needs Colin \(parked 2026-12-20\):\*\* denied/, '')).length) f.push('a cleared mark leaves Failed');
  const rq = (id, over) => ({ project: 'P', id, title: 't', round: true, ...over });
  const tq = { project: GT, id: '- Tidy', role: 'Vault Librarian', text: 'Tidy' };
  b = board({ runs: [run()], queued: [rq('V1.0.0', { current: true }), rq('V1.0.1'), tq] });
  if (n(b) !== '2,1,0,0' || b.queued[0].step !== 'V1.0.1: t' || b.queued[1].step !== 'Tidy') f.push('queue order, without the running round ' + n(b));
  if (n(board({ runs: [run({ project: GT, slug: 'General_tasks' }, { step: 'task', task: 'Tidy' })], queued: [tq] })) !== '0,1,0,0') f.push('a running task is still queued');
  if (n(board({ queued: [rq('V1.0.1'), rq('V1.0.1')] })) !== '1,0,0,0') f.push('a queued round appears twice');
  b = board({ runs: [run({}, { step: 'pm-review' }), run({ project: GT, slug: 'General_tasks' }, { step: 'pm-review' })] });
  if (n(b) !== '0,1,1,0' || b.review[0].project !== 'P') f.push('Review holds project review steps only ' + n(b));
  if (n(board({ runs: [run(), run()] })) !== '0,1,0,0') f.push('the same run appears twice');
  const env = { v: 1, id: 'env-1', kind: 'task', from: { role: 'Builder' }, to: { role: 'QA Reviewer' }, subject: 'check', context: {} };
  const envs = readEnvelopes([{ name: 'bad.json', text: '{oops' }, { name: 'env-1.json', text: JSON.stringify(env) }, { name: 'n.json', text: 'null' }]);
  b = board({ envelopes: envs });
  if (envs.length !== 1 || n(b) !== '1,0,0,0' || !b.queued[0]?.waiting || b.queued[0].fromRole !== 'Builder') f.push('queued hand-off, unreadable file skipped');
  if (n(board({ envelopes: [env, { ...env, id: 'env-2', kind: 'result', replyTo: 'env-1' }] })) !== '0,0,0,0') f.push('an answered hand-off leaves the board');
  b = board({ envelopes: [{ ...env, live: { model: 'haiku', startedAt: 5, log: ['x'] } }] });
  const lb = b.running[0];
  if (n(b) !== '0,1,0,0') f.push('a started hand-off leaves In queue');
  if (lb.waiting || !lb.detail.stop || lb.detail.stop.project !== 'Handoff env-1' || lb.model !== 'haiku') f.push('running hand-off card');
  if (n(board({ runs: [run({}, { role: 'QA Reviewer' })], envelopes: [{ ...env, inline: true, running: true, context: { project: 'P' } }] })) !== '0,1,0,0') f.push('a running Delegate pass appears twice');
  if (stopKey({ lane: 2 }) !== 'General tasks lane2' || stopKey({ slug: 'General_tasks_vault' }) !== 'General tasks vault') f.push('stop keys');
  return f;
}

module.exports = { board, parkedItems, readEnvelopes, stopKey, selfTest };
