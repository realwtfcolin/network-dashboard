import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { springs } from '../tokens';
import { useMotionPrefs } from '../motionPrefs';
import { InSlot, useHasSlot } from '../notices/slot';

interface ToastProps {
  /** Text to show; null hides the toast. */
  message: string | null;
  /** Called when the toast has been shown long enough. */
  onDone: () => void;
  ms?: number;
}

// V1.5.24: the short toast shows in the top-bar slot (portal); with no slot it keeps the old bottom-center place.
export function Toast({ message, onDone, ms = 2600 }: ToastProps) {
  const done = useRef(onDone);
  done.current = onDone;
  const slot = useHasSlot();
  const { reduce } = useMotionPrefs();
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => done.current(), ms);
    return () => clearTimeout(t);
  }, [message, ms]);
  const from = slot ? { opacity: 0, y: -14 } : { opacity: 0, x: '-50%', y: 20 };
  const at = slot ? { opacity: 1, y: 0 } : { opacity: 1, x: '-50%', y: 0 };
  return (
    <InSlot>
      <AnimatePresence>
        {message && (
          <motion.div
            key={message}
            role="status"
            title={message}
            className={slot ? 'glass toast-slot' : 'glass toast'}
            initial={reduce ? false : from}
            animate={at}
            exit={reduce ? { opacity: 0, transition: { duration: 0 } } : from}
            transition={springs.pop}
          >
            {message}
          </motion.div>
        )}
      </AnimatePresence>
    </InSlot>
  );
}
