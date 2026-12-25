// V1.5.34: one hook for the Inbox items, their state and counts, from useLive() only (no new store or channel).
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { onVaultChange, useLive } from '../graph/useLive';
import { api, type HandoffLine, type ReplyThread } from '../api';
import type { VaultData } from '../graph/model';
import type { PProject } from '../projects/model';
import { buildItems, counts, itemMarkKey, unseen, useInboxState, wake, withThreads, type InboxItem, type StateMap } from './inboxModel';
import { stillNeeds } from './inboxorg';
import { useMarks } from '../projects/attention';
import { useWindowReports } from '../usage/UsageProvider';
import { reportItems } from './reportItems';
import { debugItems, useDebugRun } from './debugReport';

// V1.5.148: one shared copy of the reply threads (kept by src/main-answer.js); read again on every vault change, on Refresh and after a reply.
let threads: ReplyThread[] = [];
let asked = false;
const threadSubs = new Set<() => void>();
export async function reloadThreads(): Promise<void> {
  asked = true;
  const r = await Promise.resolve(api.inboxThreads?.()).catch(() => null);
  if (!r || !r.ok || JSON.stringify(r.threads) === JSON.stringify(threads)) return;
  threads = r.threads;
  threadSubs.forEach((f) => f());
}
function useThreads(): ReplyThread[] {
  const t = useSyncExternalStore((f) => { threadSubs.add(f); return () => { threadSubs.delete(f); }; }, () => threads);
  useEffect(() => { if (!asked) void reloadThreads(); return onVaultChange(() => { void reloadThreads(); }, reloadThreads); }, []);
  return t;
}

/** Every item the vault data gives, before any mark (the Inbox and the graph start from this same list). */
function vaultItems(data: VaultData | null): InboxItem[] {
  const ps = (data ? data.projects : []) as PProject[];
  return buildItems(data?.handoffs as HandoffLine[] | undefined, ps, ps.filter((p) => !p.general).map((p) => p.name));
}

/** V1.5.126: what still needs Colin, exactly what the Inbox folder lists (rule: inboxorg.stillNeeds). The graph view uses only this. */
export function useNeeds(data: VaultData | null): InboxItem[] {
  const state = useInboxState(), marks = useMarks();
  const [tick, setTick] = useState(0);
  const replies = useThreads();
  const built = useMemo(() => withThreads(vaultItems(data), replies), [data, replies]);
  useEffect(() => {   // one timer for the next snooze that ends (no polling)
    const now = Date.now(), next = Math.min(...built.map((i) => state[i.key]?.snooze || 0).filter((t) => t > now));
    if (!Number.isFinite(next)) return;
    const t = setTimeout(() => setTick((n) => n + 1), Math.min(next - now + 50, 2147483647));
    return () => clearTimeout(t);
  }, [built, state, tick]);
  return useMemo(() => stillNeeds(built, itemMarkKey, marks, state, Date.now()), [built, marks, state, tick]);   // eslint-disable-line react-hooks/exhaustive-deps
}

export function useInbox() {
  const { data } = useLive({});
  const state = useInboxState();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);   // snoozed items come back
  const marks = useMarks();   // V1.5.67: the one handled / read state
  const windows = useWindowReports();   // V1.5.115
  const replies = useThreads();
  const debugRun = useDebugRun();   // V1.6.5
  const built = useMemo(() => withThreads([...vaultItems(data), ...reportItems(windows), ...debugItems(debugRun)].sort((a, b) => b.time - a.time), replies), [data, windows, replies, debugRun]);
  // A handled item leaves the list at once; a read one stays but counts as read (also after a restart). A message he replied to stays
  // for its answer: only its own state (Archive, Deleted) moves it.
  const items = useMemo(() => built.filter((i) => i.thread || i.key.startsWith('d|') || marks.get(itemMarkKey(i))?.how !== 'handled'), [built, marks]);
  const merged = useMemo(() => {
    const out: StateMap = { ...state };
    for (const i of items) if (unseen(i, out[i.key])) out[i.key] = wake(out[i.key]);
    else if (marks.has(itemMarkKey(i)) && !(out[i.key] && out[i.key].read)) out[i.key] = { ...(out[i.key] || {}), read: true };
    return out;
  }, [items, marks, state]);
  const c = useMemo(() => counts(items, merged, now), [items, merged, now]);   // eslint-disable-line react-hooks/exhaustive-deps
  return { items, state: merged, now, counts: c, ready: !!data };
}
