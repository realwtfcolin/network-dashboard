// V1.5.119-1: "Take offline" / "Put online" on a published site's card. Same publish code as the old view (site:offline / site:online);
// only Colin's click plus a confirm starts it. The job and its output live outside the card, so they survive a tab change.
import { useSyncExternalStore, type ReactNode } from 'react';
import { api, isRemote, LOCAL_ONLY_NOTE } from '../api';
import { Button } from '../components/Button';
import { onRunExitEvent, onRunLineEvent } from '../graph/useLive';

interface Job { busy: boolean; title: string; lines: string[] }
const jobs = new Map<string, Job>();
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const put = (name: string, job: Job | null) => { if (job) jobs.set(name, job); else jobs.delete(name); subs.forEach((f) => f()); };

async function startJob(name: string, offline: boolean, onStart: () => void, onRefused: () => void) {
  const verb = offline ? 'Put online' : 'Take offline';
  put(name, { busy: true, title: `${verb}: running…`, lines: [] });
  const add = (line: string) => { const j = jobs.get(name); if (j) put(name, { ...j, lines: [...j.lines, line].slice(-200) }); };
  const finish = (title: string) => { offLine(); offExit(); const j = jobs.get(name); if (j) put(name, { ...j, busy: false, title }); };
  const offLine = onRunLineEvent((m) => { if (String(m.project || '') === name) add(String(m.line ?? '')); });
  const offExit = onRunExitEvent((r) => {
    if (String(r.project || '') !== name) return;
    if (r.error) add(String(r.error));
    finish(r.code === 0 && !r.stopped ? `${verb}: done` : `${verb}: failed, nothing changed`);
  });
  onStart();
  try {
    const r = (await (offline ? api.siteOnline(name) : api.siteOffline(name))) as { ok?: boolean; error?: string } | undefined;
    if (r && r.ok !== false) return;
    add('Could not start: ' + (r?.error || 'no answer'));
  } catch (e) { add('Could not start: ' + (e instanceof Error ? e.message : String(e))); }
  onRefused();
  finish(`${verb}: failed, nothing changed`);
}

interface Props {
  name: string; siteState?: string; busy: boolean;
  confirm: (title: string, body: ReactNode, ok: string) => Promise<boolean>;
  onStart: () => void; onRefused: () => void;
}

export function SiteToggle({ name, siteState, busy, confirm, onStart, onRefused }: Props) {
  const job = useSyncExternalStore(subscribe, () => jobs.get(name));
  const offline = siteState === 'offline';
  const label = offline ? 'Put online' : 'Take offline';   // same words as core/sitestate buttonLabel (that module needs Node)
  async function click() {
    const ok = await confirm(offline ? `Put ${name} back online?` : `Take ${name} offline?`, <>
      <p>{offline
        ? 'This publishes the code in the project folder as it is now, including changes not yet live.'
        : 'This publishes an offline page over clipnfarm.netlify.app; visitors will not reach the app.'}</p>
      <p className="g-muted">Each deploy also uses a few Netlify credits.</p>
    </>, label);
    if (ok) await startJob(name, offline, onStart, onRefused);
  }
  return (
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} style={{ cursor: 'default' }}>
      <Button disabled={isRemote || busy || !!job?.busy} title={isRemote ? LOCAL_ONLY_NOTE : busy ? 'A run is going for this project' : undefined} onClick={() => void click()}>{label}</Button>
      {job && (
        <div role="status" style={{ marginTop: 6 }}>
          <div className="g-muted">{job.title}{!job.busy && <button type="button" style={{ marginLeft: 8, textDecoration: 'underline' }} onClick={() => put(name, null)}>Dismiss</button>}</div>
          <pre style={{ maxHeight: 120, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 11, margin: '4px 0 0' }}>{job.lines.join('\n')}</pre>
        </div>
      )}
    </div>
  );
}
