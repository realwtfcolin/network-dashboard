// V1.3.11: pass / fail / stopped icon for a report (icon only in lists; the words go in the tooltip).
import { Check, Minus, X } from 'lucide-react';
import type { ReportItem } from '../api';

type Kind = 'pass' | 'fail' | 'stop';
const kindOf = (r: Pick<ReportItem, 'ok' | 'problem'>): Kind => (r.ok && !r.problem ? 'pass' : r.problem ? 'fail' : 'stop');
export const resultWord = (r: ReportItem) => ({ pass: 'Passed', fail: 'Failed', stop: 'Stopped' }[kindOf(r)]);

export function ResultIcon({ item, size = 16 }: { item: ReportItem; size?: number }) {
  const k = kindOf(item);
  const color = k === 'pass' ? 'var(--ok)' : k === 'fail' ? 'var(--error)' : 'var(--warn)';
  const Icon = k === 'pass' ? Check : k === 'fail' ? X : Minus;
  return <span className="rp-ico" title={`${resultWord(item)}: ${item.result || 'no result line'}`} style={{ color, display: 'inline-flex' }}><Icon size={size} strokeWidth={2.4} aria-label={resultWord(item)} /></span>;
}
