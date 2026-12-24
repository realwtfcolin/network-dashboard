// V1.3.19: one shared picture of "is Claude working, and how far along is the round". Used by the top-bar Claude chip,
// the Roles & Skills animations and the completion meter above the run bar. Read-only: it listens to the run events the
// window already receives and, as a fallback for runs started elsewhere, polls `admin:state` (lock files) every 15 s.
import { useSyncExternalStore } from 'react';
import { api } from './api';
import { onRunExitEvent, onRunLineEvent, onRefresh } from './graph/useLive';
import stagesMod from '../core/stages.js';
import estMod from '../core/runestimate.js';
import stepsMod from '../core/runsteps.js';   // V1.5.79: one step definition per run type

// V1.5.35-2: one stepper node per stage of the run (Plan, Build, Check, UI build, Review, delegated tasks)
export interface RunStage { id: string; label: string; startedAt: number; endedAt?: number; status: 'running' | 'done' | 'failed' | 'skipped' }
export interface RunProg { project: string; startedAt: number; round: string; step: string; seen: string[]; approx: boolean; effort?: string; stages: RunStage[]; lastAt?: number; role?: string; task?: string }   // role: who runs a task run (Vault Librarian, Debugger ...)   // V1.5.70: lastAt = the last output line of the run (stuck check)
export interface ActivitySnapshot { running: string[]; progress: Map<string, RunProg> }

const POLL_MS = 15000;
const progress = new Map<string, RunProg>();   // by project name, from run events
let locks: string[] = [];                      // project names with a live lock (admin:state)
let snap: ActivitySnapshot = { running: [], progress: new Map() };
const subs = new Set<() => void>();
const firstSeen = new Map<string, RunProg>();   // runs found only by their lock: when we first saw them
let wired = false, timer: ReturnType<typeof setInterval> | undefined;

function publish() {
  const running = [...new Set([...progress.keys(), ...locks])].sort();
  const next = new Map(progress);
  // A run found only through its lock has no events: show it with an approximate start (when we first saw it).
  for (const n of locks) if (!next.has(n)) next.set(n, firstSeen.get(n) || { project: n, startedAt: Date.now(), round: '', step: '', seen: [], approx: true, stages: [], lastAt: Date.now() });
  for (const n of locks) if (next.get(n)?.approx) firstSeen.set(n, next.get(n)!);
  for (const k of [...firstSeen.keys()]) if (!locks.includes(k)) firstSeen.delete(k);
  snap = { running, progress: next };
  subs.forEach((f) => f());
}
function wire() {
  if (wired) return;
  wired = true;
  onRunLineEvent((m) => {
    const name = m.project || '', ev = m.event;
    if (name) { const q = progress.get(name); if (q) q.lastAt = Date.now(); }   // any output line counts as activity (the snapshot shares the object)
    if (!name || !ev) return;
    if (ev.type === 'step') {
      const step = ev.step || '';
      let p = progress.get(name);
      const lastEffort = p?.effort;   // the level the run last used; kept across rounds until a step reports a new one
      // A new Builder or planning step after the review means the next round of an Auto run: start the meter again.
      if (p && (step === 'builder' || step === 'pm-plan') && (p.seen.includes('pm-review') || p.seen.includes('build-check'))) p = undefined;
      if (!p) p = { project: name, startedAt: Date.now(), round: '', step, seen: [], approx: false, stages: [], lastAt: Date.now() };
      progress.set(name, { ...p, lastAt: Date.now(), role: step === 'task' && !(p.stages || []).length ? String(ev.round || '') : p.role, task: step === 'task' && !(p.stages || []).length ? String((ev as { text?: string }).text || '') : p.task, stages: stagesMod.applyStep(p.stages || [], step, ev.round, Date.now(), (r: string) => stepsMod.taskLabel(r, String((ev as { text?: string }).text || ''))), effort: ev.effort || lastEffort, round: ev.round || p.round, step, seen: p.seen.includes(step) ? p.seen : [...p.seen, step] });
      publish();
    } else if (ev.type === 'round') {
      const p = progress.get(name);
      if (p) { progress.set(name, { ...p, round: ev.round || p.round }); publish(); }
    } else if (ev.type === 'end') {
      if (progress.delete(name)) publish();
    }
  });
  onRunExitEvent((r) => { if (progress.delete(String(r.project || ''))) publish(); void poll(); });
  onRefresh(poll);   // V1.5.61: the Refresh button re-reads the running projects too
}

async function poll() {
  try {
    const r = await api.adminState();
    if (r && r.ok) {
      const now = r.projects.filter((p) => p.lock === 'running').map((p) => p.name).sort();
      let changed = now.join('|') !== locks.join('|');
      // A project whose lock is gone has no run any more (its end event may have been missed).
      for (const p of r.projects) if (p.lock !== 'running' && progress.delete(p.name)) changed = true;
      if (changed) { locks = now; publish(); }
    }
  } catch { /* the next poll tries again */ }
}

function subscribe(f: () => void) {
  wire();
  subs.add(f);
  if (subs.size === 1) { void poll(); timer = setInterval(() => void poll(), POLL_MS); }
  return () => { subs.delete(f); if (!subs.size && timer) { clearInterval(timer); timer = undefined; } };
}

export function useActivity(): ActivitySnapshot { return useSyncExternalStore(subscribe, () => snap); }

// ---- the completion estimate ----
// V1.5.70: the maths lives in src/core/runestimate.js (pure, with a self-test): the usual length comes from recent REAL runs of the same
// kind only, progress comes from finished stages, the label is the open stage, and a quiet run is flagged.
export interface Estimate { frac: number; where: string; elapsedMs: number; usualMs: number | null; over: boolean; known: boolean }
const est = estMod as unknown as {
  usualMin(entries: unknown[], kind?: string, role?: string): number | null;
  progress(stages: RunStage[], startedAt: number, usualMin: number | null, now: number): { frac: number; where: string; longer: boolean; known: boolean; elapsedMs: number; usualMs: number | null };
  quiet(lastAt: number | undefined, now: number, limitMs?: number): { quiet: boolean; ms: number };
};

/** How far along a run is. An estimate, not a promise: no usual length known means no time-based guess. */
export function estimate(p: RunProg, usualMin: number | null, now: number): Estimate {
  const r = est.progress(p.stages || [], p.startedAt, usualMin, now);
  return { frac: r.frac, where: r.where, elapsedMs: r.elapsedMs, usualMs: r.usualMs, over: r.longer, known: r.known };
}
/** No new output line for a long time: { quiet, ms }. A run found only by its lock has no output to judge. */
export const quietOf = (p: RunProg, now: number) => (p.approx ? { quiet: false, ms: 0 } : est.quiet(p.lastAt, now));

const usualCache = new Map<string, { at: number; min: number | null }>();
/** The usual length in minutes of this kind of run (rounds, or General tasks) from the Run Log, or null when there is not enough history. */
export async function usualMinutes(name: string, role?: string): Promise<number | null> {
  const project = /^General tasks (debug|vault)$/.test(name) ? 'General tasks' : name;   // V1.5.136-1: slot runs share the task history
  const ckey = `${project}|${project === 'General tasks' ? stepsMod.typeOfRole(role || '') : 'round'}`;   // V1.5.79: the same run type only
  const hit = usualCache.get(ckey);
  if (hit && Date.now() - hit.at < 5 * 60000) return hit.min;
  let min: number | null = null;
  try {
    const r = await api.runLogList(project);
    if (r && r.ok) min = project === 'General tasks' ? est.usualMin(r.all as unknown[], 'task', role || '') : est.usualMin(r.all as unknown[], 'round');
  } catch { /* no history */ }
  usualCache.set(ckey, { at: Date.now(), min });
  return min;
}

export const clock = (ms: number) => { const s = Math.floor(ms / 1000), m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`; };
