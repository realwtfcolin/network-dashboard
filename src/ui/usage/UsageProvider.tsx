// One usage fetch and one 1 s clock for the whole app (top bar chip and Overview share them).
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { UsageOverview, WindowReport } from '../api';
import { useNow, useUsage } from './hooks';

interface Ctx { res: UsageOverview | null; error: string; now: number }
const C = createContext<Ctx | null>(null);
const R = createContext<WindowReport[]>([]);
export const useWindowReports = () => useContext(R);

export function UsageProvider({ children }: { children: ReactNode }) {
  const { res, error } = useUsage();
  const now = useNow();
  const v = useMemo(() => ({ res, error, now }), [res, error, now]);
  // V1.5.115: the window reports get their own context, so the Inbox does not re-render with the 1 s clock.
  const sig = (res?.windowReports || []).map((r) => r.id).join();
  const reports = useMemo(() => res?.windowReports || [], [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  return <C.Provider value={v}><R.Provider value={reports}>{children}</R.Provider></C.Provider>;
}

export function useUsageCtx(): Ctx {
  const v = useContext(C);
  if (!v) throw new Error('UsageProvider is missing');
  return v;
}
