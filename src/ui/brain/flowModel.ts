// V1.5.121: the real run(s) for Roles & Skills: the run bar's stages (runprogress + statusModel), each with the role and
// skill that uses it. Nothing is made up: no steps, percentages or reasons the run does not give.
import stepsMod from '../../core/runsteps.js';
import type { BrainRole } from '../api';
import { segsOf, type SegKind } from '../graph/statusModel';
import { stepWord, type LiveStep } from '../graph/model';
import type { RunProg } from '../runprogress';
import { DEBUGGER_COLOR, NEUTRAL_COLOR, VAULT_COLOR, projectColor } from '../tokens';
import { liveThink } from './think';

export interface FlowRow { id: string; label: string; kind: SegKind; role: string; skill: string }
export interface FlowRun { key: string; name: string; sub: string; color: string; rows: FlowRow[]; since: number }

/** The role and skill the run scripts use for a stage; a script stage (Check, UI build) has none. */
const STAGE: Record<string, [string, string]> = { plan: ['Project Manager', 'Write a Tweak Round'], build: ['Builder', 'Run a Round'], review: ['Project Manager', 'Run a Round'] };

export function flowRuns(steps: Map<string, LiveStep>, progress: Map<string, RunProg>, running: string[], roles: BrainRole[]): FlowRun[] {
  return [...new Set([...steps.keys(), ...running])].map((key): FlowRun => {
    const step = steps.get(key) || null, prog = progress.get(key) || null;
    const general = key.startsWith('General tasks');
    const kind = general && prog?.role ? stepsMod.typeOfRole(prog.role, prog.task) : '';
    const color = !general ? projectColor(key).base : kind === 'vault' ? VAULT_COLOR.base : kind === 'debug' ? DEBUGGER_COLOR.base : NEUTRAL_COLOR.base;
    const name = !general ? key : kind === 'vault' ? 'Vault check' : kind === 'debug' ? 'Debugging tasks' : 'General tasks';
    const think = step ? liveThink(step, roles) : null;
    const open = prog?.stages.find((s) => s.status === 'running')?.id;
    let rows: FlowRow[] = segsOf(prog, 'running').map((s) => {
      const id = s.id || '';
      if (id === 'task' || id.startsWith('task:')) return { id, label: s.label, kind: s.kind, role: id.split(':')[1] || prog?.role || '', skill: '' };
      const live = id === open ? think : null;
      return { id, label: s.label, kind: s.kind, role: live?.role || STAGE[id]?.[0] || '', skill: live ? live.skill : STAGE[id]?.[1] || '' };
    });
    // A run seen only through its step events (no stage list): show just the step that is happening.
    if (!rows.length && step) rows = [{ id: step.step, label: stepWord(step.step), kind: 'current', role: think?.role || '', skill: think?.skill || '' }];
    const sub = general ? prog?.task?.replace(/^\[lane \w+\]\s*/, '') || '' : step?.round || prog?.round || '';
    return { key, name, sub, color, rows, since: step?.since || prog?.startedAt || 0 };
  }).sort((a, b) => b.since - a.since);
}
