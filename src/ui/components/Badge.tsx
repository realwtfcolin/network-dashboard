import { motion } from 'motion/react';
import { springs } from '../tokens';

/** Count badge: hidden at 0, `99+` above 99, pops when the number changes. */
export function Badge({ count, title }: { count: number; title?: string }) {
  if (!Number.isFinite(count) || count <= 0) return null;
  const text = count > 99 ? '99+' : String(Math.round(count));
  return (
    <motion.span key={text} className="badge" title={title} initial={{ scale: 1.35 }} animate={{ scale: 1 }} transition={springs.pop}>
      {text}
    </motion.span>
  );
}
