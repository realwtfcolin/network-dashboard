'use strict';
// V1.5.159: a sent reply runs its own task. Which reply's run starts when, and what its message says. Pure: the caller
// (src/main-answer.js) reads Tasks.md and the slots, stores the list in the settings and starts the runs.
// The window imports this file and has no require(): never require at top level.
// An entry is { id, state: 'waiting' | 'started' | 'blocked', why }, oldest first. An entry starts at most once on its own;
// only his "Run now" puts a blocked one back.

const MAX = 100;
const ENDED = 'the run ended before it finished the task (see the run bar)';
const clean = (list) => (Array.isArray(list) ? list : []).filter((e) => e && /^[\w-]+$/.test(String(e.id)) && ['waiting', 'started', 'blocked'].includes(e.state));

/** run-task.mjs --reply: the waiting task of this reply, never another one. */
const pickReply = (tasks, id) => (tasks || []).find((t) => String(t.text).includes(`[reply ${id}]`)) || null;

/** Where a reply's task is in Tasks.md: under New (with its text and role), parked, done, or missing. */
function findTask(tasksText, id) {
  let section = '';
  for (const l of String(tasksText || '').split(/\r?\n/)) {
    const h = /^## (\w+)/.exec(l);
    if (h) { section = h[1]; continue; }
    if (!l.includes(`[reply ${id}]`)) continue;
    if (section === 'Done') return { at: 'done' };
    if (section !== 'New') continue;
    if (/\*\*needs Colin \(parked/i.test(l)) return { at: 'parked' };
    const [text, role] = l.replace(/^\s*-\s+/, '').split(/\s*\|\s*role:\s*/i);
    return { at: 'new', text, role: (role || '').trim() || 'Project Manager' };
  }
  return { at: 'missing' };
}

function add(list, id) {
  const all = clean(list);
  return all.some((e) => e.id === id) ? all : [...all, { id, state: 'waiting', why: '' }].slice(-MAX);
}
/** His "Run now": only a reply that did not start goes back in line, so a second click changes nothing. */
const retry = (list, id) => clean(list).map((e) => (e.id === id && e.state === 'blocked' ? { id, state: 'waiting', why: '' } : e));
const block = (list, id, why) => clean(list).map((e) => (e.id === id ? { id, state: 'blocked', why: String(why || 'could not start').slice(0, 200) } : e));

/** ctx: { tasksText, laneOf(role, text), busy(lane), paused, usage (reason or ''), ended (the lane whose run just ended) }.
 *  -> { list, start: [{ id, lane }] }. One start per lane, in the order sent. A finished or parked task leaves the list. */
function step(list, ctx) {
  const out = [], start = [], taken = new Set();
  for (const e of clean(list)) {
    const t = findTask(ctx.tasksText, e.id);
    if (t.at === 'done' || t.at === 'parked') continue;
    if (e.state === 'blocked') { out.push(e); continue; }
    if (t.at === 'missing') { out.push({ ...e, state: 'blocked', why: 'its task is not in the queue' }); continue; }
    const lane = ctx.laneOf(t.role, t.text);
    if (e.state === 'started') {
      if (ctx.ended === lane || !ctx.busy(lane)) out.push({ ...e, state: 'blocked', why: ENDED });
      else { taken.add(lane); out.push(e); }
      continue;
    }
    const why = ctx.paused ? 'General tasks are paused' : ctx.usage || '';
    if (why) { out.push({ ...e, state: 'blocked', why }); continue; }
    if (taken.has(lane) || ctx.busy(lane)) out.push(e);
    else { start.push({ id: e.id, lane }); out.push({ ...e, state: 'started', why: '' }); }
    taken.add(lane);
  }
  return { list: out, start };
}

/** What the thread gets for one reply (null = no run of its own to show). */
function view(list, id) {
  const e = clean(list).find((x) => x.id === id);
  return e ? { state: e.state, why: e.why || '' } : null;
}
const label = (run) => (run.state === 'started' ? 'Sent. Running now' : run.state === 'waiting' ? 'Sent. Starts after the current task' : `Sent. Not started: ${run.why}`);

function selfTest() {
  const f = [];
  const line = (id, role = 'Builder') => `- do ${id} [reply ${id}] [lane general] | role: ${role}`;
  const T = `## New\n${line('a1')}\n${line('b2')}\n${line('c3', 'Debugger')}\n\n## Done\n- 2026-01-01 ${line('z9').slice(2)} | OK.\n`;
  const ctx = (o) => ({ tasksText: T, laneOf: (role) => (role === 'Debugger' ? 'debug' : 'general'), busy: () => false, paused: false, usage: '', ...o });
  const three = [{ text: 'x [reply a1]' }, { text: 'y [reply b2]' }, { text: 'z [reply c3]' }];
  if (pickReply(three, 'b2') !== three[1] || pickReply(three, 'nope') || pickReply(three, 'b')) f.push('pickReply takes the task with the id, or none');
  if (findTask(T, 'z9').at !== 'done' || findTask(T, 'q').at !== 'missing' || findTask(T.replace(line('a1'), line('a1') + ' **needs Colin (parked 2026-01-01):** x'), 'a1').at !== 'parked' || findTask(T, 'c3').role !== 'Debugger') f.push('findTask');
  const free = step(add([], 'a1'), ctx());
  if (free.start.length !== 1 || free.start[0].id !== 'a1' || free.start[0].lane !== 'general' || label(view(free.list, 'a1')) !== 'Sent. Running now') f.push('a free slot starts at once');
  const two = add(add([], 'a1'), 'b2'), wait = step(two, ctx({ busy: () => true }));
  if (wait.start.length || label(view(wait.list, 'b2')) !== 'Sent. Starts after the current task') f.push('a busy slot waits');
  const first = step(wait.list, ctx()), second = step(first.list, ctx({ busy: (l) => l === 'general' }));
  if (first.start.map((s) => s.id).join() !== 'a1' || second.start.length) f.push('two replies start in the order sent, one at a time');
  const after = step(second.list, ctx({ tasksText: T.replace(line('a1') + '\n', '') + `- 2026-01-02 ${line('a1').slice(2)} | OK.\n`, ended: 'general' }));
  if (after.start.map((s) => s.id).join() !== 'b2' || view(after.list, 'a1')) f.push('the next one starts when the slot is free');
  if (step(add(add([], 'a1'), 'c3'), ctx()).start.length !== 2) f.push('each queue has its own slot');
  const paused = step(two, ctx({ paused: true }));
  if (paused.start.length || label(view(paused.list, 'a1')) !== 'Sent. Not started: General tasks are paused' || step(paused.list, ctx()).start.length) f.push('a pause keeps it queued until Run now');
  if (step(add([], 'a1'), ctx({ usage: 'usage is at 95%' })).start.length) f.push('the usage rule');
  const again = step(retry(paused.list, 'a1'), ctx());
  if (again.start.length !== 1 || step(retry(again.list, 'a1'), ctx({ busy: () => true })).start.length) f.push('Run now starts it once');
  const back = JSON.parse(JSON.stringify(wait.list));
  if (step(back, ctx()).start.map((s) => s.id).join() !== 'a1') f.push('restart: waiting replies are kept');
  const lost = step(JSON.parse(JSON.stringify(first.list)), ctx({ busy: () => false }));
  if (lost.start.some((s) => s.id === 'a1') || view(lost.list, 'a1').state !== 'blocked') f.push('restart: a started reply is never started again on its own');
  if (add(free.list, 'a1').length !== 1 || step(add(free.list, 'a1'), ctx({ busy: () => true })).start.length) f.push('a second click starts nothing twice');
  if (block(free.list, 'a1', 'no')[0].why !== 'no' || view([], 'a1') || clean([null, { id: 'a b', state: 'waiting' }]).length) f.push('block, view and clean');
  if (typeof require === 'function') {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', '..', 'Claude', 'Automation', 'run-task.mjs'), 'utf8');
    if (!src.includes('pickReply(all, REPLY)')) f.push('run-task.mjs does not take the reply\'s own task');
  }
  return f;
}

module.exports = { pickReply, findTask, add, retry, block, step, view, label, clean, selfTest };
