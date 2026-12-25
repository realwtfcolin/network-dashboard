// V1.6.18-1: agent usage statistics, a second bar under the account bar with the same three segments. A segment opens
// the full 1 to 5 table in a popover (Esc or a click outside closes it). Rules: core/agentcount.js.
import { useEffect, useRef, useState } from 'react';
import type { UsageTable } from './model';

const PROVIDERS = [['claude', 'Claude'], ['chatgpt', 'ChatGPT'], ['gemini', 'Gemini']];
const num = (x: number) => (Number.isFinite(x) ? (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10) : '—');
const basis = (t: UsageTable) => (t.readings ? `From ${t.readings} usage readings` : 'Estimate');

export function UsageBar({ counts, tables }: { counts: Record<string, number>; tables: Record<string, UsageTable> }) {
  const [open, setOpen] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    const down = (e: PointerEvent) => { if (!bar.current?.querySelector('.is-open')?.contains(e.target as Node)) setOpen(null); };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', down);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', down); };
  }, [open]);
  return (
    <div ref={bar} className="glass ag-accounts ag-stats" aria-label="Agents vs usage">
      {PROVIDERS.map(([id, name]) => {
        const t = tables[id];
        if (!t) return <div key={id} className="ag-account"><p className="ag-muted">Not connected</p></div>;
        const now = counts[id] ?? 1;
        const row = t.rows.find((r) => r.n === now);
        const on = open === id;
        return (
          <div key={id} className={`ag-account ag-stat${on ? ' is-open' : ''}`}>
            <button type="button" className="ag-stat-btn" aria-expanded={on} title="Show 1 to 5 agents" onClick={() => setOpen(on ? null : id)}>
              <b>{now} {now === 1 ? 'agent' : 'agents'}{row ? ` · ${row.verdict}` : ''}</b>
              {row && <span>5-hour {num(row.five)}% per hour · {num(row.hours)} h to the 90% stop</span>}
              {row && <span>Week {num(row.week)}% per hour</span>}
              <span className="ag-muted">Recommended {t.recommended} · {basis(t)}</span>
            </button>
            {on && (
              <div className="ag-pop" role="dialog" aria-label={`${name} agents vs usage`}>
                <b>Agents vs usage · {name}</b>
                <table>
                  <thead><tr><th>Agents</th><th>5-hour % per hour</th><th>Hours to 90% stop</th><th>Week % per hour</th><th>Verdict</th></tr></thead>
                  <tbody>
                    {t.rows.map((r) => (
                      <tr key={r.n} className={r.n === now ? 'is-now' : undefined}>
                        <td>{r.n}{r.n === now ? ' (current)' : ''}{r.n === t.recommended ? ' (recommended)' : ''}</td>
                        <td>{num(r.five)}</td><td>{num(r.hours)}</td><td>{num(r.week)}</td><td>{r.verdict}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <span className="ag-muted">{basis(t)}</span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
