// V1.5.35-3: the run stepper: a row of stage nodes (Plan, Build, Check, UI build, Review, delegated tasks) joined by a line.
// Each node shows its own state, its own progress (a ring that fills while it runs) and its own time. Own look, no brand.
import stagesMod from '../../core/stages.js';
import stepsMod from '../../core/runsteps.js';
import { clock, type RunStage } from '../runprogress';
import './runstepper.css';

const R = 9, C = 2 * Math.PI * R;
const FIRST: RunStage[] = [{ id: 'plan', label: 'Plan', startedAt: 0, status: 'skipped' }, { id: 'build', label: 'Build', startedAt: 0, status: 'skipped' }, { id: 'check', label: 'Check', startedAt: 0, status: 'skipped' }, { id: 'review', label: 'Review', startedAt: 0, status: 'skipped' }];

/** Waiting nodes for the standard stages the run has not reached yet, so the row shows the whole road ahead. */
export function withAhead(   // V1.5.57: also the Graph status box's segments (one stage model)
stages: RunStage[]): { s: RunStage; ahead: boolean }[] {
  const have = new Set(stages.map((s) => s.id));
  const out = stages.map((s) => ({ s, ahead: false }));
  const lastStd = Math.max(-1, ...stages.map((s) => FIRST.findIndex((f) => f.id === s.id)));
  FIRST.forEach((f, i) => { if (!have.has(f.id) && i > lastStd) out.push({ s: { ...f, status: 'skipped' }, ahead: true }); });
  return out;
}

export function RunStepper({ stages, now, usualMs, stopping, kind = 'round' }: { stages: RunStage[]; now: number; usualMs: number; stopping?: boolean; kind?: string }) {
  // V1.5.79: only a round shows the road ahead (Check, Review ...); a task run is its one step, nothing greyed after it
  const nodes = stepsMod.showsAhead(kind) ? withAhead(stages) : stages.map((s) => ({ s, ahead: false }));
  return (
    <ol className="rs" aria-label="Run stages">
      {nodes.map(({ s, ahead }, i) => {
        const state = ahead ? 'waiting' : s.status === 'skipped' ? 'skipped' : s.status === 'running' && stopping ? 'waiting' : s.status;
        const ms = ahead ? null : stagesMod.stageMs(s, now);
        const fill = ahead ? 0 : stagesMod.stageFill(s, now, usualMs);
        return (
          <li key={s.id} className={`rs-node ${state}`} aria-current={state === 'running' ? 'step' : undefined}>
            {i > 0 && <span className={`rs-line${nodes[i - 1].s.status === 'done' && !nodes[i - 1].ahead ? ' on' : ''}`} />}
            <svg className="rs-dot" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <circle className="rs-ring" cx="12" cy="12" r={R} />
              {state === 'running' && <circle className="rs-arc" cx="12" cy="12" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - fill)} transform="rotate(-90 12 12)" />}
              {state === 'done' && <path className="rs-mark" d="M7.5 12.5l3 3 6-6.5" />}
              {state === 'failed' && <path className="rs-mark" d="M8.5 8.5l7 7M15.5 8.5l-7 7" />}
            </svg>
            <span className="rs-lbl">
              <span className="rs-name">{s.label}</span>
              {ms != null && state !== 'waiting' && state !== 'skipped' && <span className="rs-time">({clock(ms)})</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
