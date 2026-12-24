// V1.3.2-3: small ring gauge. The ring is split by project color (Network Dashboard first, then Clip N Farm, ...),
// a white tick marks the 90% auto-stop, the big percent counts up and "Resets in" counts down live.
import { useCountUp } from './hooks';

export interface Arc { name: string; color: string; value: number }
interface Props { name: string; value: number | null; arcs: Arc[]; resetIn: string | null; reduce: boolean; selected: boolean; onSelect: () => void }

const R = 42, C = 2 * Math.PI * R, CX = 50;

export function Gauge({ name, value, arcs, resetIn, reduce, selected, onSelect }: Props) {
  const shown = useCountUp(value ?? 0, reduce);
  let off = 0;
  const a = (90 / 100) * 2 * Math.PI; // tick angle from the ring start (svg is turned -90deg, so 0 = 12 o'clock)
  const tick = (r: number) => ({ x: CX + r * Math.cos(a), y: CX + r * Math.sin(a) });
  const t1 = tick(R - 7), t2 = tick(R + 7);
  const label = value == null ? `${name}: no reading yet` : `${name}: ${Math.round(value)}% used${arcs.length ? ' (' + arcs.map((x) => `${x.name} ${x.value.toFixed(1)}%`).join(', ') + ', estimate)' : ''}`;
  return (
    <button type="button" className="glass ov-gauge" aria-pressed={selected} aria-label={label} title={label} onClick={onSelect}>
      <div className="ov-gwrap">
        <svg viewBox="0 0 100 100">
          <circle className="ov-track" cx={CX} cy={CX} r={R} />
          {arcs.map((x) => {
            const len = (Math.min(100, x.value) / 100) * C, o = off;
            off += len;
            return (
              <circle key={x.name} className="ov-arc" cx={CX} cy={CX} r={R} stroke={x.color}
                style={{ strokeDasharray: `${Math.max(0, len - 0.8)} ${C}`, strokeDashoffset: -o }} />
            );
          })}
          <line x1={t1.x} y1={t1.y} x2={t2.x} y2={t2.y} stroke="#fff" strokeWidth={1.6} strokeLinecap="round" />
        </svg>
        <div className="ov-gmid">
          <div className="ov-gpct">{value == null ? '—' : Math.round(shown)}<small>%</small></div>
          <div className="ov-gname">{name}</div>
        </div>
      </div>
      <div className="ov-gcd">{value == null ? 'No reading yet' : resetIn ? <>Resets in <b>{resetIn}</b></> : 'Reset time unknown'}</div>
      <div className="ov-gsel" aria-hidden="true">shown in graph</div>
    </button>
  );
}
