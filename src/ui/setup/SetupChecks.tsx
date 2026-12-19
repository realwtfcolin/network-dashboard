// V1.3.12: startup checklist for the new Setup tab. Reuses the old checks (setup:check, setup:git) and the shared Gate rule.
import { useCallback, useEffect, useState } from 'react';
import { Glass } from '../components/Glass';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { api, isRemote, LOCAL_ONLY_NOTE } from '../api';
import { Gate, type GateCheck } from '../core';

interface Row { id: string; label: string; level: string; text: string; fix?: string }
const MARK: Record<string, string> = { ok: '✔', warn: '⚠', fail: '✖' };
const COLOR: Record<string, string> = { ok: 'text-emerald-400', warn: 'text-amber-400', fail: 'text-rose-400' };

async function loadRows(): Promise<Row[]> {
  const a = api.setupCheck().then((r) => {
    const x = r as { ok?: boolean; rows?: Record<string, unknown>[]; error?: string } | null;
    if (x && x.ok && Array.isArray(x.rows)) return x.rows.map((row) => ({ ...(Gate.fromRow(row) as GateCheck), fix: row.fix as string | undefined }));
    return [{ id: 'err', label: 'Setup check failed', level: 'fail', text: (x && x.error) || 'The check did not return' }] as Row[];
  }).catch(() => [{ id: 'err', label: 'Setup check failed', level: 'fail', text: 'Could not run' }] as Row[]);
  const b = api.setupGit().then((r) => {
    const x = r as { ok?: boolean; facts?: unknown } | null;
    return Gate.gitChecks(x && x.ok ? x.facts : { installed: false }) as Row[];
  }).catch(() => [{ id: 'git:err', label: 'Git check', level: 'fail', text: 'Could not run' }] as Row[]);
  const [x, y] = await Promise.all([a, b]);
  return [...x, ...y];
}

export function SetupChecks() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [confirm, setConfirm] = useState<Row | null>(null);
  const [note, setNote] = useState('');
  const check = useCallback(async () => { setRows(null); setRows(await loadRows()); }, []);
  useEffect(() => { void check(); }, [check]);

  const gate = rows ? Gate.gate(rows, true) : Gate.gate(null, false);
  const firstBad = rows ? rows.find((r) => r.level === 'fail') || rows.find((r) => r.level === 'warn') : undefined;
  const runFix = async (r: Row) => {
    setConfirm(null);
    const res = (await api.setupFix(r.id.slice(5))) as { ok?: boolean; error?: string } | null;
    setNote(res && res.ok ? 'Installing packages. Check again when it finishes.' : 'Could not start: ' + ((res && res.error) || 'unknown error'));
  };
  const local = (fn: () => Promise<unknown>) => () => { void fn(); };

  return (
    <Glass className="p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[17px] font-semibold">Startup checks</h2>
        <Button onClick={() => void check()} disabled={!rows}>Check again</Button>
      </div>
      <p className={'mt-2 text-[13px] ' + (!rows ? 'text-muted' : gate.unlocked ? 'text-emerald-400' : 'text-amber-400')} role="status">
        {!rows ? 'Checking…' : gate.unlocked ? 'Runs are unlocked.' : gate.line}
      </p>
      <p className="mt-1 text-[12px] text-muted">Runs unlock when every check has finished and none failed.</p>
      {isRemote && <p className="mt-2 text-[12px] text-muted">The checks run on the PC, so they may show as failed here. {LOCAL_ONLY_NOTE}</p>}
      <ul className="mt-4 flex flex-col gap-2">
        {(rows || []).map((r) => (
          <li key={r.id} className={'flex items-center gap-3 rounded-lg px-3 py-2 ' + (firstBad === r ? 'ring-1 ring-amber-400/70' : '')}>
            <span className={'w-5 text-center ' + (COLOR[r.level] || '')} aria-hidden>{MARK[r.level] || '•'}</span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium">{r.label}</div>
              {r.text && <div className="text-[12px] text-muted">{r.text}</div>}
              {firstBad === r && <div className="text-[12px] text-amber-400">Next step: fix this one first.</div>}
            </div>
            {r.fix === 'npm-install' && r.level !== 'ok' && (
              <Button disabled={isRemote} title={isRemote ? LOCAL_ONLY_NOTE : 'Install the packages'} onClick={() => setConfirm(r)}>Fix</Button>
            )}
          </li>
        ))}
      </ul>
      {note && <p className="mt-3 text-[12px] text-muted">{note}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={isRemote} title={isRemote ? LOCAL_ONLY_NOTE : undefined} onClick={local(() => api.openClaude())}>Open Claude</Button>
        <Button disabled={isRemote} title={isRemote ? LOCAL_ONLY_NOTE : undefined} onClick={local(() => api.copyPrompt())}>Copy startup prompt</Button>
        <Button disabled={isRemote} title={isRemote ? LOCAL_ONLY_NOTE : undefined} onClick={local(() => api.openVault())}>Open vault folder</Button>
      </div>
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title="Install packages?">
        <p className="mt-2 text-[13px] text-muted">Run "npm install" in the {confirm ? confirm.id.slice(5) : ''} project folder.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setConfirm(null)}>Cancel</Button>
          <Button variant="primary" onClick={() => confirm && void runFix(confirm)}>Install</Button>
        </div>
      </Modal>
    </Glass>
  );
}
