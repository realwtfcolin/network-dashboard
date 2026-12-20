// V1.5.47: a draggable two-column split. The share of the second column is saved in localStorage (read and written in try/catch).
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

const read = (key: string, def: number, lo: number, hi: number) => {
  try { const v = parseFloat(window.localStorage.getItem(key) || ''); if (isFinite(v)) return Math.min(hi, Math.max(lo, v)); } catch { /* storage blocked */ }
  return def;
};

/** `frac` is the share (lo..hi) of the container taken by the second column; `grip` goes on the divider element. */
export function useSplit(key: string, def: number, lo = 0.2, hi = 0.8) {
  const box = useRef<HTMLDivElement | null>(null);
  const [frac, setFrac] = useState(() => read(key, def, lo, hi));
  const drag = useRef(false);
  useEffect(() => { try { window.localStorage.setItem(key, String(frac)); } catch { /* storage blocked */ } }, [key, frac]);
  const onDown = useCallback((e: PointerEvent<HTMLElement>) => { drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); }, []);
  const onMove = useCallback((e: PointerEvent<HTMLElement>) => {
    if (!drag.current || !box.current) return;
    const r = box.current.getBoundingClientRect();
    if (r.width > 0) setFrac(Math.min(hi, Math.max(lo, 1 - (e.clientX - r.left) / r.width)));
  }, [lo, hi]);
  const onUp = useCallback(() => { drag.current = false; }, []);
  const onKey = useCallback((e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'ArrowLeft') setFrac((f) => Math.min(hi, f + 0.02));
    else if (e.key === 'ArrowRight') setFrac((f) => Math.max(lo, f - 0.02));
    else if (e.key === 'Home') setFrac(def);
    else return;
    e.preventDefault();
  }, [lo, hi, def]);
  const grip = { role: 'separator' as const, 'aria-orientation': 'vertical' as const, tabIndex: 0, title: 'Drag to resize (double-click resets)',
    onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp, onKeyDown: onKey, onDoubleClick: () => setFrac(def) };
  return { box, frac, grip };
}
