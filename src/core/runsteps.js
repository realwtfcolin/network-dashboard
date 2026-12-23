'use strict';
// V1.5.79: ONE definition of the steps of each run type, read by the run bar (stages.js, RunStepper, runestimate, usual-length history).
// A round has Plan, Build, Check, UI build, Review (and delegated tasks); a task run is ONE step. The steps listed here are only the ones the run script really
// prints as a line (see the contract test in uicheck.js: run-task.mjs prints exactly one `> Task for <Role>:` line per run, run-round.mjs prints the round lines),
// so the bar never shows a step that does not happen. Colin, 2026-12-21: "tasks don't need the check or the review; General tasks only build once".
const ROLE_TYPE = { 'Vault Librarian': 'vault', Debugger: 'debug' };
// V1.5.80 (Colin): anything about a bug, a failure, a parked item or a denied command is a debugging task whoever runs it, never a general task; the nightly vault check is a vault run.
const DEBUG_TEXT = /\b(fix a report|failed and was parked|parked item|denied|bugs?|errors?|exceptions?|crash(es|ed)?|regression|broken|build (check )?failed|tests? (failed|denied)|exit 1|stack trace)\b/i;

// V1.5.124-1: the lane (general / debug / vault) is decided ONCE, when a task is filed, and stored on its Tasks.md line: role Debugger, a [vault-check]
// marker, or a `[lane general]` / `[lane debug]` tag. DEBUG_TEXT is only for older lines with none of these; run-task.mjs stamps them on first sight.
const LANE_TAG = /\s*\[lane (general|debug)\]/i;
const laneTag = (text) => ((LANE_TAG.exec(String(text || '')) || [])[1] || '').toLowerCase();
const stripLane = (text) => String(text || '').replace(new RegExp(LANE_TAG.source, 'gi'), '').trim();
const isDebugger = (role) => /^debugger$/i.test(String(role || '').trim());

/** Which run lane a task line belongs to: 'general' | 'debug' | 'vault'. `tag` is the stored tag when already taken off the text. */
function laneOfTask(role, text, tag) {
  const s = String(text || '');
  if (/\[vault-check /.test(s)) return 'vault';
  return tag || laneTag(s) || (isDebugger(role) || DEBUG_TEXT.test(s) ? 'debug' : 'general');
}
/** The text to store when a task is FILED: the role decides (Debugger = debugging), never the wording. */
const fileLane = (role, text) => (/\[vault-check /.test(text) || isDebugger(role) || laneTag(text) ? text : `${text} [lane general]`);

/** 'vault' | 'debug' | 'task' for a running task, from its role and stored markers only (never its wording). */
const typeOfRole = (role, text) => ROLE_TYPE[String(role || '').trim()] || (/\[vault-check /.test(String(text || '')) ? 'vault' : laneTag(text) === 'debug' ? 'debug' : 'task');

/** The one step of a task run, named for what it is: "Vault check", "Debugging", or "Task · <Role>". */
function taskLabel(role, text) {
  const t = typeOfRole(role, text), r = String(role || '').trim();
  return t === 'vault' ? 'Vault check' : t === 'debug' ? 'Debugging' : r ? `Task · ${r}` : 'Task';
}

const TYPES = {
  round: { steps: ['plan', 'build', 'check', 'ui', 'review'], ahead: true },   // the whole road is shown, finished or not
  task: { steps: ['task'], ahead: false },
  vault: { steps: ['task'], ahead: false },
  debug: { steps: ['task'], ahead: false },
};
/** 'round' for a run whose first stage is not the lone task step, else the task type of its role. */
const typeOfRun = (stages, role, text) => ((stages || [])[0] && stages[0].id === 'task' ? typeOfRole(role, text) : 'round');
const showsAhead = (type) => !!(TYPES[type] || TYPES.round).ahead;

function selfTest() {
  const f = [];
  if (typeOfRole('Vault Librarian') !== 'vault' || typeOfRole('Debugger') !== 'debug' || typeOfRole('Project Manager') !== 'task' || typeOfRole('') !== 'task') f.push('typeOfRole');
  if (taskLabel('Vault Librarian') !== 'Vault check' || taskLabel('Debugger') !== 'Debugging' || taskLabel('Art Director') !== 'Task · Art Director' || taskLabel('') !== 'Task') f.push('taskLabel');
  for (const t of ['task', 'vault', 'debug']) if (TYPES[t].steps.length !== 1 || showsAhead(t)) f.push(t + ' must be one step with no road ahead (no Check, no Review)');
  if (!showsAhead('round') || TYPES.round.steps.includes('task')) f.push('a round shows the whole road and has no task step of its own');
  if (typeOfRole('Project Manager', 'Fix the error page') !== 'task' || typeOfRole('Project Manager', '[lane debug] x') !== 'debug' || typeOfRole('Project Manager', 'x [vault-check 2026-12-20]') !== 'vault') f.push('a running task keeps the lane it was filed in');
  if (laneOfTask('Project Manager', 'Fix the error page [lane general]') !== 'general' || laneOfTask('Project Manager', fileLane('Project Manager', 'An error was denied')) !== 'general') f.push('a general task containing "error" stays general');
  if (laneOfTask('Debugger', fileLane('Debugger', 'x')) !== 'debug' || laneOfTask('Vault Librarian', 'x [vault-check 2026-12-20]') !== 'vault' || laneOfTask('Project Manager', 'V0.5.0-1 failed and was parked') !== 'debug' || laneOfTask('Vault Librarian', 'Tidy') !== 'general') f.push('laneOfTask');
  if (typeOfRun([{ id: 'task' }], 'Debugger') !== 'debug' || typeOfRun([{ id: 'plan' }, { id: 'build' }], 'Debugger') !== 'round' || typeOfRun([], '') !== 'round') f.push('typeOfRun');
  return f;
}

module.exports = { ROLE_TYPE, DEBUG_TEXT, TYPES, laneTag, stripLane, laneOfTask, fileLane, typeOfRole, taskLabel, typeOfRun, showsAhead, selfTest };
