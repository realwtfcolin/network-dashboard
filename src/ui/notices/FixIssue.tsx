// V1.3.13-1: "Fix this issue" pop-up (the new UI's version of src/renderer/fixui.js). It lists what went wrong in
// plain words, taken from the Round Report, and offers the same choices as before: hand it to the Debugger
// (behind a confirm step, it costs usage), open the report, or dismiss. Esc closes, Cancel is focused.
import { useEffect, useState } from 'react';
import { api, isRemote, LOCAL_ONLY_NOTE } from '../api';
import { Button } from '../components/Button';
import { Modal, type Origin } from '../components/Modal';
import { problemsOf } from './report';

export interface IssueRef { project: string; file: string; archived: boolean; kind: 'failed' | 'needs' | 'ok' | 'stopped' }

export function FixIssue({ issue, from, onClose }: { issue: IssueRef | null; from: Origin | null; onClose: () => void }) {
  const [problems, setProblems] = useState<string[] | null>(null);
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const key = issue ? `${issue.project}|${issue.file}` : '';

  useEffect(() => {
    setProblems(null); setAsk(false); setMsg(null);
    if (!issue) return;
    let live = true;
    api.reportsRead(issue.project, issue.file, issue.archived).then((r) => {
      if (!live) return;
      setProblems(r && r.ok ? problemsOf(r.raw || r.text) : []);
      if (!r || !r.ok) setMsg({ text: (r && !r.ok && r.error) || 'Could not read the report.', err: true });
    }).catch(() => live && setProblems([]));
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const debug = async () => {
    if (!issue) return;
    setAsk(false);
    const res = (await api.debugReport(issue.project, issue.file).catch(() => null)) as { ok?: boolean; error?: string; duplicate?: boolean } | null;
    setMsg(!res || !res.ok ? { text: 'Could not queue the Debugger: ' + ((res && res.error) || 'unknown error'), err: true }
      : { text: res.duplicate ? 'The Debugger task for this report is already waiting.' : 'Queued for the Debugger (General tasks).', err: false });
  };

  const needs = issue?.kind === 'needs';
  return (
    <Modal open={!!issue} onClose={onClose} width={480} from={from} title={needs ? 'This run left items for you' : 'Fix this issue'}>
      {issue && (
        <>
          <div className="g-confirm">
            <div className="nt-where">{issue.project}: {issue.file.replace(/\.md$/, '')}</div>
            {problems == null && !msg && <div className="ov-faint">Reading the report…</div>}
            {problems != null && problems.length > 0 && <ul className="nt-list">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
            {problems != null && problems.length === 0 && !msg?.err && <div className="ov-faint">No problems found in this report.</div>}
            {needs && <div className="ov-faint">This is not an error. Parked items wait in your Owner Inbox until you decide.</div>}
          </div>
          {msg && <div className={`ov-msg${msg.err ? ' err' : ''}`} role="status">{msg.text}</div>}
          {ask && (
            <div className="g-confirm">
              <b>Hand this to the Debugger?</b>
              <div className="ov-faint">Queues one General task for the Debugger (skill Fix a Report). It costs usage when it runs, and the usage rule applies: it does not start while the 5-hour usage is too high.</div>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {ask ? (
              <>
                <Button autoFocus onClick={() => setAsk(false)}>Cancel</Button>
                <button type="button" className="btn ov-red" onClick={() => void debug()}>Fix with Debugger</button>
              </>
            ) : (
              <>
                <Button autoFocus onClick={onClose}>{msg && !msg.err ? 'Close' : 'Cancel'}</Button>
                <Button disabled={isRemote} title={isRemote ? LOCAL_ONLY_NOTE : 'Open this report in Obsidian'} onClick={() => void api.openReport(issue.project, issue.file, issue.archived)}>Open report</Button>
                <Button variant="primary" disabled={isRemote || needs} title={isRemote ? 'Only on the PC' : needs ? 'Decide these in the Owner Inbox' : 'Queue a General task for the Debugger (costs usage)'} onClick={() => setAsk(true)}>Hand to the Debugger</Button>
              </>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}
