import { useId, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { springs } from '../tokens';

export interface SegOption<T extends string> { value: T; label: ReactNode; title?: string }

interface SegmentedProps<T extends string> {
  options: SegOption<T>[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel?: string;
  disabled?: boolean;
}

/** Segmented control with a sliding pill (the mockup's priority and range controls). */
export function Segmented<T extends string>({ options, value, onChange, ariaLabel, disabled }: SegmentedProps<T>) {
  const id = useId();
  return (
    <div className="seg" role="radiogroup" aria-label={ariaLabel}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            disabled={disabled}
            className={on ? 'on' : ''}
            onClick={() => !on && onChange(o.value)}
          >
            {on && <motion.span layoutId={`seg-${id}`} className="seg-pill" transition={springs.slide} />}
            <span className="relative z-[1]">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
