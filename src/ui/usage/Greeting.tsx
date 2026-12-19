// V1.3.2-7: dynamic greeting (mockup `hello()`). The words of the first line ease in; the second line follows what is
// happening, in this order: usage at or above 90% (rounds paused, reset time), things that need Colin (none yet: the
// inbox comes next round), the current step from Right now, then the usage level (high at 80%). It fades on change;
// Reduce motion skips the animation.
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

interface Props { five: number | null; resetIn: string | null; needs: { count: number; first: string }; step: string | null; reduce: boolean }

export function greetingLine({ five, resetIn, needs, step }: Omit<Props, 'reduce'>): { main: string; rest: string } {
  const f = five == null ? null : Math.round(five);
  if (f != null && f >= 90) return { main: `Usage is at ${f}%. Rounds are paused until the window resets${resetIn ? ' in ' + resetIn : ''}.`, rest: '' };
  const k = needs.count;
  const main = k ? `${k} thing${k > 1 ? 's' : ''} need${k > 1 ? '' : 's'} you: ${needs.first}.` : 'Nothing needs you right now.';
  const rest: string[] = [];
  if (step) rest.push(/[.!?]$/.test(step) ? step : step + '.');
  rest.push(f == null ? 'No usage reading yet.' : f >= 80 ? `Usage is high at ${f}% of the 5-hour window.` : `Usage is at ${f}% of the 5-hour window.`);
  return { main, rest: rest.join(' ') };
}

export function Greeting(p: Props) {
  const [hello] = useState(() => {
    const h = new Date().getHours();
    return `${h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}, Colin.`;
  });
  const { main, rest } = greetingLine(p);
  return (
    <div className="ov-hello">
      <h1>
        {hello.split(' ').map((w, i) => (
          <motion.span key={i} initial={p.reduce ? false : { opacity: 0, y: 14, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            transition={{ duration: 0.7, delay: i * 0.11, ease: [0.2, 0.9, 0.25, 1] }}>{w}</motion.span>
        ))}
      </h1>
      <AnimatePresence mode="wait" initial={false}>
        <motion.p key={main + '|' + rest} aria-live="polite"
          initial={p.reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={p.reduce ? { opacity: 1, transition: { duration: 0 } } : { opacity: 0, y: -4 }}
          transition={{ duration: 0.48, ease: [0.2, 0.9, 0.25, 1] }}>
          <b>{main}</b> {rest}
        </motion.p>
      </AnimatePresence>
    </div>
  );
}
