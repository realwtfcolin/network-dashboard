import { motion, type HTMLMotionProps } from 'motion/react';
import { springs } from '../tokens';

type GlassProps = HTMLMotionProps<'div'> & {
  /** Lift a little on hover (cards). */
  lift?: boolean;
  /** Optional fill, e.g. a project tint from projectColor(). */
  tint?: string;
};

export function Glass({ lift, tint, className = '', style, ...rest }: GlassProps) {
  return (
    <motion.div
      className={`glass ${lift ? 'glass-lift' : ''} ${className}`}
      style={tint ? { ...style, background: tint } : style}
      whileHover={lift ? { y: -3 } : undefined}
      transition={springs.lift}
      {...rest}
    />
  );
}
