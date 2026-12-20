// V1.5.31-1: effort shown as bolts in parentheses, never as a word: Low (⚡), Medium (⚡⚡), High (⚡⚡⚡). The word lives in the tooltip and aria-label.
import { Zap } from 'lucide-react';
import liveMod from '../../core/livelevel.js';

export function Bolts({ level, color }: { level?: string | null; color?: string }) {
  const n = liveMod.boltsOf(level);
  const word = n ? ['Low', 'Medium', 'High'][n - 1] : 'Unknown';
  return (
    <span className="bolts" role="img" aria-label={`${word} effort`} title={`${word} effort`} style={{ color, whiteSpace: 'nowrap' }}>
      (
      {n ? [1, 2, 3].map((i) => (i <= n ? <Zap key={i} size={12} fill="currentColor" style={{ verticalAlign: '-1px' }} /> : null)) : '–'}
      )
    </span>
  );
}
