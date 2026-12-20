// V1.5.28-3: the quiet `Checklist` line on a project card. Open needs-Colin follow-ups that are not decisions
// (ui:build, screenshots, finished-run checks) show here, never in the Inbox or the sidebar count.
import { OwnerInbox } from '../core';
import type { HandoffLine } from '../api';

export function ChecksLine({ handoffs, name }: { handoffs: readonly unknown[] | undefined; name: string }) {
  const list = OwnerInbox.checksFor<HandoffLine>((handoffs || []) as HandoffLine[], name);
  const tip = list.length ? list.map((x) => `${x.date} ${x.from}: ${x.summary || x.text}`).join('\n') : 'Nothing waiting on you';
  return (
    <div className="muted pcard-line" title={tip}>
      Checklist: {list.length ? `${list.length} needs checks` : '—'}
    </div>
  );
}
