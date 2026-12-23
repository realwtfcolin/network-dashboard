// V1.5.34: one hook for the Inbox items, their state and counts, from useLive() only (no new store or channel).
import { useEffect, useMemo, useState } from 'react';
import { useLive } from '../graph/useLive';
import type { HandoffLine } from '../api';
import type { PProject } from '../projects/model';
import { buildItems, counts, itemMarkKey, useInboxState, type StateMap } from './inboxModel';
import { useMarks } from '../projects/attention';
import { useWindowReports } from '../usage/UsageProvider';
import { reportItems } from './reportItems';

export function useInbox() {
  const { data } = useLive({});
  const state = useInboxState();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);   // snoozed items come back
  const marks = useMarks();   // V1.5.67: the one handled / read state
  const windows = useWindowReports();   // V1.5.115
  const built = useMemo(() => {
    const ps = (data ? data.projects : []) as PProject[];
    const need = buildItems(data?.handoffs as HandoffLine[] | undefined, ps, ps.filter((p) => !p.general).map((p) => p.name));
    return [...need, ...reportItems(windows)].sort((a, b) => b.time - a.time);
  }, [data, windows]);
  // A handled item leaves the list at once; a read one stays but counts as read (also after a restart).
  const items = useMemo(() => built.filter((i) => marks.get(itemMarkKey(i))?.how !== 'handled'), [built, marks]);
  const merged = useMemo(() => {
    const out: StateMap = { ...state };
    for (const i of items) if (marks.has(itemMarkKey(i)) && !(out[i.key] && out[i.key].read)) out[i.key] = { ...(out[i.key] || {}), read: true };
    return out;
  }, [items, marks, state]);
  const c = useMemo(() => counts(items, merged, now), [items, merged, now]);   // eslint-disable-line react-hooks/exhaustive-deps
  return { items, state: merged, now, counts: c, ready: !!data };
}
