// V1.3.15: the Admin console's memory. One stream of every run's output (`run:line` and `run:exit`), last 2000 lines,
// kept for the whole window session (it starts listening when the Admin view is first imported, not when it is opened).
import { useSyncExternalStore } from 'react';
import { onRunExitEvent, onRunLineEvent } from '../graph/useLive';

export interface ConsoleLine { id: number; t: number; project: string; text: string; tone: '' | 'bad' | 'warn' | 'ok' }
export const MAX_LINES = 2000;

let lines: ConsoleLine[] = [];
let nextId = 0;
const subs = new Set<() => void>();
let pending = false;
function emit() {
  if (pending) return;
  pending = true;   // batch bursts of lines into one render
  setTimeout(() => { pending = false; subs.forEach((f) => f()); }, 80);
}

/** Same word rules as the old console: FAILED/error lines red, WARN/parked lines amber. */
export function toneOf(text: string): ConsoleLine['tone'] {
  if (/\b(FAILED|ERROR)\b|\bfailed to\b/i.test(text)) return 'bad';
  if (/\bWARN(ING)?\b|^(Parked|Left): /i.test(text)) return 'warn';
  if (/^(OK|Done)\b/.test(text)) return 'ok';
  return '';
}

function add(project: string, text: string) {
  lines = [...lines, { id: ++nextId, t: Date.now(), project, text, tone: toneOf(text) }];
  if (lines.length > MAX_LINES) lines = lines.slice(lines.length - MAX_LINES);
  emit();
}

let started = false;
export function startConsoleStore() {
  if (started) return;
  started = true;
  onRunLineEvent((m) => { const t = String(m.line ?? ''); if (t) add(m.project || '', t); });
  onRunExitEvent((r) => {
    const name = String(r.project || '');
    add(name, r.error ? `Failed to run: ${String(r.error)}` : r.stopped ? 'Run stopped (forced).' : r.code === 0 ? 'Run finished OK.' : r.code === 4 ? 'Stopped by you at a safe point.' : `Run ended (exit ${String(r.code)}).`);
  });
}

export const clearConsole = () => { lines = []; emit(); };
export const getLines = () => lines;
export function useConsoleLines(): ConsoleLine[] {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, getLines);
}
