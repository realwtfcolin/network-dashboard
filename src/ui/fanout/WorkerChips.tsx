// V1.3.10-3: live chips above the run dock while a fan-out runs: "3 workers", one chip per worker (project-colored dot,
// short piece name, status icon). A chip focuses that worker's row in the list; Stop all opens the list's confirm.
import { projectColor } from '../tokens';
import { StatusIcon } from '../overview/StatusIcon';
import { useMotionPrefs } from '../motionPrefs';
import { useFanout } from './useFanout';
import './fanout.css';

export const FO_FOCUS = 'fanout-focus';
export const FO_ASK_STOP = 'fanout-ask-stop';

export function WorkerChips({ project }: { project?: string }) {
  const { status, active } = useFanout();
  const { reduce } = useMotionPrefs();
  if (!status || !active) return null;
  const dot = project ? projectColor(project).base : '#FF9F43';
  const short = (s: string) => (s.length > 16 ? s.slice(0, 15) + '…' : s);
  return (
    <div className="fo-chips" role="group" aria-label={`${status.workers.length} workers`}>
      <b className="fo-chips-n">{status.workers.length} workers</b>
      {status.workers.map((w) => (
        <button key={w.n} type="button" className="fo-chip" title={w.name} onClick={() => window.dispatchEvent(new CustomEvent(FO_FOCUS, { detail: w.n }))}>
          <span className="fo-dot" style={{ background: dot }} />
          <span>{short(w.name)}</span>
          {w.status === 'running' ? <span className="fo-spin" role="img" aria-label="Running" /> : w.status === 'done' ? <StatusIcon kind="pass" label="Done" reduce={reduce} /> : w.status === 'failed' ? <StatusIcon kind="fail" label="Failed" reduce={reduce} /> : <span className="fo-wait" aria-label="Waiting">·</span>}
        </button>
      ))}
      <button type="button" className="fo-chip fo-chip-stop" onClick={() => window.dispatchEvent(new Event(FO_ASK_STOP))}>Stop all</button>
    </div>
  );
}
