// V1.3.2-5: Usage per round. Percent of the 5-hour window each recent round used (estimate from Usage Log.md),
// axis 0 to 12% with gridlines, an always-visible % on every bar, bars in the project color, dashed average line.
import { motion } from 'motion/react';
import { OTHER, type RoundBar } from './model';

interface Props { rounds: RoundBar[]; avg: number; colorOf: (project: string) => string; reduce: boolean }
const MAX = 12, GRID = [0, 3, 6, 9, 12];
const short = (id: string) => id.replace(/^V\d+\./, '');

export function RoundBars({ rounds, avg, colorOf, reduce }: Props) {
  return (
    <div className="glass ov-card ov-rounds">
      <h2 className="ov-h2">Usage per round
        <span className="ov-est" title="Each round's share is read from the rise of the 5-hour bar on its Usage Log line">est.</span>
        <span className="ov-va">{rounds.length ? `Average ${avg.toFixed(1)}%` : ''}</span>
      </h2>
      {rounds.length === 0 ? (
        <div className="ov-empty"><p>No round has a usage line yet. Each finished round adds one to <code>Usage Log.md</code>.</p></div>
      ) : (
        <>
          <div className="ov-bars">
            {GRID.map((v) => <div key={v} className="ov-gl" style={{ bottom: `${(v / MAX) * 100}%` }}><span>{v}%</span></div>)}
            <div className="ov-gl avg" style={{ bottom: `${(Math.min(avg, MAX) / MAX) * 100}%` }}><span>avg {avg.toFixed(1)}%</span></div>
            {rounds.map((r, i) => {
              const h = (Math.min(r.pct, MAX) / MAX) * 100, c = colorOf(r.project);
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
