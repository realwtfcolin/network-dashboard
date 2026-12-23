'use strict';
// General tasks: queue note Tasks.md ("## New" lines) and Task Log.md. Plain Node, no Electron.
const fs = require('fs');
const path = require('path');

const GENERAL = 'General tasks';
const PARKED_MARK = /\s*\*\*needs Colin \(parked(?: \d{4}-\d{2}-\d{2})?\):\*\*/i;   // same mark as Claude/Automation/parking.mjs and run-task.mjs
const read = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'); } catch { return null; } };

// "- <text> | role: <Role>" lines under "## New" -> [{ text, role }]; the role defaults to Project Manager.
function parseTasks(text) {
  const m = String(text || '').match(/## New[^\n]*\n([\s\S]*?)(?=\n## |\s*$)/);
  if (!m) return [];
  const out = [];
  for (const l of m[1].replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    const t = l.match(/^\s*-\s+(.*\S)\s*$/);
    if (!t) continue;
    // V1.5.39-2: run-task.mjs appends " **needs Colin (parked <date>):** <why>" to a task it could not do; it stays listed, never waits.
    const pm = t[1].match(PARKED_MARK), body = pm ? t[1].slice(0, pm.index) : t[1];
    const parts = body.split(/\s*\|\s*role:\s*/i);
    const RS = require('./runsteps'), lane = RS.laneTag(parts[0]), task = RS.stripLane(parts[0]);
    if (!task) continue;
    out.push({ text: task, role: (parts[1] || '').trim() || 'Project Manager', ...(lane ? { lane } : {}), ...(pm ? { parked: true } : {}) });
  }
  return out;
}

// Newest-first lines of Task Log.md: "- date | role | task | result | cost".
function parseLog(text, max = 5) {
  return String(text || '').split('\n').filter((l) => /^\s*-\s+\d{4}-\d{2}-\d{2}/.test(l)).map((l) => l.replace(/^\s*-\s+/, '').trim()).slice(0, max);
}

// Everything the dashboard shows about the queue.
function loadGeneral(brainDir) {
  const tasks = parseTasks(read(path.join(brainDir, 'notes', 'Tasks.md')));
  const log = parseLog(read(path.join(brainDir, 'notes', 'Task Log.md')));
  const last = log[0] ? (log[0].split(/\s*\|\s*/)[2] || log[0]) : null;
  const live = tasks.filter((t) => !t.parked);   // V1.5.39-3: parked tasks are listed but not waiting, so Auto run moves past them
  // V1.5.124-1: General runs only general tasks, so `waiting` (= `ownWaiting`) counts the general lane; `allWaiting` is the whole queue (assistant lanes).
  const RS = require('./runsteps');
  const laneOf = (x) => RS.laneOfTask(x.role, x.text, x.lane);
  const own = live.filter((x) => laneOf(x) === 'general'), vaultWaiting = live.filter((x) => laneOf(x) === 'vault').length;
  return { tasks: tasks.slice(0, 20), waiting: own.length, ownWaiting: own.length, allWaiting: live.length, vaultWaiting, parked: tasks.length - live.length, kinds: require('./hqueue').countKinds(own), log, last };
}

function selfTest() {
  const f = [];
  const t = parseTasks('---\ntitle: Tasks\n---\n\n## New\n<!-- note -->\n- Tidy the vault | role: Vault Librarian\n- Research x\n-\n\n## Done\n- 2026-01-01 old | role: Builder\n');
  if (t.length !== 2) f.push('expected 2 tasks, got ' + t.length);
  else {
    if (t[0].text !== 'Tidy the vault' || t[0].role !== 'Vault Librarian') f.push('task 1 wrong');
    if (t[1].text !== 'Research x' || t[1].role !== 'Project Manager') f.push('default role wrong');
  }
  if (parseTasks('').length || parseTasks('no sections').length) f.push('empty text should give no tasks');
  if (parseTasks('## New\n\n## Done\n- a | role: B').length) f.push('done lines counted as new');
  const pk = parseTasks('## New\n- Move x | role: Vault Librarian **needs Colin (parked 2026-12-20):** mv was denied\n- Next | role: Builder\n');
  if (pk.length !== 2 || !pk[0].parked || pk[0].role !== 'Vault Librarian' || pk[1].parked) f.push('parked task mark');
  const lg = parseLog('# Log\n- 2026-01-02 10:00 | Builder | Do x | OK | $0.10\n- 2026-01-01 09:00 | Builder | Do y | OK | $0.05\ntext');
  if (lg.length !== 2 || !/^2026-01-02/.test(lg[0])) f.push('log parse wrong');
  return f;
}

module.exports = { GENERAL, parseTasks, parseLog, loadGeneral, selfTest };
