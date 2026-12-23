// V1.5.60-3/4/5: one shared copy of `blockers:list` for every place that shows a BlockerRow (Inbox, Debugger card, project
// cards, run dock, Activity). One fetch at a time; `reloadBlockers()` after an action or a vault change refreshes all of them.
import { useEffect, useSyncExternalStore } from 'react';
import { api, isRemote } from '../api';
import { onVaultChange } from '../graph/useLive';

export type BlockerKind = 'pause' | 'stop' | 'failed-build' | 'parked' | 'permission' | 'vault-check';
export interface Blocker {
  step?: string;   // V1.5.111: which Vault check step failed
  id: string; kind: BlockerKind; project: string; slug: string; why: string; reasonText: string; file: string; round: string; since: string;
  resolve: { action: string; file?: string; round?: string; text: string; disabledWhy?: string } | null; fix: string;
  entry?: string; entries?: string[]; allow?: { entry: string; entries?: string[] } | null; allowWhy?: string; sig?: string;   // V1.5.73: a permission item: the one exact entry Allow would add, or why it can not be added here
  safe?: { ok: boolean; commands: string[]; reason: string };   // V1.5.76: Allow also runs these exact commands (five exact shapes only)
  summary?: string; risk?: string; safer?: string;   // V1.5.75: the permission pop-up text
  spent?: boolean;   // V1.5.122: the Debugger already tried: no "Send to Debugger" button
  installs?: import('../api').InstallCmd[];   // exact install commands written for it: each gets an Install button
  needsInstall?: boolean;
  ref?: { date: string; from: string; to: string; type: string; text: string };
}
export interface BlockerLogEntry { at: string; action: 'resolve' | 'debug' | 'dismiss' | 'done' | 'remove'; kind: BlockerKind; project: string; file: string; text: string }
interface State { rows: Blocker[]; log: BlockerLogEntry[]; loaded: boolean }

let state: State = { rows: [], log: [], loaded: false };
let inFlight: Promise<void> | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Fetch the list again (shared by every place). The remote link never sees blockers (local window only). */
export function reloadBlockers(): Promise<void> {
  if (isRemote) return Promise.resolve();
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const r = (await api.blockersList()) as { ok?: boolean; rows?: Blocker[]; log?: BlockerLogEntry[] } | null;
      if (r && r.ok) state = { rows: Array.isArray(r.rows) ? r.rows : [], log: Array.isArray(r.log) ? r.log : [], loaded: true };
    } catch { /* keep the last list */ }
    finally { inFlight = null; emit(); }
  })();
  return inFlight;
}

/** Live blockers; `tick` (any value that changes when the vault reloads) triggers a refresh. */
export function useBlockers(tick?: unknown): State {
  const s = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);
  useEffect(() => { void reloadBlockers(); }, [tick]);
  // V1.5.78: the list re-reads itself whenever the vault files change and on Refresh, so a handled or vanished item is never left clickable
  useEffect(() => onVaultChange(() => { void reloadBlockers(); }, () => reloadBlockers()), []);
  return s;
}

/** Same rule as src/core/blockers.js blockFor: a pause or stop file stops the project; anything else only its own round. */
export const blockFor = (rows: Blocker[], project: string, round?: string): Blocker | null =>
  rows.find((b) => b.project === project && (b.kind === 'pause' || b.kind === 'stop' || (!!round && b.round === round))) || null;

/** The blocker behind an Inbox item: the same handoff line (parked, permission) or the same failed Round Report. */
export function blockerForItem(rows: Blocker[], it: { project: string; handoff?: { date: string; from: string; to: string; text: string }; report?: { project: string; file: string } | null } | null | undefined): Blocker | null {
  if (!it) return null;
  const h = it.handoff;
  if (h) { const b = rows.find((x) => x.ref && x.ref.text === h.text && x.ref.date === h.date && x.ref.from === h.from); if (b) return b; }
  const r = it.report;
  if (r) return rows.find((x) => x.kind === 'failed-build' && x.project === r.project && x.file === r.file) || null;
  return null;
}

/** The run dock's "Go to item": the BlockerRow that shows this id scrolls into view and opens its Details. */
export const OPEN_EVENT = 'nd-open-blocker';
export const openBlocker = (id: string) => window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }));
