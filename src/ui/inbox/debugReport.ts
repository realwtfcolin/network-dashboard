// V1.6.5: the latest debugging run as one quiet Report message (never waiting on Colin). One shared copy for the Inbox and the Debugger card.
import { useEffect, useSyncExternalStore } from 'react';
import { api, type RunLogEntry } from '../api';
import { onVaultChange } from '../graph/useLive';
import { DEBUG_ROLE, GT } from '../projects/taskRole';
import { DEBUGGER_COLOR } from '../tokens';
import { Message, type InboxItem } from './inboxModel';

let run: RunLogEntry | null = null;
let asked = false;
const subs = new Set<() => void>();
export async function reloadDebugRun(): Promise<void> {
  asked = true;
  const l = await Promise.resolve(api.runLogList(GT)).catch(() => null);
  const next = l && l.ok ? l.all.find((e) => e.role === DEBUG_ROLE) || null : null;
  if (JSON.stringify(next) === JSON.stringify(run)) return;
  run = next;
  subs.forEach((f) => f());
}
export function useDebugRun(): RunLogEntry | null {
  const r = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => run);
  useEffect(() => { if (!asked) void reloadDebugRun(); return onVaultChange(() => { void reloadDebugRun(); }, reloadDebugRun); }, []);
  return r;
}

export const debugKey = (e: RunLogEntry) => `d|${e.stamp}|${e.file}`;
export function debugItems(e: RunLogEntry | null): InboxItem[] {
  if (!e) return [];
  const mail = Message.fromDebugRun(e);
  return [{
    key: debugKey(e), label: 'Report', sender: mail.from, project: '', color: DEBUGGER_COLOR.base,
    subject: mail.title, snippet: Message.plain(e.summary), mail, time: Date.parse(e.stamp.replace(' ', 'T')) || 0, error: false, decide: false, command: '',
  }];
}
