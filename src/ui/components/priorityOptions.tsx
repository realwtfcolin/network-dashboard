// V1.5.1: the Priority options as icons: Auto = a circle (spins while a run is going on Auto), Low/Medium/High = 1/2/3 bolts.
// Shared by the Projects dock and the Graph dock. No visible words; title and aria-label carry the word.
import { Zap } from 'lucide-react';
import type { SegOption } from './Segmented';

export type Lv = 'low' | 'medium' | 'high' | 'auto';
export const LV_LABEL: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High', auto: 'Auto' };
const BOLTS: Record<string, number> = { low: 1, medium: 2, high: 3 };

export function priorityOptions(running: boolean, current: string, suggested: string | undefined, reduce: boolean, color?: string): SegOption<Lv>[] {
  return (['auto', 'low', 'medium', 'high'] as Lv[]).map((v) => {
    let text = LV_LABEL[v];
    if (running) text += ' (locked until this run finishes)';
    else if (suggested === v) text += ' (suggested for this round)';
    const label = v === 'auto'
      ? (
        <span className={`pri-super${running && current === 'auto' && !reduce ? ' live' : ''}`} aria-hidden style={{ color }}>
          <i className="pri-spark s1" /><i className="pri-spark s2" /><i className="pri-spark s3" />
          <Zap size={20} fill="currentColor" className="pri-core" />
        </span>
      )
      : <span className="pri-bolts" aria-hidden>{[1, 2, 3].map((i) => (i <= BOLTS[v] ? <Zap key={i} size={14} fill="currentColor" style={{ color }} /> : null))}</span>;
    return { value: v, label, title: text, ariaLabel: text, className: v === 'auto' ? 'pri-auto' : undefined };
  });
}
