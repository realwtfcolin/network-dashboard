import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { noticeSlot } from '../notices/column';
import { AlertTriangle, X } from 'lucide-react';
import { springs } from '../tokens';
import { useMotionPrefs } from '../motionPrefs';
import { fadeMs, INFO_MS, severityOf } from '../notify';

interface ToastProps {
  /** Text to show; null hides the toast. The level (fades or stays) comes from the text, see ../notify.ts. */
  message: string | null;
  /** Called when the message has been taken over (the parent clears it). */
  onDone: () => void;
  ms?: number;
  /** V1.5.158: one button on this (info) message, for example Undo. */
  action?: { label: string; run: () => void };
}

// V1.5.37: the short toast at the bottom center. V1.5.82: two levels. A general (info) toast fades by itself after a few seconds and waits while the mouse is on it;
// an urgent one (needs Colin, failed, refused, error) stays until he closes it and looks different. Urgent ones stack (newest last, at most 4); an info toast never replaces one.
export function Toast({ message, onDone, ms = INFO_MS, action }: ToastProps) {
  const done = useRef(onDone);
  done.current = onDone;
  const { reduce } = useMotionPrefs();
  const [urgent, setUrgent] = useState<{ id: number; text: string }[]>([]);
  const [info, setInfo] = useState<{ text: string; action?: ToastProps['action'] } | null>(null);
  const [hover, setHover] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    if (!message) return;
    if (severityOf(message) === 'urgent') setUrgent((xs) => (xs.some((x) => x.text === message) ? xs : [...xs, { id: ++seq.current, text: message }].slice(-4)));
    else setInfo({ text: message, action });
    done.current();   // taken over: the parent's own timer no longer decides
  }, [message]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = fadeMs('info', ms);
    if (!info || hover || !t) return;
    const timer = setTimeout(() => setInfo(null), t);
    return () => clearTimeout(timer);
  }, [info, hover, ms]);
  const from = { opacity: 0, y: 20 };
  const exit = reduce ? { opacity: 0, transition: { duration: 0 } } : from;
  return (
    <>
      {createPortal(<AnimatePresence initial={false}>
        {urgent.map((u) => (
          <motion.div key={'u' + u.id} role="alert" title={u.text} className="glass toast urgent" initial={reduce ? false : from} animate={{ opacity: 1, y: 0 }} exit={exit} transition={springs.pop}>
            <AlertTriangle size={15} strokeWidth={2} aria-hidden="true" />
            <span className="toast-tx">{u.text}</span>
            <button type="button" className="toast-x" aria-label="Close this notification" onClick={() => setUrgent((xs) => xs.filter((x) => x.id !== u.id))}><X size={14} aria-hidden="true" /></button>
          </motion.div>
        ))}
      </AnimatePresence>, noticeSlot('stay'))}
      {createPortal(<AnimatePresence initial={false}>
        {info && (
          <motion.div key={'i' + info.text} role="status" title={info.text} className="glass toast" initial={reduce ? false : from} animate={{ opacity: 1, y: 0 }} exit={exit} transition={springs.pop}
            onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
            <span className="toast-tx">{info.text}</span>
            {info.action && <button type="button" className="toast-act" onClick={() => { info.action?.run(); setHover(false); }}>{info.action.label}</button>}
            <button type="button" className="toast-x" aria-label="Close this notification" onClick={() => setInfo(null)}><X size={14} aria-hidden="true" /></button>
          </motion.div>
        )}
      </AnimatePresence>, noticeSlot('temp'))}
    </>
  );
}
