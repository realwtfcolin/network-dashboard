// V1.6.5-3: inside a failed or parked report's message: what went wrong, and "Fix with Debugger" behind a confirm step
// (it costs usage). Took the place of the "Fix this issue" pop-up.
import { useEffect, useState } from 'react';
import { api, isRemote } from '../api';
import { Button } from '../components/Button';
import { kindOf, problemsOf } from '../notices/report';

export function FixPanel({ project, file }: { project: string; file: string }) {
  const [found, setFound] = useState<{ problems: string[]; needs: boolean; archived: boolean } | null>(null);
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    const at = (archived: boolean) => api.reportsRead(project, file, archived).catch(() => null).then((r) => ({ r, archived }));
    void at(false).then((a) => (a.r && a.r.ok ? a : at(true))).then(({ r, archived }) => {
      if (!live || !r || !r.ok) return;
      const text = r.raw || r.text, kind = kindOf(/^\*\*Result:\*\*\s*(.+)$/m.exec(text)?.[1] || '');
      if (kind === 'failed' || kind === 'needs') setFound({ problems: problemsOf(text), needs: kind === 'needs', archived });
    });
    return () => { live = false; };
  }, [project, file]);

  const debug = async () => {
    setAsk(false);
    const res = (await api.debugReport(project, file).catch(() => null)) as { ok?: boolean; error?: string; duplicate?: boolean } | null;
    setMsg(!res || !res.ok ? { text: 'Could not queue the Debugger: ' + ((res && res.error) || 'unknown error'), err: true }
      : { text: res.duplicate ? 'The Debugger task for this report is already waiting.' : 'Queued for the Debugger (General tasks).', err: false });
  };

  if (!found) return null;
  const { problems, needs } = found;
  return (
    <section>
      <h3 className="ib-h3">{needs ? 'What is left' : 'What went wrong'}</h3>
      {problems.length > 0 ? <ul className="nt-list">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul> : <p className="ib-faint">No problems found in this report.</p>}
      {needs && <p className="ib-faint">This is not an error. Parked items wait until you decide.</p>}
      {msg && <div className={`ov-msg${msg.err ? ' err' : ''}`} role="status">{msg.text}</div>}
      {ask ? (
        <div className="g-confirm">
          <b>Hand this to the Debugger?</b>
          <div className="ov-faint">Queues one General task for the Debugger (skill Fix a Report). It costs usage when it runs, and the usage rule applies: it does not start while the 5-hour usage is too high.</div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button autoFocus onClick={() => setAsk(false)}>Cancel</Button>
            <button type="button" className="btn ov-red" onClick={() => void debug()}>Fix with Debugger</button>
          </div>
        </div>
      ) : (
        <Button disabled={isRemote || needs} title={isRemote ? 'Only on the PC' : needs ? 'Decide these in the Owner Inbox' : 'Queue a General task for the Debugger (costs usage)'} onClick={() => setAsk(true)}>Fix with Debugger</Button>
      )}
    </section>
  );
}
