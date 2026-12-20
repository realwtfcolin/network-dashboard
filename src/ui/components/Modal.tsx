import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { springs } from '../tokens';
import { useMotionPrefs } from '../motionPrefs';
import { play } from '../sound';

/** A screen point a pop-up grows out of and shrinks back into (V1.3.13-3). */
export interface Origin { x: number; y: number }
/** Centre of the element a pop-up was opened from; pass it as `from`. */
export const originOf = (el: Element | null | undefined): Origin | null => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  children?: ReactNode;
  width?: number;
  /** Morph from/to this point (about 400 ms); instant with Reduce motion. */
  from?: Origin | null;
}

/** Glass pop-up: Esc and a click outside close it; springs in (or morphs out of `from`). */
export function Modal({ open, onClose, title, children, width = 400, from }: ModalProps) {
  const close = useRef(onClose);
  close.current = onClose;
  const { reduce } = useMotionPrefs();
  const box = useRef<HTMLDivElement>(null);
  const morph = !!from && !reduce;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey, true);   // capture: still fires although the modal stops the React key event below
    // V1.5.12-5: the page behind does not scroll while open; focus goes back to the opener on close.
    const opener = document.activeElement as HTMLElement | null;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    play('open');   // V1.5.26
    return () => {
      play('close');
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prev;
      if (opener && opener.isConnected) opener.focus();
    };
  }, [open]);
  // Keep Tab inside the pop-up.
  const trap = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key !== 'Tab' || !box.current) return;
    const f = Array.from(box.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'));
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1], at = document.activeElement;
    if (e.shiftKey && (at === first || !box.current.contains(at))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !box.current.contains(at))) { e.preventDefault(); first.focus(); }
  };
  // The box is centred in a fixed full-screen layer, so its layout offset is also its screen offset.
  useLayoutEffect(() => {
    const b = box.current;
    if (open && b && from) b.style.transformOrigin = `${from.x - b.offsetLeft}px ${from.y - b.offsetTop}px`;
  }, [open, from]);
  const t = reduce ? { duration: 0 } : morph ? { duration: 0.4, ease: [0.2, 0.8, 0.2, 1] as [number, number, number, number] } : springs.pop;
  // Rendered through a portal to document.body so no card (overflow, transform) can clip or trap it; clicks and keys
  // are stopped here so they never reach a card that React still sees as the parent.
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-back"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={trap}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={reduce ? { duration: 0 } : morph ? { duration: 0.4 } : undefined}
          onMouseDown={(e) => { if (e.target === e.currentTarget) close.current(); }}
        >
          <motion.div
            ref={box}
            role="dialog"
            aria-modal="true"
            className="glass modal-box"
            style={{ width }}
            initial={{ opacity: 0, scale: morph ? 0.15 : 0.9, y: morph ? 0 : 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: morph ? 0.15 : 0.95, y: morph ? 0 : 8 }}
            transition={t}
          >
            {title && <h2 className="text-[17px] font-semibold">{title}</h2>}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
