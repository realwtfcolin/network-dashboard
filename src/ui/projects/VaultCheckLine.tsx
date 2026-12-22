// V1.5.53-2 / V1.5.58 / V1.5.64: the "Nightly vault check" card (its own card next to General tasks). Same layout as every project card:
// the status line under the title is Idle or Running, one Next run row (click to change the start time, V1.5.98), the two usage rows with their
// bars directly under them. No Run now button: click the card to pick it, then Run now in the run bar. Text comes from main (vaultcheck.js view()).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { CardShell } from './CardShell';
import { VAULT_COLOR } from '../tokens';
import { onQueueChange } from './queueLive';

/** V1.5.98: the "Next run" value; click it to pick the start time. Saved on Enter or when the field is left; Escape cancels. */
function NextRun({ text, startMin, title, onSave }: { text: string; startMin: number; title: string; onSave: (m: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const hhmm = `${String(Math.floor(startMin / 60)).padStart(2, '0')}:${String(startMin % 60).padStart(2, '0')}`;
  const commit = () => {
    const m = /^(\d\d):(\d\d)/.exec(draft || '');
    setDraft(null);
    if (m && draft !== hhmm) onSave(Number(m[1]) * 60 + Number(m[2]));
  };
  if (draft === null) {
    return <button type="button" className="pcard-time" title={`${title}. Click to change the time.`} onClick={(e) => { e.stopPropagation(); setDraft(hhmm); }}>{text}</button>;
  }
  return (
    <input type="time" className="pcard-time" aria-label="Start time of the nightly check" autoFocus value={draft}
      onClick={(e) => e.stopPropagation()} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(null); }} />
  );
}

interface View { startMin: number; ok?: boolean; qa?: string; on: boolean; head: string; last: string; next: string; runDisabled: boolean; runTitle: string }
export interface RoleInfo { canRun: boolean; why: string; waiting?: number }

/** `tick` changes whenever the vault data reloads, so the card follows the schedule live. `running` = this check is the run going now. */
export function VaultCheckLine({ tick, index, reduce, running, selected, onSelect, onInfo }: {
  tick: unknown; index?: number; reduce?: boolean; running: boolean; selected: boolean; onSelect: () => void; onInfo: (i: RoleInfo) => void;
}) {
  const [v, setV] = useState<View | null>(null);
  const load = useCallback(async () => {
    try { const r = (await api.vaultCheckView()) as View | null; setV(r && r.ok ? r : null); } catch { setV(null); }
  }, []);
  useEffect(() => { void load(); return onQueueChange(() => { void load(); }); }, [load, tick]);
  const can = !!v && !v.runDisabled, why = v ? (v.runDisabled ? v.runTitle : '') : 'Not loaded yet';
  useEffect(() => { onInfo({ canRun: can, why }); }, [can, why]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return null;
  const save = async (m: number) => { try { await api.vaultCheckSetTime(m); } finally { await load(); } };
  return (
    <CardShell title="Vault check" ic="VC" status={running ? 'Running' : v.on ? 'Idle' : 'Off'} statusKind={running ? 'running' : v.on ? 'idle' : 'paused'}
      index={index} reduce={reduce} accent={VAULT_COLOR} selected={selected} running={running} onSelect={onSelect}
      pick="Pick the Vault check as the run dock's target"
      rows={[
        { label: 'Next run', value: <NextRun text={v.next.replace(/^Next: /, '')} startMin={v.startMin} title={v.head} onSave={(m) => { void save(m); }} /> },
        ...(v.qa ? [{ label: 'App check', value: v.qa, title: 'The nightly app check (QA Reviewer, then Debugger): ' + v.qa }] : []),
      ]} />
  );
}
