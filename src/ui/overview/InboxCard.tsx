// V1.5.34: the Overview's inbox block is now a compact card "Inbox: N need you" that opens the Inbox tab.
import { ChevronRight, Inbox } from 'lucide-react';
import { goTo } from '../nav';

export function InboxCard({ total, unread }: { total: number; unread: number }) {
  const words = total ? `Inbox: ${total} need${total === 1 ? 's' : ''} you` : 'Inbox: all clear';
  return (
    <button type="button" className="glass ov-frame ov-inbox ov-inbox-card" aria-label={`${words}. Open the Inbox`} onClick={() => goTo('Inbox')}>
      <Inbox size={20} aria-hidden="true" />
      <span className="ov-ic-text"><b>{words}</b>{unread > 0 && <span className="ov-ic-sub">{unread} unread</span>}{!total && <span className="ov-ic-sub">Nothing needs you right now.</span>}</span>
      <ChevronRight size={18} aria-hidden="true" />
    </button>
  );
}
