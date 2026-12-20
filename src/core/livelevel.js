'use strict';
// V1.5.16-5/-6: which of Low, Medium, High the running step really uses, for the run bar and the run meter.
// selected: the picked priority ('auto', 'low', 'medium', 'high'); effort: the level the last step line reported.
const LEVELS = ['low', 'medium', 'high'];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** The option to mark as live, or null when nothing runs. A manual pick marks the chosen level; Auto follows the step's effort. */
function liveLevel(selected, running, effort) {
  if (!running) return null;
  const s = String(selected || '').toLowerCase(), e = String(effort || '').toLowerCase();
  if (s === 'auto') return LEVELS.includes(e) ? e : null;
  return LEVELS.includes(s) ? s : null;
}

/** The role a step belongs to. */
function stepRole(step, round) {
  if (step === 'builder' || step === 'build-check') return 'Builder';
  if (step === 'task') return round || 'General task';
  return 'Project Manager';
}

/** Tooltip for the live option, for example "Auto is using Medium for the Builder step". */
function liveTip(selected, level, step, round) {
  if (!level) return '';
  const who = stepRole(step, round);
  return `${String(selected).toLowerCase() === 'auto' ? 'Auto is' : 'Running'} using ${cap(level)} for the ${who} step`;
}

/** Short text for the run meter: "Builder, Medium" (empty when the level is not known). */
function liveText(level, step, round) {
  return level ? `${stepRole(step, round)}, ${cap(level)}` : '';
}

/** V1.5.31: number of bolts for an effort level: 1, 2, 3, or 0 when unknown. */
function boltsOf(level) {
  return LEVELS.indexOf(String(level || '').toLowerCase()) + 1;
}

module.exports = { liveLevel, liveTip, liveText, stepRole, boltsOf };
