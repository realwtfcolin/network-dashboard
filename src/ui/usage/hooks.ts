// V1.3.2 (R7c): usage data hooks. Data reloads only on `vault:changed` (the main process watches Claude/notes, where
// usage-live.json and Usage Log.md live), debounced 300 ms. The one timer is the 1 s clock for "last reading" and countdowns.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { api, type UsageOverview } from '../api';
import { onVaultChange, onRunExitEvent } from '../graph/useLive';

export function useUsage() {
  const [res, setRes] = useState<UsageOverview | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await api.usageOverview();
      if (r && r.ok) { setRes(r); setError(''); }
      else setError(r && !r.ok ? r.error : 'Usage data needs the dashboard window.');
    } catch (e) { setError(String((e as Error).message || e)); }
  }, []);
  useEffect(() => {
    void load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onVaultChange(() => { clearTimeout(t); t = setTimeout(() => void load(), 300); }, load);
    // V1.5.40: also every 30 s and when a run ends, so a changed usage-live.json never waits for a vault event.
    const tick = setInterval(() => void load(), 30000);
    const offExit = onRunExitEvent(() => void load());
    return () => { clearTimeout(t); clearInterval(tick); off(); offExit(); };
  }, [load]);
  return { res, error };
}

/** The 1 s clock (the only timer in the Overview). */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  return now;
}

/** Smoothly counts from the last shown value to `to` (ease-out cubic); instant with reduce motion. */
export function useCountUp(to: number, reduce: boolean, ms = 1200): number {
  const [v, setV] = useState(reduce ? to : 0);
  const from = useRef(reduce ? to : 0);
  useEffect(() => {
    if (reduce) { from.current = to; setV(to); return; }
    const a = from.current, t0 = performance.now();
    let raf = 0;
    const f = (t: number) => {
      const k = Math.min(1, (t - t0) / ms), x = a + (to - a) * (1 - Math.pow(1 - k, 3));
      from.current = x; setV(x);
      if (k < 1) raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [to, reduce, ms]);
  return v;
}

/** Size of an element, kept up to date with a ResizeObserver (charts size to their box). */
export function useSize(ref: RefObject<HTMLElement | null>): { w: number; h: number } {
  const [s, setS] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width), h = Math.round(e.contentRect.height);
      setS((o) => (o.w === w && o.h === h ? o : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return s;
}
