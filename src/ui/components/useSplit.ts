// V1.5.47: a draggable two-column split. The share of the second column is saved in localStorage (read and written in try/catch).
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

const read = (key: string, def: number, lo: number, hi: number) => {
  try { const v = parseFloat(window.localStorage.getItem(key) || ''); if (isFinite(v)) return Math.min(hi, Math.max(lo, v)); } catch { /* storage blocked */ }
  return def;
};

/** `frac` is the share (lo..hi) of the container taken by the second column; `grip` goes on the divider element.
 *  `defer` (V1.5.154-2): only the divider moves while dragging and the columns resize on release, for heavy content
 *  such as a canvas. `minFirst` is the first column's smallest width in px (match its CSS min-width). */
export function useSplit(key: string, def: number, lo = 0.2, hi = 0.8, { defer = false, minFirst = 0 } = {}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [frac, setFrac] = useState(() => read(key, def, lo, hi));
  const drag = useRef(false);
  const held = useRef<{ left: number; next: number | null }>({ left: 0, next: null });
  useEffect(() => { try { window.localStorage.setItem(key, String(frac)); } catch { /* storage blocked */ } }, [key, frac]);
  const limit = useCallback((f: number) => {
    const w = box.current?.getBoundingClientRect().width || 0;
    return Math.max(lo, Math.min(hi, w > 0 ? 1 - minFirst / w : hi, f));
  }, [lo, hi, minFirst]);
  const onDown = useCallback((e: PointerEvent<HTMLElement>) => {
    drag.current = true; held.current = { left: e.currentTarget.getBoundingClientRect().left, next: null };
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);
  const onMove = useCallback((e: PointerEvent<HTMLElement>) => {
    if (!drag.current || !box.current) return;
    const r = box.current.getBoundingClientRect();
    if (r.width <= 0) return;
    const f = limit(1 - (e.clientX - r.left) / r.width);
    if (!defer) { setFrac(f); return; }
    held.current.next = f;
    e.currentTarget.style.transform = `translateX(${r.left + (1 - f) * r.width - held.current.left}px)`;
  }, [limit, defer]);
  const onUp = useCallback((e: PointerEvent<HTMLElement>) => {
    drag.current = false; e.currentTarget.style.transform = '';
    if (held.current.next != null) { setFrac(held.current.next); held.current.next = null; }
  }, []);
  const onKey = useCallback((e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'ArrowLeft') setFrac((f) => limit(f + 0.02));
    else if (e.key === 'ArrowRight') setFrac((f) => limit(f - 0.02));
    else if (e.key === 'Home') setFrac(def);
    else return;
    e.preventDefault();
  }, [limit, def]);
  const grip = { role: 'separator' as const, 'aria-orientation': 'vertical' as const, tabIndex: 0, title: 'Drag to resize (double-click resets)',
    onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp, onKeyDown: onKey, onDoubleClick: () => setFrac(def) };
  return { box, frac, grip };
}
