// V1.5.89-1: one way for every queue view to stay current. Calls `fn` (debounced ~300 ms) when TWEAKS.md, Tasks.md or Handoffs.md change
// (the vault watcher, through onVaultChange, which also registers `fn` with Refresh), when a run starts (its first line) and when it ends.
import { onRunExitEvent, onRunLineEvent, onVaultChange } from '../graph/useLive';

export function onQueueChange(fn: () => void): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  const seen = new Set<string>();
  const soon = () => { clearTimeout(t); t = setTimeout(fn, 300); };
  const offV = onVaultChange(soon, fn);
  const offL = onRunLineEvent((m) => { const p = String(m.project || ''); if (!seen.has(p)) { seen.add(p); soon(); } });
  const offE = onRunExitEvent((r) => { seen.delete(String(r.project || '')); soon(); });
  return () => { clearTimeout(t); offV(); offL(); offE(); };
}
