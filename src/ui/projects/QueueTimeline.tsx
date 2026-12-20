// V1.5.12-6: the Open queue pop-up body: a header (project, current round, counts) and a scrolling timeline of what runs next.
// Read-only: it never changes CURRENT ROUND. Status chips carry an icon and a word, so they read without colour.
import { ArrowRight, Clock, Hand, Minus, Pause, type LucideProps } from 'lucide-react';
import type { ComponentType } from 'react';
import type { QueueInfo, QueueRow, QueueStatus } from '../api';

const STATUS: Record<QueueStatus, { label: string; Icon: ComponentType<LucideProps> }> = {
  queued: { label: 'Queued', Icon: Clock },
  next: { label: 'Next', Icon: ArrowRight },
  later: { label: 'Later', Icon: Minus },
  parked: { label: 'Parked', Icon: Pause },
  'needs-colin': { label: 'Needs Colin', Icon: Hand },
};

export function QueueTimeline({ name, color, info, rows }: { name: string; color: string; info: QueueInfo; rows: QueueRow[] }) {
  const openItems = rows.reduce((n, r) => n + r.open, 0);
  return (
    <div className="qt" style={{ ['--c' as string]: color }}>
      <div className="qt-head">
        <b>{name}</b>
        <span>Current round: {info.current === 'none' ? 'none' : info.current}</span>
        <span>{rows.length} open round{rows.length === 1 ? '' : 's'} · {openItems} open item{openItems === 1 ? '' : 's'}</span>
      </div>
      <ol className="qt-line" aria-label="Rounds in the order the runner takes them">
        {rows.map((r) => {
          const st = STATUS[r.status || (r.id === info.current ? 'queued' : 'later')];
          const total = r.itemsTotal ?? r.open;
          return (
            <li key={r.id} className={`qt-item st-${r.status || 'later'}`}>
              <span className="qt-dot" aria-hidden><st.Icon size={12} /></span>
              <div className="qt-body">
                <div className="qt-top">
                  <b>{r.id}</b>
                  <span className="qt-title">{r.title || 'Untitled round'}</span>
                  <span className="qt-chip"><st.Icon size={12} aria-hidden />{st.label}</span>
                </div>
                {r.summary && <div className="qt-sum">{r.summary}</div>}
                <div className="qt-meta">
                  {r.priority && <span>Priority {r.priority}</span>}
                  <span>{r.open} open of {total} item{total === 1 ? '' : 's'}</span>
                </div>
              </div>
            </li>
          );
        })}
        {!rows.length && <li className="qt-empty">Nothing waiting.</li>}
      </ol>
    </div>
  );
}
