// One usage fetch and one 1 s clock for the whole app (top bar chip and Overview share them).
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { UsageOverview } from '../api';
import { useNow, useUsage } from './hooks';

interface Ctx { res: UsageOverview | null; error: string; now: number }
const C = createContext<Ctx | null>(null);

export function UsageProvider({ children }: { children: ReactNode }) {
  const { res, error } = useUsage();
  const now = useNow();
  const v = useMemo(() => ({ res, error, now }), [res, error, now]);
  return <C.Provider value={v}>{children}</C.Provider>;
}

export function useUsageCtx(): Ctx {
  const v = useContext(C);
  if (!v) throw new Error('UsageProvider is missing');
  return v;
}
