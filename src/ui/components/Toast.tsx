import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { springs } from '../tokens';
import { useMotionPrefs } from '../motionPrefs';

interface ToastProps {
  /** Text to show; null hides the toast. */
  message: string | null;
  /** Called when the toast has been shown long enough. */
  onDone: () => void;
  ms?: number;
}

// V1.5.37: the short toast is back at the bottom center (undoes the V1.5.24 top-bar slot).
export function Toast({ message, onDone, ms = 2600 }: ToastProps) {
  const done = useRef(onDone);
  done.current = onDone;
  const { reduce } = useMotionPrefs();
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => done.current(), ms);
    return () => clearTimeout(t);
  }, [message, ms]);
  const from = { opacity: 0, x: '-50%', y: 20 };
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          key={message}
          role="status"
          title={message}
          className="glass toast"
          initial={reduce ? false : from}
          animate={{ opacity: 1, x: '-50%', y: 0 }}
          exit={reduce ? { opacity: 0, transition: { duration: 0 } } : from}
          transition={springs.pop}
        >
          {message}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
