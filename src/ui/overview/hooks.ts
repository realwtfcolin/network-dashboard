// V1.3.5-6: live data for the inbox Updates and the Recent runs ticker. Event-driven only: reload on `vault:changed`
// (shared listener, debounced) and when the project list changes; no polling.
import { useCallback, useEffect, useState } from 'react';
import { api, type UpdateItem } from '../api';
import { onVaultChange } from '../graph/useLive';
import type { Project } from '../graph/model';
import type { RunRow } from './model';

const DEBOUNCE_MS = 400;

function useVaultReload(load: () => void) {
  useEffect(() => {
    load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onVaultChange(() => { clearTimeout(t); t = setTimeout(load, DEBOUNCE_MS); });
    return () => { clearTimeout(t); off(); };
  }, [load]);
}

/** Finished-round notices not yet cleared; `clear` hides one at once and saves it in settings.json. */
export function useUpdates() {
  const [items, setItems] = useState<UpdateItem[]>([]);
  const load = useCallback(() => {
    api.overviewUpdates().then((r) => { if (r && r.ok) setItems(r.items); }).catch(() => {});
  }, []);
  useVaultReload(load);
  const clear = useCallback(async (key: string) => {
    const r = await api.clearUpdate(key).catch(() => null);
    if (r && r.ok) { setItems((xs) => xs.filter((x) => x.key !== key)); return ''; }
    return (r && !r.ok && r.error) || 'Could not save.';
  }, []);
  return { items, clear };
}

/** Every finished run across projects, newest first (the old History list: General tasks included). */
export function useRuns(projects: Project[] | undefined) {
  const [runs, setRuns] = useState<RunRow[]>([]);
  const names = (projects || []).filter((p) => p.general || p.name !== 'Central Information Network').map((p) => p.name).join('\n');
  const load = useCallback(() => {
    const list = names ? names.split('\n') : [];
    void Promise.all(list.map((n) => api.runLogList(n).then((r) => (r && r.ok ? r.all.map((e) => ({ ...e, project: n, pct: null })) : [])).catch(() => [])))
      .then((all) => setRuns(all.flat().sort((a, b) => (a.stamp < b.stamp ? 1 : a.stamp > b.stamp ? -1 : 0))));
  }, [names]);
  useVaultReload(load);
  return runs;
}
