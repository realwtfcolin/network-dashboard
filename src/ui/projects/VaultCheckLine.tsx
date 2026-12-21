// V1.5.53-2 / V1.5.58 / V1.5.64: the "Nightly vault check" card (its own card next to General tasks). Same layout as every project card:
// the status line under the title is Idle or Running, one Status row ("Starts at 02:00" from the real schedule), the two usage rows with their
// bars directly under them. No Run now button: click the card to pick it, then Run now in the run bar. Text comes from main (vaultcheck.js view()).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { CardShell } from './CardShell';
import { VAULT_COLOR } from '../tokens';
import { TaskQueue } from './TaskQueue';
import { VAULT_ROLE } from './taskRole';
import { onQueueChange } from './queueLive';

interface View { ok?: boolean; qa?: string; on: boolean; head: string; last: string; next: string; runDisabled: boolean; runTitle: string }
export interface RoleInfo { canRun: boolean; why: string; waiting?: number }

/** `tick` changes whenever the vault data reloads, so the card follows the schedule live. `running` = this check is the run going now. */
export function VaultCheckLine({ tick, index, reduce, running, selected, onSelect, onInfo, busy, toast }: {
  tick: unknown; index?: number; reduce?: boolean; running: boolean; selected: boolean; onSelect: () => void; onInfo: (i: RoleInfo) => void; busy: boolean; toast: (m: string) => void;
}) {
  const [v, setV] = useState<View | null>(null);
  const load = useCallback(async () => {
    try { const r = (await api.vaultCheckView()) as View | null; setV(r && r.ok ? r : null); } catch { setV(null); }
  }, []);
  useEffect(() => { void load(); return onQueueChange(() => { void load(); }); }, [load, tick]);
  const can = !!v && !v.runDisabled, why = v ? (v.runDisabled ? v.runTitle : '') : 'Not loaded yet';
  useEffect(() => { onInfo({ canRun: can, why }); }, [can, why]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return null;
  const start = (v.head.match(/starts (\d\d:\d\d)/) || [, ''])[1];
  const sched = v.on ? (start ? `Starts at ${start}` : 'On') : 'Off';
  return (
    <CardShell title="Vault check" ic="VC" status={running ? 'Running' : v.on ? 'Idle' : 'Off'} statusKind={running ? 'running' : v.on ? 'idle' : 'paused'}
      index={index} reduce={reduce} accent={VAULT_COLOR} selected={selected} running={running} onSelect={onSelect}
      pick="Pick the Vault check as the run dock's target"
      rows={[
        { label: 'Status', value: sched, title: v.head },
        ...(v.qa ? [{ label: 'App check', value: v.qa, title: 'The nightly app check (QA Reviewer, then Debugger): ' + v.qa }] : []),
      ]}>
      <TaskQueue title="Vault check" role={VAULT_ROLE} kind="vault" busy={busy} toast={toast} pick={onSelect} fallback={can ? { id: 'vault', title: 'Nightly vault check', role: VAULT_ROLE } : undefined} />
    </CardShell>
  );
}
