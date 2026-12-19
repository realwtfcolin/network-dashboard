// V1.3.9-5: the basic worker list while a fan-out runs: one row per worker (number, piece, pass/fail icon, elapsed time),
// the merge row, and "Stop all" (asks first). Updates from `fanout:status` + the vault watcher; the only timer is the clock.
import { useEffect, useState } from 'react';
import { FO_ASK_STOP, FO_FOCUS } from './WorkerChips';
import { api, armConfirmed } from '../api';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { StatusIcon } from '../overview/StatusIcon';
import { useMotionPrefs } from '../motionPrefs';
import { clock, useElapsed, useFanout } from './useFanout';
import './fanout.css';

function Row({ label, name, status, from, to, line, reduce, focus }: { label: string; name: string; status: string; from?: number; to?: number; line?: string; reduce: boolean; focus?: boolean }) {
  const running = status === 'running';
  const secs = useElapsed(from, to, running);
  return (
    <li className={`fo-row${focus ? ' focus' : ''}`} title={line || ''}>
      <span className="fo-n">{label}</span>
      <span className="fo-name">{name}</span>
      {running ? <span className="fo-spin" role="img" aria-label="Running" /> : status === 'done' ? <StatusIcon kind="pass" label="Done" reduce={reduce} /> : status === 'failed' ? <StatusIcon kind="fail" label="Failed" reduce={reduce} /> : <span className="fo-wait" aria-label="Waiting">·</span>}
      <span className="fo-t">{from ? clock(secs) : ''}</span>
    </li>
  );
}

export function WorkerList() {
  const { status, active, reload } = useFanout();
  const { reduce } = useMotionPrefs();
  const [ask, setAsk] = useState(false);
  const [focusN, setFocusN] = useState<number | null>(null);
  useEffect(() => {
    const f = (e: Event) => { setFocusN(Number((e as CustomEvent).detail)); };
    const s = () => setAsk(true);
    window.addEventListener(FO_FOCUS, f); window.addEventListener(FO_ASK_STOP, s);
    return () => { window.removeEventListener(FO_FOCUS, f); window.removeEventListener(FO_ASK_STOP, s); };
  }, []);
  if (!status || (!active && Date.now() - (status.endedAt || 0) > 10 * 60000)) return null;
  const stop = async () => { setAsk(false); armConfirmed(); await api.fanoutStop(); void reload(); };   // V1.4.1: Stop all in this pop-up is the confirm
  const word = status.state === 'done' ? 'Merged' : status.state === 'failed' ? 'Failed' : status.state === 'stopped' ? 'Stopped' : status.state === 'merging' ? 'Merging' : `${status.workers.length} workers`;
  return (
    <aside className="glass fo-panel" aria-label="Parallel workers">
      <header><b>{word}</b><span className="fo-task" title={status.task}>{status.task}</span>
        {active && <Button onClick={() => setAsk(true)}>Stop all</Button>}</header>
      <ul>
        {status.workers.map((w) => <Row key={w.n} label={String(w.n)} name={w.name} status={w.status} from={w.startedAt} to={w.endedAt} line={w.line} reduce={reduce} focus={focusN === w.n} />)}
        <Row label="∑" name="Merge" status={status.merge.status} from={status.merge.startedAt} to={status.merge.endedAt} line={status.merge.line} reduce={reduce} />
      </ul>
      <Modal open={ask} onClose={() => setAsk(false)} title="Stop all workers?" width={400}>
        <p className="fo-body">This ends every worker and the merge now. Their temporary files are cleared.</p>
        <div className="flex justify-end gap-2">
          <Button autoFocus onClick={() => setAsk(false)}>Keep going</Button>
          <Button variant="primary" onClick={() => void stop()}>Stop all</Button>
        </div>
      </Modal>
    </aside>
  );
}
