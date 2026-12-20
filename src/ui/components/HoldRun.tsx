// V1.3.18: the Run round button with press-and-hold for Auto run (Pointer Events: mouse, touch and pen; Space or Enter).
// A press under TAP_MS that ends on the button is a click (onRun, or onAutoOff while Auto is on). A longer press fills
// a ring clockwise over FILL_MS; releasing a full ring calls onAutoOn. Releasing early drains the ring and does nothing;
// moving the pointer more than OFF_PX off the button cancels. Reduce motion: a stepped fill and no drain easing.
import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { Button } from './Button';
import './holdrun.css';

export const TAP_MS = 350, FILL_MS = 1200, DRAIN_MS = 200, OFF_PX = 32;
const STEPS = 8;
type Phase = 'idle' | 'press' | 'fill' | 'full' | 'drain';

interface Props {
  disabled: boolean; auto: boolean; reduce: boolean; title: string; ariaLabel: string; className?: string; children: ReactNode;
  onRun: () => void; onAutoOn: () => void; onAutoOff: () => void;
  holdAuto?: boolean;   // V1.5.5: false = holding does nothing extra (one item queued): a press runs once, the ring never fills
}

const near = (r: DOMRect | null, x: number, y: number, m: number) => !!r && x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m;

export function HoldRun({ disabled, auto, reduce, title, ariaLabel, className = '', children, onRun, onAutoOn, onAutoOff, holdAuto = true }: Props) {
  const ring = useRef<SVGRectElement>(null);
  const s = useRef({ phase: 'idle' as Phase, t0: 0, p: 0, raf: 0, timers: [] as ReturnType<typeof setTimeout>[], key: '', rect: null as DOMRect | null, lastEnd: 0 });
  const cb = useRef({ onRun, onAutoOn, onAutoOff, auto, reduce, holdAuto });
  cb.current = { onRun, onAutoOn, onAutoOff, auto, reduce, holdAuto };

  const paint = (p: number) => {
    s.current.p = p;
    const q = cb.current.reduce ? Math.floor(p * STEPS + 1e-9) / STEPS : p;
    if (ring.current) ring.current.style.strokeDashoffset = String(100 * (1 - q));
  };
  const clear = () => { cancelAnimationFrame(s.current.raf); for (const t of s.current.timers) clearTimeout(t); s.current.timers = []; };
  const later = (ms: number, f: () => void) => { s.current.timers.push(setTimeout(f, ms)); };

  // Animate p from a to b over ms (visual only; the timers decide the phases).
  function tween(a: number, b: number, ms: number, phase: Phase) {
    const t0 = performance.now();
    const tick = (now: number) => {
      if (s.current.phase !== phase) return;
      const k = Math.min(1, (now - t0) / ms);
      paint(a + (b - a) * (phase === 'drain' && !cb.current.reduce ? 1 - (1 - k) * (1 - k) : k));
      if (k < 1) s.current.raf = requestAnimationFrame(tick);
    };
    s.current.raf = requestAnimationFrame(tick);
  }

  function begin() {
    const g = s.current;
    clear(); paint(0);
    g.phase = 'press'; g.t0 = performance.now();
    if (cb.current.auto || !cb.current.holdAuto) return;   // while Auto is on only a click counts (it turns Auto off); with one queued there is no hold
    later(TAP_MS, () => {
      g.phase = 'fill'; tween(0, 1, FILL_MS, 'fill');
      later(FILL_MS, () => { if (g.phase === 'fill') { g.phase = 'full'; cancelAnimationFrame(g.raf); paint(1); } });
    });
  }

  function drain() {
    const g = s.current, from = g.p;
    clear();
    if (cb.current.reduce || from <= 0) { g.phase = 'idle'; paint(0); return; }
    g.phase = 'drain'; tween(from, 0, DRAIN_MS * from, 'drain');
    later(DRAIN_MS * from + 20, () => { if (g.phase === 'drain') { g.phase = 'idle'; paint(0); } });
  }

  // fire: the press ended where it counts (on the button for a click, near it for a full hold).
  function end(fire: boolean) {
    const g = s.current, ph = g.phase, dt = performance.now() - g.t0;
    if (ph === 'idle' || ph === 'drain') return;
    g.lastEnd = performance.now(); g.key = '';
    const plain = !cb.current.auto && !cb.current.holdAuto;   // V1.5.5: any press on a one-item queue is one click
    if (fire && ph === 'press' && (dt < TAP_MS || plain)) { clear(); g.phase = 'idle'; paint(0); (cb.current.auto ? cb.current.onAutoOff : cb.current.onRun)(); return; }
    // The count is re-checked on release: a run that dropped to one item runs once and never starts Auto.
    if (fire && ph === 'full') { clear(); g.phase = 'idle'; paint(0); (cb.current.holdAuto ? cb.current.onAutoOn : cb.current.onRun)(); return; }
    if (plain && ph === 'fill') { clear(); g.phase = 'idle'; paint(0); return; }
    if (ph === 'press') { clear(); g.phase = 'idle'; paint(0); return; }
    drain();
  }

  useEffect(() => { if (disabled) end(false); }, [disabled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clear(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0) || s.current.phase !== 'idle' && s.current.phase !== 'drain') return;
    s.current.rect = e.currentTarget.getBoundingClientRect();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer: no capture */ }
    begin();
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const ph = s.current.phase;
    if ((ph === 'press' || ph === 'fill' || ph === 'full') && !near(s.current.rect, e.clientX, e.clientY, OFF_PX)) end(false);
  };
  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const r = s.current.rect;
    end(s.current.phase === 'press' ? near(r, e.clientX, e.clientY, 0) : near(r, e.clientX, e.clientY, OFF_PX));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (e.repeat || disabled || s.current.phase !== 'idle' && s.current.phase !== 'drain') return;
    s.current.key = e.key; begin();
  };
  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== s.current.key) return;
    e.preventDefault(); end(true);
  };
  // A click with no pointer or key gesture behind it (screen readers) counts as a short click.
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (e.detail !== 0 || disabled || s.current.phase !== 'idle' || performance.now() - s.current.lastEnd < 600) return;
    (cb.current.auto ? cb.current.onAutoOff : cb.current.onRun)();
  };

  return (
    <Button variant="primary" className={`hold-run${reduce ? ' hold-reduce' : ''} ${className}`} disabled={disabled} title={title} aria-label={ariaLabel}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => end(false)}
      onKeyDown={onKeyDown} onKeyUp={onKeyUp} onBlur={() => end(false)} onClick={onClick} onContextMenu={(e) => e.preventDefault()}>
      <svg className="hold-ring" aria-hidden="true"><rect ref={ring} className="hold-fill" pathLength={100} /></svg>
      {auto && <svg className="hold-ring hold-spin" aria-hidden="true"><rect pathLength={100} /></svg>}
      {children}
      {auto && <span className="hold-tag">Auto</span>}
    </Button>
  );
}
