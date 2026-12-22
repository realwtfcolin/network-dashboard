// V1.3.2-5, V1.5.110-2: Top round usage. Percent of the 5-hour window the heaviest rounds used (estimate from Usage Log.md),
// axis from 0 to at least 12% with gridlines, an always-visible % on every bar, bars in the project color.
import { motion } from 'motion/react';
import { OTHER, type RoundBar } from './model';

interface Props { rounds: RoundBar[]; colorOf: (project: string) => string; reduce: boolean }
const short = (id: string) => id.replace(/^V\d+\./, '');

export function RoundBars({ rounds, colorOf, reduce }: Props) {
  // The axis grows in steps of 4 so the highest bar is never cut off.
  const max = Math.max(12, Math.ceil(Math.max(0, ...rounds.map((r) => r.pct)) / 4) * 4);
  const grid = [0, 1, 2, 3, 4].map((i) => (max / 4) * i);
  return (
    <div className="glass ov-card ov-rounds">
      <h2 className="ov-h2">Top round usage
        <span className="ov-est" title="Each round's share is read from the rise of the 5-hour bar on its Usage Log line">est.</span>
        <span className="ov-va">{rounds.length ? 'Last 7 days' : ''}</span>
      </h2>
      {rounds.length === 0 ? (
        <div className="ov-empty"><p>No round has a usage line in the last 7 days. Each finished round adds one to <code>Usage Log.md</code>.</p></div>
      ) : (
        <>
          <div className="ov-bars">
            {grid.map((v) => <div key={v} className="ov-gl" style={{ bottom: `${(v / max) * 100}%` }}><span>{v}%</span></div>)}
            {rounds.map((r, i) => {
              const h = (r.pct / max) * 100, c = colorOf(r.project);
              return (
                <div key={`${r.id}|${r.project}`} className="ov-bar" title={`${r.id} · ${r.project === OTHER ? 'project unknown' : r.project}: about ${r.pct.toFixed(1)}% of the 5-hour window (estimate)`}>
                  <div className="ov-bv" style={{ bottom: `calc(${h}% + 4px)` }}>{r.pct.toFixed(1)}%</div>
                  <motion.div className="ov-col" style={{ height: `${h}%`, background: `linear-gradient(180deg, ${c}, ${c}66)`, boxShadow: `0 0 14px ${c}47` }}
                    initial={reduce ? false : { scaleY: 0 }} animate={{ scaleY: 1 }}
                    transition={{ duration: 0.9, delay: i * 0.07, ease: [0.2, 0.9, 0.2, 1.05] }} />
                </div>
              );
            })}
          </div>
          <div className="ov-blab">{rounds.map((r) => <span key={`${r.id}|${r.project}`} title={r.id}>{short(r.id)}</span>)}</div>
        </>
      )}
    </div>
  );
}
