// V1.3.19: one shared picture of "is Claude working, and how far along is the round". Used by the top-bar Claude chip,
// the Roles & Skills animations and the completion meter above the run bar. Read-only: it listens to the run events the
// window already receives and, as a fallback for runs started elsewhere, polls `admin:state` (lock files) every 15 s.
import { useSyncExternalStore } from 'react';
import { api } from './api';
import { onRunExitEvent, onRunLineEvent, onRefresh } from './graph/useLive';
import stagesMod from '../core/stages.js';

// V1.5.35-2: one stepper node per stage of the run (Plan, Build, Check, UI build, Review, delegated tasks)
export interface RunStage { id: string; label: string; startedAt: number; endedAt?: number; status: 'running' | 'done' | 'failed' | 'skipped' }
export interface RunProg { project: string; startedAt: number; round: string; step: string; seen: string[]; approx: boolean; effort?: string; stages: RunStage[] }
export interface ActivitySnapshot { running: string[]; progress: Map<string, RunProg> }

const POLL_MS = 15000, USUAL_FALLBACK_MIN = 12;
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
  for (const n of locks) if (!next.has(n)) next.set(n, firstSeen.get(n) || { project: n, startedAt: Date.now(), round: '', step: '', seen: [], approx: true, stages: [] });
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
    if (!name || !ev) return;
    if (ev.type === 'step') {
      const step = ev.step || '';
      let p = progress.get(name);
      const lastEffort = p?.effort;   // the level the run last used; kept across rounds until a step reports a new one
      // A new Builder or planning step after the review means the next round of an Auto run: start the meter again.
      if (p && (step === 'builder' || step === 'pm-plan') && (p.seen.includes('pm-review') || p.seen.includes('build-check'))) p = undefined;
      if (!p) p = { project: name, startedAt: Date.now(), round: '', step, seen: [], approx: false, stages: [] };
      progress.set(name, { ...p, stages: stagesMod.applyStep(p.stages || [], step, ev.round, Date.now()), effort: ev.effort || lastEffort, round: ev.round || p.round, step, seen: p.seen.includes(step) ? p.seen : [...p.seen, step] });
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
const PHASES = [
  { id: 'plan', label: 'Plan', steps: ['pm-plan'] },
  { id: 'build', label: 'Build', steps: ['builder', 'task', 'deploy'] },
  { id: 'check', label: 'Check', steps: ['build-check'] },
  { id: 'review', label: 'Review', steps: ['pm-review'] },
] as const;
export const PHASE_LABELS = PHASES.map((p) => p.label);
const phaseOf = (step: string) => Math.max(0, PHASES.findIndex((p) => (p.steps as readonly string[]).includes(step)));

export interface Estimate { frac: number; phase: number; elapsedMs: number; usualMs: number; over: boolean; known: boolean }

/** How far along a round is: elapsed time against the usual length of this project's rounds, held back by the phase reached
 *  (it never shows "nearly done" before the check and review have started). An estimate, not a promise. */
export function estimate(p: RunProg, usualMin: number | null, now: number): Estimate {
  const usualMs = (usualMin && usualMin > 0 ? usualMin : USUAL_FALLBACK_MIN) * 60000;
  const elapsedMs = Math.max(0, now - p.startedAt);
  const phase = p.seen.length ? Math.max(...p.seen.map(phaseOf)) : 0;
  const floor = [0.02, 0.1, 0.78, 0.88][phase], cap = [0.12, 0.78, 0.88, 0.97][phase];
  const timeFrac = elapsedMs / usualMs;
  return { frac: Math.max(floor, Math.min(cap, timeFrac * (phase >= 2 ? 1.1 : 0.9))), phase, elapsedMs, usualMs, over: timeFrac > 1.05, known: !!usualMin };
}

const usualCache = new Map<string, { at: number; min: number | null }>();
/** The average length in minutes of this project's last finished rounds (Run Log), or null when there is no history. */
export async function usualMinutes(project: string): Promise<number | null> {
  const hit = usualCache.get(project);
  if (hit && Date.now() - hit.at < 5 * 60000) return hit.min;
  let min: number | null = null;
  try {
    const r = await api.runLogList(project);
    if (r && r.ok) {
      const v = r.all.map((e) => parseFloat(e.minutes)).filter((x) => Number.isFinite(x) && x >= 1 && x < 240).slice(0, 8);
      if (v.length >= 2) min = v.reduce((a, b) => a + b, 0) / v.length;
    }
  } catch { /* no history */ }
  usualCache.set(project, { at: Date.now(), min });
  return min;
}

export const clock = (ms: number) => { const s = Math.floor(ms / 1000), m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`; };
