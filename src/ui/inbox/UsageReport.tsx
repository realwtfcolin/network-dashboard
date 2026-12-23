// V1.5.115: the body of a 5-hour window report: pie of the usage per project (inline SVG), summary, biggest task, runs.
import type { WindowReport } from '../api';
import { projectColor } from '../tokens';

const R = 50;
const point = (frac: number) => `${(R + R * Math.sin(frac * 2 * Math.PI)).toFixed(2)} ${(R - R * Math.cos(frac * 2 * Math.PI)).toFixed(2)}`;
const colorOf = (name: string) => projectColor(name === 'Not assigned' ? '' : name).base;

export function UsageReport({ r }: { r: WindowReport }) {
  const total = r.shares.reduce((n, s) => n + s.points, 0);
  let at = 0;
  const slices = r.shares.map((s) => { const from = at; at += total ? s.points / total : 0; return { ...s, from, to: at }; });
  return (
    <>
      {total > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', marginBottom: 12 }}>
          <svg viewBox="0 0 100 100" width={140} height={140} role="img" aria-label="Usage per project">
            {slices.length === 1
              ? <circle cx={R} cy={R} r={R} fill={colorOf(slices[0].project)} />
              : slices.map((s) => <path key={s.project} fill={colorOf(s.project)} d={`M${R} ${R} L${point(s.from)} A${R} ${R} 0 ${s.to - s.from > 0.5 ? 1 : 0} 1 ${point(s.to)} Z`} />)}
          </svg>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {r.shares.map((s) => <li key={s.project} className="ib-p"><i className="ib-dot" style={{ background: colorOf(s.project) }} /> {s.project}: {s.pct}%</li>)}
          </ul>
        </div>
      )}
      <p className="ib-p ib-pre">{r.summary}</p>
      {r.biggest && <><h3 className="ib-h3">Biggest task</h3><p className="ib-p">{r.biggest.name} ({r.biggest.used}% of the window, {r.biggest.minutes} min)</p></>}
      {r.runs.length > 0 && <><h3 className="ib-h3">Runs</h3><ul>{r.runs.map((x, i) => <li key={i} className="ib-p">{x.outcome} · {x.name} · {x.role} · {x.minutes} min · {x.used}%</li>)}</ul></>}
    </>
  );
}
