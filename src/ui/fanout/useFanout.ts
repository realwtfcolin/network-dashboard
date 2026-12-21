// V1.3.9-5: live state of a parallel-workers run. Reads `fanout:status` on mount and whenever the vault watcher fires
// (the runner rewrites Claude/notes/fan-out-status.json as workers finish); the only timer is the 1-second elapsed clock.
import { useCallback, useEffect, useState } from 'react';
import { onVaultChange } from '../graph/useLive';
import { api, type FanoutStatus } from '../api';

export function useFanout() {
  const [status, setStatus] = useState<FanoutStatus | null>(null);
  const reload = useCallback(async () => {
    try {
      const r = await api.fanoutStatus();
      if (r && r.ok) setStatus(r.status);
    } catch { /* keep the last status */ }
  }, []);
  useEffect(() => { void reload(); return onVaultChange(() => { void reload(); }, reload); }, [reload]);
  const active = !!status && (status.state === 'running' || status.state === 'merging');
  return { status, active, reload };
}

/** Whole seconds since `from` (ms), re-rendered each second only while `on`. */
export function useElapsed(from: number | undefined, to: number | undefined, on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [on]);
  if (!from) return 0;
  return Math.max(0, Math.round(((to || now) - from) / 1000));
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
