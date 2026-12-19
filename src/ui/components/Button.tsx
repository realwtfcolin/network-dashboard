import { motion, type HTMLMotionProps } from 'motion/react';
import { springs } from '../tokens';

type ButtonProps = HTMLMotionProps<'button'> & { variant?: 'default' | 'primary' };

export function Button({ variant = 'default', className = '', disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <motion.button
      type={type}
      disabled={disabled}
      className={`btn ${variant === 'primary' ? 'btn-primary' : ''} ${className}`}
      whileHover={disabled ? undefined : { y: -2 }}
      whileTap={disabled ? undefined : { y: 0, scale: 0.97 }}
      transition={springs.lift}
      {...rest}
    />
  );
}
