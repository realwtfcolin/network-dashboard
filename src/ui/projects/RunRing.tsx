// V1.5.104: the running border of every project and task card (notes/Art Brief.md, "Running border"). Normal run: one white arc on a
// faint track; Auto run: orange marching dashes. The card's own border keeps its size, so nothing shifts when a run starts or ends.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './runring.css';

const FADE_OUT_MS = 300;   // same as .run-ring.out in runring.css

export function RunRing({ on, auto }: { on: boolean; auto: boolean }) {
  const [shown, setShown] = useState(on);
  const last = useRef(auto);
  if (on) last.current = auto;   // keep the look while it fades out: the Auto state clears together with the run
  useEffect(() => {
    if (on) { setShown(true); return; }
    const t = setTimeout(() => setShown(false), FADE_OUT_MS);
    return () => clearTimeout(t);
  }, [on]);
  const visible = on || shown, dashed = last.current;
  const svg = useRef<SVGSVGElement>(null), dash = useRef<SVGRectElement>(null);
  // Fit a whole number of dashes around the card (a hair off the real pixels), so there is no broken dash where the outline starts and ends.
  useLayoutEffect(() => {
    const box = svg.current, r = dash.current;
    if (!box || !r) return;
    const fit = () => {
      const step = getComputedStyle(r).strokeDasharray.split(/[\s,]+/).reduce((a, x) => a + (parseFloat(x) || 0), 0), len = r.getTotalLength();
      if (step > 0 && len > 0) r.setAttribute('pathLength', String(Math.max(1, Math.round(len / step)) * step));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, [visible, dashed]);
  if (!visible) return null;
  return (
    <svg ref={svg} className={`run-ring${on ? '' : ' out'}`} aria-hidden="true">
      {dashed ? <rect ref={dash} className="rr-dash" /> : <><rect className="rr-track" /><rect className="rr-arc" pathLength={100} /></>}
    </svg>
  );
}
