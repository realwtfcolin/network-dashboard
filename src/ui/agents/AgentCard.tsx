import { RunRing } from '../projects/RunRing';
import { useMotionPrefs } from '../motionPrefs';
import { fmtDur } from '../usage/model';
import type { Card } from './model';

export function AgentCard({ card: c, now, running, onOpen }: { card: Card; now: number; running: boolean; onOpen: () => void }) {
  const { reduce } = useMotionPrefs();
  const live = running && !c.waiting;
  return (
    <button type="button" className={`glass pcard ag-card${live ? ' is-working' : ''}${reduce ? ' still' : ''}`} onClick={onOpen}>
      <RunRing on={live} auto={false} />
      <span className="ag-head"><b>{c.role || 'Assistant'}</b>{c.model && <span className="ag-muted">{c.model}</span>}{c.waiting && <i className="ag-wait">Waiting</i>}</span>
      {c.project && <span>{c.project}</span>}
      <span className="ag-step">{c.step}</span>
      {(c.startedAt || c.fromRole) && (
        <span className="ag-muted ag-head">
          {c.startedAt ? <span>{fmtDur(Math.max(0, now - c.startedAt))}</span> : null}
          {c.fromRole && <span>from {c.fromRole}</span>}
        </span>
      )}
    </button>
  );
}
