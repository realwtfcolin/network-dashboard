// V1.5.106-3: `Show legend` button. Hover or click opens a small panel beside the pointer (not a modal);
// it closes on leaving, Escape or a second click. Portalled to <body> so the card cannot clip it.
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';

const W = 220;

export function TokenLegend({ names, colorOf }: { names: string[]; colorOf: (project: string) => string }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const clicked = useRef(false);
  const close = () => { clicked.current = false; setAt(null); };
  const open = (e: MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX || r.right, y = e.clientY || r.top; // keyboard clicks have no pointer position
    const h = 20 + names.length * 20;
    setAt({
      x: x + 14 + W > window.innerWidth ? Math.max(8, x - 14 - W) : x + 14,
      y: Math.max(8, Math.min(y + 14, window.innerHeight - h - 8)),
    });
  };
  useEffect(() => {
    if (!at) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [at]);
  return (
    <>
      <button type="button" className="ov-legbtn" aria-expanded={!!at} onPointerEnter={open} onPointerLeave={close} onBlur={close}
        onClick={(e) => { if (clicked.current) close(); else { clicked.current = true; open(e); } }}>Show legend</button>
      {at && createPortal(
        <div className="glass ov-tip ov-legend" role="tooltip" style={{ left: at.x, top: at.y, width: W }}>
          {names.map((n) => <div key={n} className="ov-tip-r"><i style={{ background: colorOf(n) }} />{n}</div>)}
        </div>, document.body)}
    </>
  );
}
