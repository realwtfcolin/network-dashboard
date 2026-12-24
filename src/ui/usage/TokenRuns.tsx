// V1.5.131-1: the latest runs as a short vertical timeline, newest first.
export interface Run { id: string; project: string; start: number; end: number; total: number; ran?: string }

const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

function when(t: number, now = Date.now()) {
  const mins = Math.max(0, Math.floor((now - t) / 60e3));
  if (mins < 60) return `${mins} min ago`;
  const d = new Date(t), y = new Date(now);
  if (d.toDateString() === y.toDateString()) return `${Math.floor(mins / 60)} h ago`;
  y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday ${clock(d)}`;
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${clock(d)}`;
}

export function TokenRuns({ runs, colorOf, fmt, tip }: { runs: Run[]; colorOf: (run: Run) => string; fmt: (n: number) => string; tip: (run: Run) => string }) {
  const max = Math.max(1, ...runs.map((r) => r.total));
  return (
    <ol className="ov-tl" aria-label="Latest runs">
      {runs.map((r) => (
        <li key={r.id} title={`${r.project}: ${tip(r)}`}>
          <i className="ov-tl-dot" style={{ background: colorOf(r) }} />
          <span className="ov-tl-when">{when(r.end)}</span>
          <span className="ov-tl-name" style={{ color: colorOf(r) }}>{r.project}</span>
          <span className="ov-tl-ran">{r.ran || ''}</span>
          <span className="ov-tl-track"><span style={{ width: `${(r.total / max) * 100}%`, background: colorOf(r) }} /></span>
          <b>{fmt(r.total)}</b>
        </li>
      ))}
    </ol>
  );
}
