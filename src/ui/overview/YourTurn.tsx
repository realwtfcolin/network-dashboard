// V1.4.8: "Waiting on you" on the Overview: the "Your turn" checklist of each project's newest Round Report, in one place.
// It moved here from the Reports reader. Read-only on the reports; the tick marks are kept in this browser (localStorage).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { onVaultChange } from '../graph/useLive';
import { projectColor } from '../tokens';
import { splitYourTurn } from '../reports/markdown';
import { seenKey, useMarks } from '../projects/attention';

interface Turn { project: string; file: string; stamp: string; items: string[] }
const KEY = 'yourTurnTicks';
const readTicks = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
const plain = (t: string) => t.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => b || a).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '');

function useTurns(): Turn[] {
  const [turns, setTurns] = useState<Turn[]>([]);
  const load = useCallback(async () => {
    const r = await api.reportsAll().catch(() => null);
    if (!r || !r.ok) return;
    const newest = new Map<string, (typeof r.items)[number]>();
    for (const it of r.items) if (!it.archived && !newest.has(it.project)) newest.set(it.project, it);   // items come newest first
    const got = await Promise.all([...newest.values()].map(async (it) => {
      const t = await api.reportsRead(it.project, it.file, false).catch(() => null);
      return t && t.ok ? { project: it.project, file: it.file, stamp: it.stamp, items: splitYourTurn(t.raw || t.text).turn.map(plain) } : null;
    }));
    setTurns(got.filter((x): x is Turn => !!x && x.items.length > 0));
  }, []);
  useEffect(() => {
    void load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onVaultChange(() => { clearTimeout(t); t = setTimeout(() => void load(), 500); }, load);
    return () => { clearTimeout(t); off(); };
  }, [load]);
  return turns;
}

export function YourTurn() {
  const marks = useMarks();
  const turns = useTurns().filter((t) => marks.get(seenKey(t.project, t.file))?.how !== 'handled');   // V1.5.67: a handled report leaves "Waiting on you"
  const [ticks, setTicks] = useState(readTicks);
  const open = useMemo(() => turns.reduce((n, t) => n + t.items.filter((_x, i) => !ticks[`${t.project}|${t.file}|${i}`]).length, 0), [turns, ticks]);
  const flip = (k: string) => setTicks((s) => {
    const n = { ...s, [k]: !s[k] };
    if (!n[k]) delete n[k];
    try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* ignore */ }
    return n;
  });
  return (
    <div className={`ov-turn ov-turn-in${turns.length ? '' : ' quiet'}`}>
      <h3 className="ov-turn-h">Waiting on you{turns.length > 0 && <span className="ov-turn-n">{open}</span>}
        {!turns.length && <span className="ov-turn-empty">Nothing waiting in the latest reports.</span>}</h3>
      <div className="ov-turn-list">
        {turns.map((t) => (
          <div key={t.project} className="ov-turn-grp">
            <div className="ov-turn-pj"><i style={{ background: projectColor(t.project).base }} />{t.project}<span>{t.stamp}</span></div>
            {t.items.map((x, i) => {
              const k = `${t.project}|${t.file}|${i}`;
              return (
                <label key={k}><input type="checkbox" checked={!!ticks[k]} onChange={() => flip(k)} /><span className={ticks[k] ? 'done' : ''}>{x}</span></label>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
