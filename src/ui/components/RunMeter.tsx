// V1.3.19: the completion meter above the run bar: how far along the current round or task is, and how long it has taken.
// It is an estimate: elapsed time against the usual length of this project's last rounds (Run Log), held back by the phase
// reached. Shown only while the target project is running; takes the project color like the dock.
import { useEffect, useState, type CSSProperties } from 'react';
import { PHASE_LABELS, clock, estimate, useActivity, usualMinutes } from '../runprogress';
import './runmeter.css';

export function RunMeter({ project, accent, reduce, auto, stopping }: { project: string | undefined; accent: CSSProperties; reduce: boolean; auto: boolean; stopping?: boolean }) {
  const { progress } = useActivity();
  const p = project ? progress.get(project) : undefined;
  const [usual, setUsual] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { let on = true; if (project && p) void usualMinutes(project).then((m) => { if (on) setUsual(m); }); return () => { on = false; }; }, [project, !!p]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!p) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [!!p]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p || !project) return null;
  const e = estimate(p, usual, now);
  const pct = Math.round(e.frac * 100);
  const where = stopping ? 'Stopping' : p.approx ? 'Running' : PHASE_LABELS[e.phase];   // V1.4.5: a stop in progress replaces the phase
  const text = e.over ? `${clock(e.elapsedMs)} so far, ${clock(e.elapsedMs - e.usualMs)} over the usual ${Math.round(e.usualMs / 60000)}m` : `${clock(e.elapsedMs)} of about ${Math.round(e.usualMs / 60000)}m${e.known ? '' : ' (no history yet)'}`;
  return (
    <div className={`run-meter glass${reduce ? ' instant' : ''}`} style={accent} role="progressbar" aria-label={`${project} progress (estimate)`}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={`${pct} percent, ${text}`}>
      <div className="rm-top">
        <span className="rm-name">{auto ? 'Auto · ' : ''}{p.round ? p.round : project}</span>
        <span className="rm-phases">{PHASE_LABELS.map((l, i) => <i key={l} className={p.approx || stopping ? '' : i < e.phase ? 'done' : i === e.phase ? 'cur' : ''}>{l}</i>)}</span>
        <span className="rm-time">{where} · {text}</span>
        <b className="rm-pct">{pct}%</b>
      </div>
      <div className="rm-track"><div className={`rm-fill${e.over ? ' over' : ''}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
