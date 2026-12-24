// V1.5.115: 5-hour window reports as Inbox items. A report is read and dismissed, never a decision.
import type { WindowReport } from '../api';
import { NEUTRAL_COLOR } from '../tokens';
import { Message, type InboxItem } from './inboxModel';

const clock = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export const reportItems = (reports: WindowReport[]): InboxItem[] => reports.map((r) => {
  const mail = Message.fromUsage(`5-hour window ${clock(r.start)} to ${clock(r.end)}: ${r.used}% used`, r.summary);
  return {
    key: `w|${r.id}`, label: 'Report', sender: mail.from, project: '', color: NEUTRAL_COLOR.base,
    subject: mail.title, snippet: r.summary.replace(/\n/g, ' '), mail, time: r.end, error: false, decide: false, command: '', usage: r,
  };
});
