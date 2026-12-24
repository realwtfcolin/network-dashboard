// V1.5.15: Auto run for the General tasks in the new UI. A module-level singleton (not component state), so switching
// between the Graph and Projects views never kills the loop. It repeats the existing one-task run (run:start with
// project 'General tasks', no untilDone) and decides after each task with the pure rules in src/core/gtauto.js
// (no tasks left, task cap, usage line, Stop). Same as src/renderer/gtautoui.js. V1.5.62 failures never repeat: exit 3 = the
// task failed, was parked and went to the Debugger once, so the loop goes on; any other bad ending (exit 1: Claude Code could
// not run, or the task could not be parked) left it in the queue, so the loop stops instead of taking the same task again.
import { useSyncExternalStore } from 'react';
import { api } from '../api';
import { onRunExitEvent, onRunLineEvent } from '../graph/useLive';
import gtAutoMod from '../../core/gtauto.js';
import { queueRole, QSlots } from '../projects/taskRole';

export const GT_NAME = 'General tasks';
// The run script prints one of these when the 5-hour usage rule stops it (the limit itself, MAX_FIVE, lives in the run script).
// V1.5.62: "Claude Code could not run" (account limit, sign-in, network) halts the loop the same way; nothing was parked for it.
const USAGE = /Run until done (stopped: 5-hour usage|ask: needs you: log a usage reading)|Claude Code could not run/i;

interface GtState { total: number; cap: number; runs: number; fails: number; done: number; parked: string[]; failed: string[]; halt: string }
export interface GtAutoApi {
  DEFAULT_MAX: number;
  queuedFor(t: unknown): number;
  debugWaiting(rows: { state: string }[] | undefined): number;
  start(waiting: number, max?: number): GtState;
  next(st: GtState, live: number): boolean;
  after(st: GtState, r: Record<string, unknown>): GtState;
  progress(st: GtState): string;
  capLine(st: GtState, live: number): string;
  endLine(st: GtState): string;
  needsYou(st: GtState): boolean;
  summaryState(st: GtState): unknown;
}
export const GtAuto = gtAutoMod as unknown as GtAutoApi;

// V1.5.136-1: one loop per queue, keyed by role ('' = General tasks); `runs` holds the progress text of each loop that is on.
interface Snap { active: boolean; runs: Record<string, string> }
interface Loop { st: GtState | null; halted: boolean; usageHit: string }
const loops = new Map<string, Loop>();
let snap: Snap = { active: false, runs: {} };
const subs = new Set<() => void>();
const publish = () => {
  snap = { active: loops.size > 0, runs: Object.fromEntries([...loops].map(([r, l]) => [r, (l.st && GtAuto.progress(l.st)) || 'starting'])) };
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const taskAutoActive = () => loops.size > 0;
export const useTaskAuto = (): Snap => useSyncExternalStore(subscribe, () => snap);

/** Fresh count of waiting tasks (and the per-run cap) straight from the vault. */
async function waitingNow(role = ''): Promise<{ waiting: number; max: number }> {
  try {
    if (role === 'Debugger') {   // V1.5.64: the Debugger card's own loop counts only the debugging items
      const d = (await api.debugCardList()) as { ok?: boolean; rows?: { state: string }[] } | null, max0 = Number(((await api.loadVault()) as { config?: { GT_AUTO_MAX_TASKS?: number } } | null)?.config?.GT_AUTO_MAX_TASKS) || GtAuto.DEFAULT_MAX;
      const paused = ((await api.loadVault()) as { projects?: { general?: boolean; paused?: boolean }[] } | null)?.projects?.find((p) => p.general)?.paused;
      return { waiting: d && d.ok && !paused ? GtAuto.debugWaiting(d.rows) : 0, max: max0 };
    }
    const d = (await api.loadVault()) as { projects?: { general?: boolean; paused?: boolean; waiting?: number }[]; config?: { GT_AUTO_MAX_TASKS?: number } } | null;
    const gt = d && d.projects ? d.projects.find((p) => p.general) : null;
    return { waiting: gt && !gt.paused ? Number(gt.waiting) || 0 : 0, max: Number(d?.config?.GT_AUTO_MAX_TASKS) || GtAuto.DEFAULT_MAX };
  } catch { return { waiting: 0, max: GtAuto.DEFAULT_MAX }; }
}

/** One task run: start it, wait for its exit. Never throws. */
async function runOne(level: string, role = ''): Promise<{ code?: number | null; error?: string }> {
  let off: () => void = () => {};
  const key = QSlots.keyOfRole(role);
  const exited = new Promise<{ code?: number | null }>((res) => { off = onRunExitEvent((r) => { if (String(r.project || '') === key) res({ code: r.code }); }); });
  try {
    const r = (await api.runStart({ project: key, dryRun: false, level, kinds: [], ...(role ? { role } : {}), ...(role === 'Vault Librarian' ? { queue: 'vault' } : {}) })) as { ok?: boolean; error?: string } | null;
    if (!r || !r.ok) return { error: (r && r.error) || 'could not start' };
    return await exited;
  } catch (e) { return { error: (e as Error).message }; } finally { off(); }
}

export interface TaskAutoOpts { level: string; reload: () => void | Promise<void>; toast: (msg: string) => void; role?: string }

/** Start the loop. Returns when it ends. A second call while it runs does nothing. */
export async function startTaskAuto(o: TaskAutoOpts): Promise<void> {
  const role = o.role || '', key = QSlots.keyOfRole(role);
  if (loops.has(role)) return;
  const loop: Loop = { st: null, halted: false, usageHit: '' };
  loops.set(role, loop);
  const first = await waitingNow(role);
  const me = GtAuto.start(first.waiting, first.max);
  loop.st = me;
  publish();
  const offLine = onRunLineEvent((m) => { if (String(m.project || '') === key && USAGE.test(String(m.line || ''))) loop.usageHit = String(m.line).trim().slice(0, 160); });
  try {
    for (;;) {
      const { waiting } = await waitingNow(role);
      if (!GtAuto.next(me, waiting)) break;
      loop.usageHit = '';
      publish();
      if (role) { const q = await queueRole(role); if (!q.ok) { me.halt = q.error || 'could not queue the next task'; break; } }
      const res = await runOne(o.level, role);
      await o.reload();
      GtAuto.after(me, { ...res, stopped: loop.halted, usage: !!loop.usageHit, usageText: loop.usageHit });
    }
    const left = (await waitingNow(role)).waiting, cap = GtAuto.capLine(me, left);
    if (cap) me.halt = cap;
    try { const w = (await api.autoAllSummary(GtAuto.summaryState(me))) as { ok?: boolean; error?: string } | null; if (!w || !w.ok) o.toast(`Owner Inbox summary not written: ${(w && w.error) || 'unknown error'}`); }
    catch (e) { o.toast(`Owner Inbox summary not written: ${(e as Error).message}`); }
    o.toast(`Auto run (${role === 'Debugger' ? 'Debugging tasks' : 'General tasks'}): ${GtAuto.endLine(me)}${me.halt ? `: ${me.halt}` : ''}`);
  } finally { offLine(); loops.delete(role); publish(); void o.reload(); }
}

/** Turn one queue's loop off: no new task starts, the one in progress finishes (the caller sends the graceful run stop). */
export function haltTaskAuto(role = '') { const l = loops.get(role); if (l) l.halted = true; }

export function selfTest(): string[] {
  const f: string[] = [];
  let s = GtAuto.start(3, 25), w = 3, n = 0;
  while (GtAuto.next(s, w)) { GtAuto.after(s, { code: 0 }); w--; n++; }
  if (n !== 3 || GtAuto.endLine(s) !== 'Finished: nothing left') f.push('empty');
  s = GtAuto.start(40, 25); w = 40; n = 0;
  while (GtAuto.next(s, w)) { GtAuto.after(s, { code: 0 }); w--; n++; }
  if (n !== 25 || !GtAuto.capLine(s, w)) f.push('cap');
  s = GtAuto.start(5, 25); GtAuto.after(s, { code: 1 });
  if (GtAuto.next(s, 5)) f.push('an unparked failure (exit 1) must stop the loop at once, or the same task would run again');
  s = GtAuto.start(5, 25); GtAuto.after(s, { code: 3 }); GtAuto.after(s, { code: 3 });
  if (!GtAuto.next(s, 3) || !s.parked.length) f.push('exit 3 parks and goes on, also twice in a row');
  if (!USAGE.test('STOPPED: Claude Code could not run: the account limit was reached.')) f.push('could-not-run line must halt');
  s = GtAuto.start(5, 25); GtAuto.after(s, { code: 0, usage: true, usageText: 'x' });
  if (GtAuto.next(s, 5) || !/^usage/.test(s.halt)) f.push('usage');
  if (!USAGE.test('Run until done (stopped: 5-hour usage 91%)')) f.push('usage regex');
  return f;
}
