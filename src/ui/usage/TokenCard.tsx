// V1.5.0-2: real token counts from Claude Code's session logs (`usage:tokens`). Today, the last 7 days, per project and
// the latest sessions (runs). Counts only; the plan-limit percent stays in the gauges (real status-line reading).
import { useEffect, useState } from 'react';
import { api } from '../api';
import { onVaultChange } from '../graph/useLive';
import { TokenLegend } from './TokenLegend';
import { OTHER } from './model';

interface Bucket { input: number; output: number; cacheRead: number; cacheWrite: number; total: number; requests: number }
interface Session extends Bucket { id: string; project: string; start: number; end: number }
interface Day extends Bucket { byProject?: Record<string, number> }
interface Tokens { ok: true; days: Record<string, Day>; sessions: Session[]; projects: Record<string, Bucket> }
// V1.5.110-1: General tasks work is tied to no project: one neutral segment.
const seg = (n: string) => (n === 'General' ? OTHER : n);

const fmt = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n));
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const tip = (b: Bucket) => `input ${b.input.toLocaleString()} · output ${b.output.toLocaleString()} · cache read ${b.cacheRead.toLocaleString()} · cache write ${b.cacheWrite.toLocaleString()}`;

export function TokenCard({ colorOf }: { colorOf: (project: string) => string }) {
  const [t, setT] = useState<Tokens | null>(null);
  useEffect(() => {
    let tm: ReturnType<typeof setTimeout> | undefined;
    const load = async () => { try { const r = (await api.usageTokens()) as Tokens | { ok: false } | null; if (r && r.ok) setT(r); } catch { /* keep the last numbers */ } };
    void load();
    const off = onVaultChange(() => { clearTimeout(tm); tm = setTimeout(() => void load(), 3000); }, load);
    return () => { clearTimeout(tm); off(); };
  }, []);
  if (!t) return <div className="glass ov-card"><h2 className="ov-h2">Tokens used</h2><div className="ov-empty"><p>No token counts yet.</p></div></div>;
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); const k = key(d); return { k, label: d.toLocaleDateString(undefined, { weekday: 'short' }), b: t.days[k] }; });
  const max = Math.max(1, ...days.map((d) => (d.b ? d.b.total : 0)));
  const today = t.days[key(new Date())];
  const projects = Object.entries(t.projects).sort((a, b) => b[1].total - a[1].total).slice(0, 6);
  const recent = t.sessions.slice(-5).reverse();
  // Same stacking order every day (biggest project at the bottom); the neutral segment goes on top.
  const order = Object.entries(t.projects).sort((a, b) => Number(a[0] === 'General') - Number(b[0] === 'General') || b[1].total - a[1].total).map(([n]) => n);
  const segs = (d?: Day) => order.filter((n) => (d?.byProject?.[n] || 0) > 0).map((n) => ({ name: seg(n), n: d!.byProject![n] }));
  const legend = [...new Set([...days.flatMap((d) => segs(d.b).map((s) => s.name)), ...projects.map(([n]) => seg(n)), ...recent.map((s) => seg(s.project))])];
  return (
    <div className="glass ov-card">
      <h2 className="ov-h2">Tokens used<span className="ov-va" title={today ? tip(today) : ''}>{today ? `Today ${fmt(today.total)}` : 'Today 0'}</span></h2>
      <div className="ov-bars" style={{ minHeight: 40 }}>
        {days.map((d) => (
          <div key={d.k} className="ov-bar" title={d.b ? `${d.k}: ${d.b.total.toLocaleString()} tokens · ${tip(d.b)}` : `${d.k}: no tokens`}>
            <div className="ov-bv" style={{ bottom: `calc(${((d.b ? d.b.total : 0) / max) * 100}% + 4px)` }}>{d.b ? fmt(d.b.total) : ''}</div>
            <div className="ov-col" style={{ height: `${((d.b ? d.b.total : 0) / max) * 100}%`, display: 'flex', flexDirection: 'column-reverse', overflow: 'hidden' }}>
              {segs(d.b).map((s) => <div key={s.name} title={`${s.name}: ${s.n.toLocaleString()} tokens`} style={{ flex: `${s.n} 1 0`, minHeight: 0, background: colorOf(s.name) }} />)}
            </div>
          </div>
        ))}
      </div>
      <div className="ov-blab">{days.map((d) => <span key={d.k}>{d.label}</span>)}</div>
      {legend.length > 0 && (
        <div className="ov-tkx">
          {projects.length > 0 && <p className="ov-tkrow">{projects.map(([n, b]) => <span key={n} className="ov-tkbox" title={`${n}: ${tip(b)}`} style={{ borderColor: colorOf(seg(n)) }}><b>{fmt(b.total)}</b></span>)}</p>}
          {recent.length > 0 && <p className="ov-tkrow">Latest runs: {recent.map((s) => <span key={s.id} className="ov-tkbox" title={`${s.project}: ${tip(s)}`} style={{ borderColor: colorOf(seg(s.project)) }}>{fmt(s.total)}</span>)}</p>}
          <p><TokenLegend names={legend}colorOf={colorOf} /></p>
        </div>
      )}
    </div>
  );
}
