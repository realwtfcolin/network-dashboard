// V1.5.34: one hook for the Inbox items, their state and counts, from useLive() only (no new store or channel).
import { useEffect, useMemo, useState } from 'react';
import { useLive } from '../graph/useLive';
import type { HandoffLine } from '../api';
import type { PProject } from '../projects/model';
import { buildItems, counts, useInboxState } from './inboxModel';

export function useInbox() {
  const { data } = useLive({});
  const state = useInboxState();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);   // snoozed items come back
  const items = useMemo(() => {
    const ps = (data ? data.projects : []) as PProject[];
    return buildItems(data?.handoffs as HandoffLine[] | undefined, ps, ps.filter((p) => !p.general).map((p) => p.name));
  }, [data]);
  const c = useMemo(() => counts(items, state, now), [items, state, now]);   // eslint-disable-line react-hooks/exhaustive-deps
  return { items, state, now, counts: c, ready: !!data };
}
