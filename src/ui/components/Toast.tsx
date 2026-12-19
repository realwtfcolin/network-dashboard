import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { springs } from '../tokens';

interface ToastProps {
  /** Text to show; null hides the toast. */
  message: string | null;
  /** Called when the toast has been shown long enough. */
  onDone: () => void;
  ms?: number;
}

export function Toast({ message, onDone, ms = 2600 }: ToastProps) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => done.current(), ms);
    return () => clearTimeout(t);
  }, [message, ms]);
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          key={message}
          role="status"
          className="glass toast"
          initial={{ opacity: 0, x: '-50%', y: 20 }}
          animate={{ opacity: 1, x: '-50%', y: 0 }}
          exit={{ opacity: 0, x: '-50%', y: 20 }}
          transition={springs.pop}
        >
          {message}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
