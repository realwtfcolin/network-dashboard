import { useId, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { springs } from '../tokens';
import { play } from '../sound';

export interface SegOption<T extends string> { value: T; label: ReactNode; title?: string; ariaLabel?: string; className?: string }

interface SegmentedProps<T extends string> {
  options: SegOption<T>[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel?: string;
  disabled?: boolean;
  /** A second, softer box on the option a running Auto is using right now; it glides to the next one when that changes. */
  live?: T | null;
  /** Tooltip of the live option, for example "Auto is using Medium for the Builder step". */
  liveTitle?: string;
}

/** Segmented control with a sliding pill (the mockup's priority and range controls). */
export function Segmented<T extends string>({ options, value, onChange, ariaLabel, disabled, live, liveTitle }: SegmentedProps<T>) {
  const id = useId();
  return (
    <div className="seg" role="radiogroup" aria-label={ariaLabel} onKeyDown={(e) => {
      // Arrow keys move focus between the options (V1.5.1-3).
      const k = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!k) return;
      const bs = Array.from(e.currentTarget.querySelectorAll('button:not(:disabled)')) as HTMLButtonElement[];
      const i = bs.indexOf(document.activeElement as HTMLButtonElement);
      if (i < 0 || !bs.length) return;
      e.preventDefault();
      bs[(i + k + bs.length) % bs.length].focus();
    }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={live === o.value && liveTitle ? liveTitle : o.title}
            aria-label={o.ariaLabel}
            aria-pressed={on}
            disabled={disabled}
            className={[on ? 'on' : '', o.className ?? ''].filter(Boolean).join(' ')}
            data-sound="none"
            onClick={() => { if (!on) { play('toggle-on'); onChange(o.value); } }}
          >
            {on && <motion.span layoutId={`seg-${id}`} className="seg-pill" transition={springs.slide} />}
            {live === o.value && !on && <motion.span layoutId={`seg-live-${id}`} className="seg-pill seg-live" transition={springs.slide}><i className="seg-livedot" /></motion.span>}
            {live === o.value && on && <i className="seg-livedot" />}
            <span className="relative z-[1]">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
