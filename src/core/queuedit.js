'use strict';
// V1.5.91: take stale things out of a queue, and reorder task queues. Pure text / list steps (src/main-queue.js does the file I/O).
//  removeRound / restoreRound  mark (or unmark) a round's unfinished items "Removed (Colin <date>)". The queue treats that like Done. Nothing is deleted.
//  view(tasksText, handoffs)   the three task queues (general, debug, vault) in the order the runner takes them, each row waiting, stuck (parked) or done.
//  moveTask / removeTask       swap a waiting line with its neighbour of the same queue; move a line from ## New to ## Done.
const HQ = require('./hqueue');
const RS = require('./runsteps');
const DC = require('./debugcard');
const { parseTasks } = require('./tasks');

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ROUND = /^V\d+\.\d+\.\d+$/;
const FINISHED = /\b(?:Done|Removed) (?:\([A-Za-z ]+\s+\d{4}-\d{2}-\d{2}|\d{4}-\d{2}-\d{2} \([A-Za-z ]+\))/;   // same rule as DONE_LINE in parking.mjs

function removeRound(text, id, date) {
  if (!ROUND.test(id)) return { ok: false, error: `${id} is a round-plan entry: edit its Round plan table in TWEAKS.md.` };
  const item = new RegExp('^- \\*\\*' + esc(id) + '-\\d+\\*\\*');
  let n = 0;
  let out = String(text).split('\n').map((l) => {
    if (!item.test(l) || FINISHED.test(l)) return l;
    n++;
    return l.replace(/\s*$/, '') + ` Removed (Colin ${date}).` + (l.endsWith('\r') ? '\r' : '');
  }).join('\n');
  if (!n) return { ok: false, error: `${id} has nothing left to remove.` };
  out = out.replace(new RegExp('\\*\\*CURRENT ROUND:\\s*' + esc(id) + '\\s*\\*\\*'), '**CURRENT ROUND: none**');
  return { ok: true, text: out, removed: n };
}
function restoreRound(text, id) {
  const item = new RegExp('^- \\*\\*' + esc(id) + '-\\d+\\*\\*');
  return String(text).split('\n').map((l) => (item.test(l) ? l.replace(/ Removed \(Colin \d{4}-\d{2}-\d{2}\)\./, '') : l)).join('\n');
}

const queueOfTask = (t) => (/\[vault-check \d{4}-\d{2}-\d{2}\]/.test(t.text) ? 'vault' : RS.typeOfRole(t.role, t.text) === 'debug' ? 'debug' : 'general');
const hqKey = (s) => (/\[hq \w+ ([a-z0-9]+)\]/.exec(String(s)) || [, ''])[1];
const shortTitle = (s) => String(s).replace(/\s*\(see \[\[Handoffs\]\]\)/g, '').replace(/\s*\[(?:hq|bk|vault-check)[^\]]*\]/g, '').replace(/^Handle this open handoff from [^:]*:\s*/i, '').replace(/^In short:\s*/i, '').trim();

// The "## New" task lines with their raw text, so one can be found again exactly.
function newLines(tasksText) {
  const lines = String(tasksText || '').split('\n');
  const start = lines.findIndex((l) => /^## New\b/.test(l));
  const out = [];
  if (start < 0) return { lines, out };
  let comment = false;
  for (let i = start + 1; i < lines.length && !/^## /.test(lines[i]); i++) {
    const l = lines[i].replace(/\r$/, '');
    if (l.includes('<!--')) comment = !l.includes('-->'); else if (comment) comment = !l.includes('-->');
    else if (/^\s*-\s+\S/.test(l)) { const t = parseTasks('## New\n' + l)[0]; if (t) out.push({ at: i, id: l, task: t, queue: queueOfTask(t) }); }
  }
  return { lines, out };
}

function view(tasksText, handoffs) {
  const q = { general: [], debug: [], vault: [] };
  const all = String(tasksText || ''), cut = all.search(/^## Done/m), done = cut < 0 ? '' : all.slice(cut);
  const seen = new Set();
  for (const x of newLines(all).out) {
    const key = hqKey(x.id); if (key) seen.add(key);
    q[x.queue].push({ id: x.id, title: shortTitle(x.task.text), role: x.task.role, state: x.task.parked ? 'stuck' : 'waiting' });
  }
  // Debugging rows that only exist as a handoff line: finished tasks whose handoff was never closed, or lines not queued yet.
  for (const r of DC.list(handoffs || [])) {
    if (r.state === 'needs you' || seen.has(r.id)) continue;   // needs-you rows are answered in the Inbox
    q.debug.push({ id: 'h:' + r.id, title: shortTitle(r.title), role: 'Debugger', state: done.includes(' ' + r.id + ']') ? 'done' : 'waiting', handoffOnly: true });
  }
  return q;
}

function moveTask(tasksText, id, dir) {
  const { lines, out } = newLines(tasksText);
  const me = out.find((x) => x.id === id);
  if (!me || me.task.parked) return null;
  const same = out.filter((x) => x.queue === me.queue && !x.task.parked), i = same.indexOf(me), other = same[i + (dir < 0 ? -1 : 1)];
  if (!other) return null;
  const a = lines[me.at]; lines[me.at] = lines[other.at]; lines[other.at] = a;
  return lines.join('\n');
}

function removeTask(tasksText, id, date) {
  const { lines, out } = newLines(tasksText);
  const me = out.find((x) => x.id === id);
  if (!me) return null;
  const eol = String(tasksText).includes('\r\n') ? '\r' : '';
  const entry = `- ${date} ${id.replace(/^\s*-\s+/, '').replace(/\s*\*\*needs Colin \(parked[\s\S]*$/i, '')} | removed from the queue by Colin` + eol;
  lines.splice(me.at, 1);
  const d = lines.findIndex((l) => /^## Done\b/.test(l));
  if (d < 0) lines.push('## Done' + eol, entry); else lines.splice(d + 1, 0, entry);
  return lines.join('\n');
}

// Re-queue a parked task: its parked mark comes off the line. reason = what the mark said.
const PARKED_TASK = /\s*\*\*needs Colin \(parked(?: \d{4}-\d{2}-\d{2})?\):\*\*([\s\S]*)$/i;
function parkedTask(tasksText, id) {
  const me = newLines(tasksText).out.find((x) => x.id === id), m = me && PARKED_TASK.exec(me.id);
  return m ? { at: me.at, title: shortTitle(me.task.text), reason: m[1].trim() } : null;
}
function requeueTask(tasksText, id) {
  const t = parkedTask(tasksText, id);
  if (!t) return null;
  const lines = String(tasksText).split('\n');
  lines[t.at] = lines[t.at].replace(/\r$/, '').replace(PARKED_TASK, '') + (lines[t.at].endsWith('\r') ? '\r' : '');
  return lines.join('\n');
}

// The handoff lines behind a queue entry (by the marker key), so they can be closed with it.
const handoffsFor = (handoffs, id) => { const key = id.startsWith('h:') ? id.slice(2) : hqKey(id); return key ? (handoffs || []).filter((h) => h.status === 'open' && HQ.keyOf(h) === key) : []; };

function selfTest() {
  const f = [];
  const T = '**CURRENT ROUND: V1.5.2**\r\n\r\n## V1.5.2: x\r\n- **V1.5.2-1** (role: Builder). A. Done 2026-12-21 (Builder): x\r\n- **V1.5.2-2** (role: Builder). B. **needs Colin (parked 2026-12-20):** why\r\n## V1.5.3: y\r\n- **V1.5.3-1** (role: Builder). C.\r\n';
  const r = removeRound(T, 'V1.5.2', '2026-12-21');
  if (!r.ok || r.removed !== 1 || !/why Removed \(Colin 2026-12-21\)\.\r\n/.test(r.text) || !/CURRENT ROUND: none/.test(r.text) || !/- \*\*V1\.5\.3-1\*\* \(role: Builder\)\. C\.\r\n/.test(r.text)) f.push('removeRound marks only the unfinished items of that round and clears CURRENT ROUND');
  if (restoreRound(r.text, 'V1.5.2').replace('CURRENT ROUND: none', 'CURRENT ROUND: V1.5.2') !== T) f.push('restoreRound puts the lines back');
  if (removeRound(T, 'R1', '2026-12-21').ok || removeRound(r.text, 'V1.5.2', '2026-12-21').ok) f.push('round-plan ids and empty rounds are refused');
  const K = '## New\n- one | role: Project Manager\n- bug a | role: Debugger\n- two | role: Project Manager\n- old | role: Project Manager **needs Colin (parked 2026-12-20):** no\n\n## Done\n';
  const v = view(K, []);
  if (v.general.map((x) => x.title + ':' + x.state).join() !== 'one:waiting,two:waiting,old:stuck' || v.debug.length !== 1) f.push('view splits the queues and marks parked lines stuck');
  const m = moveTask(K, '- two | role: Project Manager', -1);
  if (!m || view(m, []).general[0].title !== 'two' || view(m, []).debug.length !== 1) f.push('moveTask swaps within one queue only');
  if (moveTask(K, '- one | role: Project Manager', -1) !== null) f.push('the top task cannot move up');
  const d = removeTask(K, v.general[2].id, '2026-12-21');
  if (!d || view(d, []).general.length !== 2 || !/## Done\n- 2026-12-21 old \| role: Project Manager \| removed from the queue by Colin\n/.test(d)) f.push('removeTask moves the line to Done: ' + d);
  const q = requeueTask(K, v.general[2].id);
  if (!q || view(q, []).general[2].state !== 'waiting' || parkedTask(K, v.general[2].id).reason !== 'no' || requeueTask(K, '- one | role: Project Manager') !== null) f.push('requeueTask takes the parked mark off that line only');
  return f;
}

module.exports = { removeRound, restoreRound, view, moveTask, removeTask, parkedTask, requeueTask, handoffsFor, selfTest };
