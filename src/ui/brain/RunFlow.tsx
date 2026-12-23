// V1.5.121: the vertical progress bar of the run that is going on (a standing version of the run bar's stepper).
import type { CSSProperties } from 'react';
import type { FlowRun } from './flowModel';
import './runflow.css';

export function RunFlow({ runs, run, onPick }: { runs: FlowRun[]; run: FlowRun | null; onPick: (key: string) => void }) {
  if (!run) return <div className="rf"><p className="rf-none">Nothing is running.</p></div>;
  return (
    <div className="rf" style={{ '--rf': run.color } as CSSProperties}>
      {runs.length > 1 && (
        <div className="rf-pick" role="group" aria-label="Which run to show">
          {runs.map((r) => (
            <button key={r.key} type="button" aria-pressed={r.key === run.key} onClick={() => onPick(r.key)}>
              <i style={{ background: r.color }} />{r.name}
            </button>
          ))}
        </div>
      )}
      <div className="rf-head" aria-live="polite"><b>{run.name}</b>{run.sub && <span title={run.sub}>{run.sub}</span>}</div>
      {run.rows.length ? (
        <ol className="rf-list" aria-label="Run steps">
          {run.rows.map((s, i) => (
            <li key={s.id + i} className={s.kind} aria-current={s.kind === 'current' ? 'step' : undefined}>
              <i className="rf-dot" />
              <div>
                <span className="rf-name" aria-label={`${s.label}: ${s.kind === 'later' ? 'to come' : s.kind}`}>{s.label}</span>
                {s.role && <span className="rf-who">{s.role}{s.skill ? ` · ${s.skill}` : ''}</span>}
              </div>
            </li>
          ))}
        </ol>
      ) : <p className="rf-none">Running. This run has not reported its steps.</p>}
    </div>
  );
}
