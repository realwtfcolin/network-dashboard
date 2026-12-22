// V1.3.2-4: live usage chart. Custom SVG sized to its box (no fixed viewBox), d3-scale + d3-shape, stacked area by
// project (estimate), ranges "5-hour window" and "Week", 0-100% axis, dashed auto-stop at 90%, reset marker, dashed
// projection from the current burn rate, hover crosshair + tooltip, legend chips that hide a project, stats row.
// Live ticks: paths keep their element and change `d` through a CSS transition, so there is no redraw flash.
import { useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { scaleLinear, scaleTime } from 'd3-scale';
import { area, line, curveMonotoneX } from 'd3-shape';
import { bisector } from 'd3-array';
import { Segmented } from '../components/Segmented';
import { Chip } from '../components/Chip';
import { ChipScroller } from './ChipScroller';
import { useCountUp, useSize } from './hooks';
import { OTHER, STALE_MS, fmtAgo, fmtDur, visible, type Range, type StackPoint } from './model';

export type RangeKey = 'five' | 'week';
interface Props {
  r: Range; rangeKey: RangeKey; onRange: (k: RangeKey) => void;
  names: string[]; colorOf: (name: string) => string; hidden: Set<string>; onToggle: (name: string) => void;
  now: number; last: { at: number; est: boolean; live: boolean } | null; reduce: boolean;
}
const M = { l: 38, r: 14, t: 12, b: 22 };
const pathStyle = (d: string): CSSProperties => ({ d: `path("${d}")` } as unknown as CSSProperties);
const RANGES = [{ value: 'five' as RangeKey, label: '5-hour window' }, { value: 'week' as RangeKey, label: 'Week' }];
const byT = bisector((d: StackPoint) => d.t);
const timeFmt = (t: number, week: boolean) => new Date(t).toLocaleString([], week ? { weekday: 'short', hour: 'numeric', minute: '2-digit' } : { hour: 'numeric', minute: '2-digit' });

export function LiveChart({ r, rangeKey, onRange, names, colorOf, hidden, onToggle, now, last, reduce }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const { w, h } = useSize(box);
  const gid = 'ovg' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [hov, setHov] = useState<StackPoint | null>(null);
  const week = rangeKey === 'week';
  const shownKey = names.filter((n) => !hidden.has(n)).join('|');
  const ok = w > 60 && h > 40;

  const x = useMemo(() => scaleTime().domain([new Date(r.start), new Date(r.end)]).range([M.l, Math.max(M.l + 1, w - M.r)]), [r.start, r.end, w]);
  const y = useMemo(() => scaleLinear().domain([0, 100]).range([Math.max(M.t + 1, h - M.b), M.t]).clamp(true), [h]);

  const layers = useMemo(() => {
    const shown = shownKey ? shownKey.split('|') : [];
    const idx = r.pts.map((_, i) => i);
    let acc = r.pts.map(() => 0);
    const X = (i: number) => x(new Date(r.pts[i].t));
    return shown.map((name) => {
      const lo = acc, hi = r.pts.map((q, i) => lo[i] + (q.parts[name] || 0));
      acc = hi;
      const a = area().x(X).y0((i: number) => y(lo[i])).y1((i: number) => y(hi[i])).curve(curveMonotoneX)(idx) as string | null;
      const top = line().x(X).y((i: number) => y(hi[i])).curve(curveMonotoneX)(idx) as string | null;
      return { name, a, top, hi };
    });
  }, [r.pts, shownKey, x, y]);

  const cur = r.current, total = cur ? cur.total : 0, vis = visible(cur, hidden);
  const ratio = total > 0 ? vis / total : 1;
  const used = useCountUp(vis, reduce, 700);
  const proj = r.projected == null ? null : r.projected * ratio;
  const ago = last ? fmtAgo(now - last.at) : null;
  const stale = !!last && now - last.at > STALE_MS;
  const resetIn = r.reset != null ? fmtDur(r.reset - now) : null;

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!r.pts.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const t = (x.invert(e.clientX - rect.left) as Date).getTime();
    setHov(r.pts[Math.max(0, Math.min(r.pts.length - 1, byT.center(r.pts, t)))]);
  };
  const hx = hov ? x(new Date(hov.t)) : 0, hv = hov ? visible(hov, hidden) : 0;

  return (
    <div className="glass ov-card ov-chart">
      <div className="ov-chead">
        <h2 className="ov-h2">Usage over time</h2>
        <Segmented options={RANGES} value={rangeKey} onChange={(k) => { setHov(null); onRange(k); }} ariaLabel="Chart range" />
        <ChipScroller>
          {names.map((n) => (
            <Chip key={n} color={colorOf(n)} onClick={() => onToggle(n)} className={hidden.has(n) ? 'ov-off' : ''}
              title={`${hidden.has(n) ? 'Show' : 'Hide'} ${n}${n === OTHER ? ' (chats and lines with no project; with the other entries it adds up to the total)' : ''}`}>{n}</Chip>
          ))}
        </ChipScroller>
      </div>
      <div className="ov-stats">
        <div className="ov-stat">Used now<b>{cur ? used.toFixed(1) : '—'}<small>%</small></b></div>
        <div className="ov-stat">Burn rate<b>{cur ? (r.burn * ratio).toFixed(2) : '—'}<small> %/h</small></b></div>
        <div className="ov-stat">Projected at reset<b>{proj == null ? '—' : proj > 100 ? '>100%' : `${Math.round(proj)}%`}</b></div>
        <div className="ov-stat">Last reading<b>{ago ? ago.n : '—'}<small> {ago ? ago.unit : ''}{last && last.est ? ' (est.)' : ''}</small></b></div>
        <span className="ov-est self-end" title="The split by project is read from the round named on each Usage Log line">split by project is an estimate</span>
      </div>
      {stale && ago && (
        <div className="ov-note">Last reading {ago.n} {ago.unit}. Live numbers need the status line capture (Claude Code's status line feeding <code>usage-capture.mjs</code>).</div>
      )}
      <div ref={box} className="ov-chartbox">
        {!last ? (
          <div className="ov-empty"><p>No usage reading yet. Readings come from the status line capture (<code>notes/usage-live.json</code>) or a line in <code>Usage Log.md</code>.</p></div>
        ) : ok && (
          <svg width={w} height={h} className="ov-svg" onPointerMove={onMove} onPointerLeave={() => setHov(null)} role="img"
            aria-label={`Usage over the ${week ? 'week' : '5-hour window'}: ${vis.toFixed(1)}% used now`}>
            <defs>
              {layers.map((l, i) => (
                <linearGradient key={l.name} id={`${gid}-${i}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor={colorOf(l.name)} stopOpacity={0.55} />
                  <stop offset="1" stopColor={colorOf(l.name)} stopOpacity={0.03} />
                </linearGradient>
              ))}
            </defs>
            {[0, 25, 50, 75, 100].map((v) => (
              <g key={v}>
                <line x1={M.l} x2={w - M.r} y1={y(v)} y2={y(v)} stroke="rgba(255,255,255,.06)" />
                <text x={M.l - 8} y={y(v) + 4} textAnchor="end">{v}%</text>
              </g>
            ))}
            {(x.ticks(week ? 7 : 5) as Date[]).map((d, i, all) => (
              <text key={d.getTime()} x={x(d)} y={h - 6} textAnchor={i === 0 && all.length > 1 ? 'start' : 'middle'}>
                {week ? d.toLocaleDateString([], { weekday: 'short' }) : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
              </text>
            ))}
            {layers.map((l, i) => l.a && <path key={'a' + l.name} className="ov-area" fill={`url(#${gid}-${i})`} style={pathStyle(l.a)} />)}
            {layers.map((l) => l.top && <path key={'t' + l.name} className="ov-line" stroke={colorOf(l.name)} style={pathStyle(l.top)} />)}
            {proj != null && cur && r.reset != null && (
              <line className="ov-proj" x1={x(new Date(cur.t))} y1={y(vis)} x2={x(new Date(r.end))} y2={y(Math.min(100, proj))} />
            )}
            <line x1={M.l} x2={w - M.r} y1={y(90)} y2={y(90)} stroke="rgba(255,255,255,.35)" strokeDasharray="2 5" />
            <text x={w - M.r - 4} y={y(90) - 6} textAnchor="end">Auto-stop at 90%</text>
            {r.reset != null && (
              <g>
                <line x1={x(new Date(r.end))} x2={x(new Date(r.end))} y1={M.t} y2={y(0)} stroke="rgba(255,255,255,.25)" />
                <text x={x(new Date(r.end)) - 6} y={y(0) - 8} textAnchor="end">Resets in {resetIn}</text>
              </g>
            )}
            {!r.pts.length && <text x={(M.l + w - M.r) / 2} y={h / 2} textAnchor="middle">No readings in this window yet</text>}
            {hov && (
              <g className="ov-xh">
                <line x1={hx} x2={hx} y1={M.t} y2={y(0)} stroke="rgba(255,255,255,.4)" />
                {layers.map((l) => {
                  const i = r.pts.indexOf(hov);
                  return i >= 0 ? <circle key={l.name} cx={hx} cy={y(l.hi[i])} r={4.5} fill={colorOf(l.name)} stroke="#0B0D12" strokeWidth={2} /> : null;
                })}
              </g>
            )}
          </svg>
        )}
        {hov && ok && (
          <div className="glass ov-tip" style={{ left: hx > w - 210 ? hx - 196 : hx + 16, top: Math.max(0, Math.min(h - (56 + layers.length * 20), y(hv) - 20)) }}>
            <div className="ov-tip-t">{timeFmt(hov.t, week)}{hov.live ? ' · live' : hov.est ? ' · est.' : ''}</div>
            {layers.map((l) => (
              <div key={l.name} className="ov-tip-r"><i style={{ background: colorOf(l.name) }} />{l.name}<span>{(hov.parts[l.name] || 0).toFixed(1)}%</span></div>
            ))}
            <div className="ov-tip-r ov-tip-sum">Total<span>{hv.toFixed(1)}%</span></div>
          </div>
        )}
      </div>
    </div>
  );
}
