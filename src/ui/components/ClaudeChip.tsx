// V1.3.19: the top-bar Claude presence chip, live. Orange (the Assistant's color) and pulsing while a run is active,
// grey "Claude idle" otherwise. Follows run events and the lock files (src/ui/runprogress.ts).
import { Chip } from './Chip';
import { PHASE_LABELS, estimate, useActivity } from '../runprogress';
import './runmeter.css';

export function ClaudeChip() {
  const { running, progress } = useActivity();
  if (!running.length) {
    return <Chip title="Nothing is running. This turns orange while Claude works on a round or task."><i className="chip-dot" style={{ background: 'var(--faint)' }} />Claude idle</Chip>;
  }
  const first = progress.get(running[0]);
  const phase = first && first.seen.length ? PHASE_LABELS[estimate(first, null, Date.now()).phase] : '';
  const label = running.length > 1 ? `Claude is working · ${running.length} projects` : `Claude is working · ${running[0]}${phase ? ' · ' + phase : ''}`;
  return <Chip className="claude-live is-working" title={`Running now: ${running.join(', ')}`}><i className="chip-dot claude-dot" />{label}</Chip>;
}
