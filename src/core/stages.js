'use strict';
// V1.5.35-2: the stage model behind the run stepper (pure, no DOM). A run's step events build a list of stages:
// Plan, Build, Check, UI build (only if the run has such a step), Review, then one node per delegated task.
// Stage: { id, label, startedAt, endedAt?, status: 'running' | 'done' | 'failed' | 'skipped' }.
const SHARE = { plan: 0.1, build: 0.55, check: 0.1, ui: 0.1, review: 0.15, task: 0.2 };   // share of the round's usual length

function describe(step, round, stages, labelOf) {
  switch (step) {
    case 'pm-plan': return { id: 'plan', label: 'Plan' };
    case 'builder': case 'deploy': return { id: 'build', label: 'Build' };
    case 'build-check': return { id: 'check', label: 'Check' };
    case 'ui-build': return { id: 'ui', label: 'UI build' };
    case 'pm-review': return { id: 'review', label: 'Review' };
    case 'task': {
      // A task that comes after the round has started is a delegated task: it gets its own node. A task on its own is the Build stage.
      const role = String(round || 'task').trim() || 'task';
      // V1.5.79: a task run on its own (General tasks, Vault check, Debugging tasks) is ONE step named for the task, not "Build" (runsteps.js; labelOf = its taskLabel)
      return stages.length ? { id: 'task:' + role + ':' + stages.filter((s) => s.id.startsWith('task:')).length, label: 'Delegated to ' + role } : { id: 'task', label: typeof labelOf === 'function' ? labelOf(round) : 'Task' };
    }
    default: return null;
  }
}

/** A new step starts: it closes the stage that was running and opens its own (the same stage again changes nothing). */
function applyStep(stages, step, round, now, labelOf) {
  const d = describe(step, round, stages || [], labelOf);
  if (!d) return stages || [];
  const list = (stages || []).map((s) => ({ ...s }));
  const last = list[list.length - 1];
  if (last && last.id === d.id) return list;
  if (last && last.status === 'running') { last.status = 'done'; last.endedAt = now; }
  list.push({ id: d.id, label: d.label, startedAt: now, status: 'running' });
  return list;
}

/** The run ended: the running stage is done, or failed when the run did not finish well. */
function endStages(stages, now, failed) {
  return (stages || []).map((s) => (s.status === 'running' ? { ...s, status: failed ? 'failed' : 'done', endedAt: now } : { ...s }));
}

/** 0..1 fill of one stage: done = full; running = its elapsed time against its share of the round's usual length. */
function stageFill(stage, now, usualMs) {
  if (stage.status === 'done') return 1;
  if (stage.status !== 'running') return 0;
  const key = stage.id.startsWith('task:') ? 'task' : stage.id;
  const usual = Math.max(1, usualMs * (stage.id === 'task' ? 1 : (SHARE[key] || 0.2)));   // a lone task step is the whole run
  return Math.max(0.04, Math.min(0.96, (now - stage.startedAt) / usual));
}

/** Time a stage took (done) or has taken (running), in ms; null when it has none. */
function stageMs(stage, now) {
  if (!stage || !stage.startedAt) return null;
  return Math.max(0, (stage.endedAt || now) - stage.startedAt);
}

module.exports = { applyStep, endStages, stageFill, stageMs, SHARE };
