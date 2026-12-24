// V1.5.84: a small right-click menu (portal, at the pointer, kept on screen). Closes on a click elsewhere, Escape, scroll or resize. Arrow keys move, Enter runs.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem { label: string; onClick?: () => void; disabled?: boolean; danger?: boolean; sep?: boolean; head?: boolean; checked?: boolean }

export function ContextMenu({ x, y, above, items, onClose }: { x: number; y: number; above?: boolean; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [cur, setCur] = useState(-1);
  const act = items.map((it, i) => (it.sep || it.head || it.disabled ? -1 : i)).filter((i) => i >= 0);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(above ? y - r.height : y, window.innerHeight - r.height - 8)) });
  }, [x, y, above, items.length]);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const at = act.indexOf(cur), n = act.length; if (n) setCur(act[e.key === 'ArrowDown' ? (at + 1) % n : at <= 0 ? n - 1 : at - 1]); }
      else if (e.key === 'Enter' && cur >= 0) { e.preventDefault(); const it = items[cur]; onClose(); it.onClick?.(); }
    };
    const scroll = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };   // a long menu scrolls itself
    window.addEventListener('mousedown', down, true); window.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose); window.addEventListener('resize', onClose); window.addEventListener('scroll', scroll, true);
    return () => { window.removeEventListener('mousedown', down, true); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', onClose); window.removeEventListener('resize', onClose); window.removeEventListener('scroll', scroll, true); };
  });
  return createPortal(
    <div ref={ref} className="ctx glass" role="menu" style={{ left: pos.left, top: pos.top }} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) => it.sep ? <hr key={i} className="ctx-sep" /> : it.head ? <div key={i} className="ctx-head">{it.label}</div> : (
        <button key={i} type="button" role="menuitem" aria-current={it.checked || undefined} className={`ctx-it${it.danger ? ' danger' : ''}${cur === i ? ' cur' : ''}`} disabled={it.disabled} onMouseEnter={() => setCur(i)}
          onClick={() => { onClose(); it.onClick?.(); }}>{it.label}{it.checked ? ' ✓' : ''}</button>
      ))}
    </div>, document.body);
}
