// V1.3.15: Admin > Controls. Stop, Resume (clear a pause), Clear lock (only when the lock's process is gone), the self-checks,
// and open the vault or a project folder (local only). Each uses the existing channel and the same confirm as the old UI.
// A status line says what is paused, locked or running right now (`admin:state`, refreshed on `vault:changed` and after each action).
import { useCallback, useEffect, useState } from 'react';
import { api, isRemote, LOCAL_ONLY_NOTE, type AdminProject } from '../api';
import { Button } from '../components/Button';
import { Glass } from '../components/Glass';
import { useConfirm } from '../components/RunDock';
import { onVaultChange } from '../graph/useLive';
import { Gate, type GateCheck } from '../core';
import { projectColor } from '../tokens';

interface Res { ok?: boolean; error?: string; graceful?: boolean }
const word = (p: AdminProject) => [p.lock === 'running' ? 'running' : p.lock === 'stale' ? 'stale lock' : '', p.paused ? 'paused' : ''].filter(Boolean).join(' + ') || 'idle';

export function Controls() {
  const [projects, setProjects] = useState<AdminProject[] | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [checks, setChecks] = useState<GateCheck[] | null>(null);
  const [checking, setChecking] = useState(false);
  const { confirm, el: confirmEl } = useConfirm();

  const load = useCallback(() => {
    api.adminState().then((r) => {
      if (!r) { setError(isRemote ? 'Controls can only be used on the PC.' : 'Controls are not available here.'); setProjects([]); return; }
      if (!r.ok) { setError(r.error); return; }
      setError(''); setProjects(r.projects);
    }).catch(() => setError('Could not read the run state.'));
  }, []);
  useEffect(() => {
    load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onVaultChange(() => { clearTimeout(t); t = setTimeout(load, 400); }, load);
    return () => { clearTimeout(t); off(); };
  }, [load]);

  const say = (s: string) => { setNote(s); setTimeout(() => setNote(''), 6000); };

  // Same two-stage Stop as the run dock: ask the run to stop at its next safe point; a run started elsewhere is stopped from its lock.
  const stop = async (p: AdminProject) => {
    if (!(await confirm(`Stop ${p.name}?`, <p>The run finishes its current step, saves where it was, then stops. Use Stop now on the Projects tab to end it right away.</p>, 'Stop'))) return;
    let r = (await api.runStop(p.name)) as Res | null;
    if (!r || !r.ok) r = (await api.runStopExternal(p.name)) as Res | null;
    say(r && r.ok ? `${p.name}: asked to stop at the next safe point.` : `Could not stop ${p.name}: ${(r && r.error) || 'no run found'}`);
    load();
  };
  const resume = async (p: AdminProject) => {
    if (!(await confirm(`Resume ${p.name}?`, <p>Clear the pause (delete PAUSED-{p.slug}.txt). Runs are available again.</p>, 'Resume'))) return;
    const r = (await api.clearPause(p.name)) as Res | null;
    say(r && r.ok ? `${p.name}: pause cleared.` : `Could not resume ${p.name}: ${(r && r.error) || 'unknown error'}`);
    load();
  };
  const clearLock = async (p: AdminProject) => {
    if (!(await confirm(`Clear the lock for ${p.name}?`, <p>Only the lock file is deleted. Its process is gone, so no run is going.</p>, 'Clear lock'))) return;
    const r = (await api.runClearLock(p.name)) as Res | null;
    say(r && r.ok ? `${p.name}: lock cleared.` : `Could not clear the lock: ${(r && r.error) || 'unknown error'}`);
    load();
  };
  const selfChecks = async () => {
    setChecking(true);
    try {
      const r = (await api.setupCheck()) as { ok?: boolean; rows?: Record<string, unknown>[]; error?: string } | null;
      setChecks(r && r.ok && Array.isArray(r.rows) ? r.rows.map((x) => Gate.fromRow(x) as GateCheck) : [{ id: 'err', label: 'Self-checks failed', level: 'fail', text: (r && r.error) || 'The check did not return' } as GateCheck]);
    } catch { setChecks([{ id: 'err', label: 'Self-checks failed', level: 'fail', text: 'Could not run' } as GateCheck]); }
    setChecking(false);
  };
  const local = (fn: () => Promise<unknown>) => () => { void fn(); };

  const busy = (projects || []).filter((p) => p.lock !== 'none' || p.paused);
  const status = !projects ? 'Checking…' : busy.length ? busy.map((p) => `${p.name}: ${word(p)}`).join(' · ') : 'Nothing is running, paused or locked.';
  const bad = (checks || []).filter((c) => c.level !== 'ok');

  return (
    <div className="ad-controls">
      <Glass className="ad-card">
        <h2>Right now</h2>
        <p className="ad-status" role="status">{error || status}</p>
        {note && <p className="ad-note" role="status">{note}</p>}
        {isRemote && <p className="ad-note">{LOCAL_ONLY_NOTE}</p>}
        <ul className="ad-proj">
          {(projects || []).filter((p) => !p.general).map((p) => (
            <li key={p.slug}>
              <span className="rp-dot" style={{ background: projectColor(p.name).base }} />
              <span className="ad-pname">{p.name}</span>
              <span className="ad-pstate">{word(p)}</span>
              <span className="ad-pbtns">
                {p.lock === 'running' && <Button onClick={() => void stop(p)} title="Ask the run to stop at its next safe point">Stop</Button>}
                {p.paused && <Button onClick={() => void resume(p)} title={p.pauseText || 'Clear the pause'}>Resume</Button>}
                {p.lock === 'stale' && <Button disabled={isRemote} onClick={() => void clearLock(p)} title={isRemote ? LOCAL_ONLY_NOTE : "The lock's process is gone: delete only the lock file"}>Clear lock</Button>}
                <Button disabled={isRemote || !p.dir} title={isRemote ? LOCAL_ONLY_NOTE : 'Open the project folder'} onClick={local(() => api.openFolder(p.dir))}>Open folder</Button>
              </span>
            </li>
          ))}
        </ul>
      </Glass>

      <Glass className="ad-card">
        <h2>Self-checks</h2>
        <p className="ad-note">The same startup checks as the Settings tab.</p>
        <div className="ad-row"><Button onClick={() => void selfChecks()} disabled={checking || isRemote} title={isRemote ? LOCAL_ONLY_NOTE : undefined}>{checking ? 'Checking…' : 'Run self-checks'}</Button></div>
        {checks && <p className="ad-status" role="status">{bad.length ? `${checks.length - bad.length} of ${checks.length} fine.` : `All ${checks.length} checks are fine.`}</p>}
        {bad.length > 0 && <ul className="ad-bad">{bad.map((c) => <li key={c.id}><b>{c.label}</b>{c.text ? `: ${c.text}` : ''}</li>)}</ul>}
      </Glass>

      <Glass className="ad-card">
        <h2>Open</h2>
        <div className="ad-row">
          <Button disabled={isRemote} title={isRemote ? LOCAL_ONLY_NOTE : 'Open the vault folder'} onClick={local(() => api.openVault())}>Open vault</Button>
        </div>
      </Glass>
      {confirmEl}
    </div>
  );
}
