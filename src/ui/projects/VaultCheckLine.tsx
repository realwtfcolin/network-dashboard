// V1.5.53-2 / V1.5.58: the "Nightly vault check" card (its own card next to General tasks): on or off, start time, last run and result,
// next run, its own task count and a Run now button (disabled while a run is going or the check already ran today).
// Text comes from main (vaultcheck.js view()).
import { useCallback, useEffect, useState } from 'react';
import { api, isRemote } from '../api';
import { CardShell } from './CardShell';
import { VAULT_COLOR } from '../tokens';

interface View { ok?: boolean; qa?: string; on: boolean; head: string; last: string; next: string; runDisabled: boolean; runTitle: string }
const strip = (s: string, w: string) => s.replace(new RegExp('^' + w + ':\\s*'), '');

/** `tick` changes whenever the vault data reloads, so the card follows the queue live. `count` = its own waiting tasks. */
export function VaultCheckLine({ tick, toast, count, index, reduce }: { tick: unknown; toast: (m: string) => void; count: number; index?: number; reduce?: boolean }) {
  const [v, setV] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const r = (await api.vaultCheckView()) as View | null; setV(r && r.ok ? r : null); } catch { setV(null); }
  }, []);
  useEffect(() => { void load(); }, [load, tick]);
  if (!v) return null;
  const runNow = async () => {
    setBusy(true);
    try {
      const q = (await api.vaultCheckQueue()) as { ok?: boolean; error?: string } | null;
      if (!q || !q.ok) { toast((q && q.error) || 'Could not queue the vault check'); return; }
      const r = (await api.runStart({ project: 'General tasks', dryRun: false, level: 'auto', kinds: [], role: 'Vault Librarian' })) as { ok?: boolean; error?: string } | null;
      toast(r && r.ok ? 'Nightly vault check started' : (r && r.error) || 'Queued; it could not start yet');
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); void load(); }
  };
  const start = (v.head.match(/starts (\d\d:\d\d)/) || [, ''])[1];
  const status = v.on ? `On, starts ${start}` : 'Off';
  return (
    <CardShell title="Nightly vault check" ic="NV" status={status} statusKind={v.on ? 'idle' : 'paused'} index={index} reduce={reduce} accent={VAULT_COLOR}
      rows={[
        { label: 'Status', value: v.on ? `On, starts ${start}` : 'Off', title: v.head },
        { label: 'Last run', value: strip(v.last, 'Last'), title: v.last },
        { label: 'Next run', value: strip(v.next, 'Next'), title: v.next },
        { label: 'Tasks', value: count ? `${count} task${count === 1 ? '' : 's'} waiting` : 'No task waiting' },
        ...(v.qa ? [{ label: 'App check', value: v.qa, title: 'The nightly app check (QA Reviewer, then Debugger): ' + v.qa }] : []),
      ]}>
      {!isRemote && (
        <div className="vcl" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <button type="button" className="pcard-open" disabled={busy || v.runDisabled} title={busy ? 'Starting' : v.runTitle} onClick={runNow}>Run now</button>
        </div>
      )}
    </CardShell>
  );
}
