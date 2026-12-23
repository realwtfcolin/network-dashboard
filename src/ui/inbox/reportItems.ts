// V1.5.115: 5-hour window reports as Inbox items. A report is read and dismissed, never a decision.
import type { WindowReport } from '../api';
import { NEUTRAL_COLOR } from '../tokens';
import type { InboxItem } from './inboxModel';

const clock = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

export const reportItems = (reports: WindowReport[]): InboxItem[] => reports.map((r) => ({
  key: `w|${r.id}`, label: 'Report', sender: 'Usage', project: '', color: NEUTRAL_COLOR.base,
  subject: `5-hour window ${clock(r.start)} to ${clock(r.end)}: ${r.used}% used`, snippet: r.summary.replace(/\n/g, ' '),
  happened: r.summary, need: '', details: '', time: r.end, error: false, decide: false, command: '', usage: r,
}));
