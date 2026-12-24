// V1.5.57-3: the Graph status box data. Pure: turns the live run data (useLive steps + feed, the runprogress stage model and
// the vault data) into one plain object. Role, skill and item text come from liveThink, the same source Roles & Skills uses,
// so both always show the same current step. No polling: callers re-run it on the existing live events.
import stepsMod from '../../core/runsteps.js';
import type { BrainRole } from '../api';
import type { InboxItem } from '../inbox/inboxModel';
import { liveThink } from '../brain/think';
import { withAhead } from '../components/RunStepper';
import type { RunProg } from '../runprogress';
import type { FeedItem } from './useLive';
import type { LiveStep, VaultData } from './model';

export type BoxState = 'idle' | 'running' | 'waiting' | 'failed' | 'done' | 'paused';   // V1.5.126: paused, as on the Projects card (not waiting on Colin)
export type SegKind = 'done' | 'current' | 'next' | 'later' | 'failed' | 'wait';
export interface Seg { kind: SegKind; label: string; id?: string }
export interface StatusBox {
  state: BoxState; project: string; round: string; title: string; step: number; total: number; segs: Seg[];
  now: { text: string; role: string; skill: string } | null; next: string; since: number; model: string; effort: string;
  needsYou: string; idleNext: string; idleProject: string;
}
export interface StatusIn { data: VaultData | null; step: LiveStep | null; prog: RunProg | null; feed: FeedItem[]; model?: string;
  /** V1.5.126: what still needs Colin (useNeeds: exactly what the Inbox lists), and when this project's report was last read or handled. */
  needs?: Pick<InboxItem, 'label' | 'project' | 'subject'>[]; clearedAt?: number;
  /** V1.5.138-1: the first running key (core/runstate.js), for a run known only by its lock. */
  running?: string }

/** The newest live step (the same pick Roles & Skills makes). */
export const newestStep = (steps: Iterable<LiveStep>): LiveStep | null => [...steps].sort((a, b) => b.since - a.since)[0] || null;
/** Role list for liveThink from the vault's role nodes (the graph's own labels). */
export const rolesOf = (d: VaultData | null): BrainRole[] => (d ? d.nodes.filter((n) => n.type === 'agent').map((n) => ({ n: n.label, sk: '' }) as BrainRole) : []);
const roundId = (round: string, num?: string) => (num && !round.includes(' R') ? `${round} ${/^\d+$/.test(num) ? 'R' + num : num}` : round);
const queued = (r?: string) => !!r && !/^(none|n\/a|na)$/i.test(r);
const CARD_NAME = { general: 'General tasks', debug: 'Debugging tasks', vault: 'Vault check' } as const;

export function segsOf(prog: RunProg | null, state: BoxState): Seg[] {
  if (!prog || !prog.stages.length) return [];
  const kind = stepsMod.typeOfRun(prog.stages, prog.role, prog.task);
  const rows = stepsMod.showsAhead(kind) ? withAhead(prog.stages) : prog.stages.map((s) => ({ s, ahead: false }));
  let nextGiven = false;
  const seg = ({ s, ahead }: (typeof rows)[number]): Seg => {
    if (state === 'done') return { kind: 'done', label: s.label };
    if (ahead) { const k: SegKind = nextGiven ? 'later' : 'next'; nextGiven = true; return { kind: k, label: s.label }; }
    if (s.status === 'failed') return { kind: 'failed', label: s.label };
    if (s.status === 'running') return { kind: state === 'failed' ? 'failed' : state === 'waiting' ? 'wait' : 'current', label: s.label };
    return { kind: 'done', label: s.label };
  };
  const out = rows.map((r): Seg => ({ ...seg(r), id: r.s.id }));
  // Between two stages nothing runs: the next stage is the current one.
  if (state === 'running' && !out.some((x) => x.kind === 'current')) { const i = out.findIndex((x) => x.kind === 'next'); if (i >= 0) { out[i] = { ...out[i], kind: 'current' }; const j = out.findIndex((x, k) => k > i && x.kind === 'later'); if (j >= 0) out[j] = { ...out[j], kind: 'next' }; } }
  return out;
}

export function statusOf({ data, step, prog, feed, model = '', needs = [], clearedAt = 0, running = '' }: StatusIn): StatusBox {
  const project = step?.project || prog?.project || running;
  const p = project && data ? data.projects.find((x) => x.name === project) : undefined;
  const live = !!step || (!!running && project === running) || !!(p && p.running) || !!(prog && !prog.approx && prog.stages.some((s) => s.status === 'running'));
  const last = project ? feed.find((f) => f.project === project) : undefined;
  // A failed run stays Failed until its report is read or handled (the Projects card rule); its own report item is that same failure.
  const bad = !!last && /^(Failed|Run ended \(exit)/.test(last.text) && clearedAt < last.t;
  const open = needs.find((i) => !(bad && i.label === 'Failed' && i.project === project));
  let state: BoxState = 'idle';
  if (live) state = last && /needs colin|waiting on colin/i.test(last.text) && needs.some((i) => i.project === project) ? 'waiting' : 'running';
  else if (open) state = 'waiting';
  else if (p && p.paused) state = 'paused';
  else if (bad) state = 'failed';
  else if (last && /^Run finished OK/.test(last.text)) state = 'done';
  const segs = state === 'idle' ? [] : segsOf(prog, state);
  const ci = segs.findIndex((x) => x.kind === 'current' || x.kind === 'wait' || x.kind === 'failed');
  const stepNo = state === 'done' ? segs.length : ci >= 0 ? ci + 1 : segs.filter((x) => x.kind === 'done').length;
  const after = segs.slice(Math.max(0, ci) + 1).find((x) => x.kind === 'next' || x.kind === 'later');
  const think = step ? liveThink(step, rolesOf(data)) : null;
  const cur = ci >= 0 ? segs[ci].label : '';
  const now = state === 'idle' || state === 'done' || state === 'paused' ? null
    : think ? { text: think.task, role: think.role || '', skill: think.skill }
      : project ? { text: prog?.task?.replace(/^\[lane \w+\]\s*/, '') || `${project}${cur ? ': ' + cur : ''}`, role: prog?.role || '', skill: '' } : null;
  // V1.5.130-1: a General-tasks-lane run is headed by its card's name (runsteps.cardOfRun, as on the Projects cards)
  const slot = project === 'General tasks debug' ? CARD_NAME.debug : project === 'General tasks vault' ? CARD_NAME.vault : '';   // V1.5.136-1
  const card = !live ? '' : slot || (project === 'General tasks' ? CARD_NAME[stepsMod.cardOfRun({ role: prog?.role || step?.round, text: prog?.task || step?.text, queue: p?.queue })] : '');
  const round = card || step?.round || prog?.round || (p && queued(p.currentRound) ? p.currentRound! : '');
  const real = data ? data.projects.filter((x) => !x.general) : [];
  const idleP = real.find((x) => queued(x.currentRound) && x.hasWork && !x.paused) || real.find((x) => queued(x.currentRound) && x.hasWork) || real.find((x) => queued(x.currentRound));
  return {
    state, project, round: round ? roundId(round, p?.roundNum) : '', title: p?.roundTitle || '', step: stepNo, total: segs.length, segs, now,
    next: state === 'done' ? (idleP ? `${roundId(idleP.currentRound!, idleP.roundNum)}${idleP.roundTitle ? ': ' + idleP.roundTitle : ''} (queued)` : '') : segs.length && ci === segs.length - 1 ? 'Last step' : after ? after.label : '',
    since: prog?.startedAt || step?.since || 0, model, effort: prog?.effort || step?.level || '',
    needsYou: state === 'waiting' ? (open?.subject || last?.text || 'Waiting on you') : state === 'failed' ? last?.text || 'The run failed' : '',
    idleNext: idleP ? `${roundId(idleP.currentRound!, idleP.roundNum)}${idleP.roundTitle ? ': ' + idleP.roundTitle : ''}` : '', idleProject: idleP?.name || '',
  };
}

/** The role's colour: its graph node colour, or (for a neutral role node) the working colour the node shows, the project's. */
export function roleColor(nodes: { label: string; neutral: boolean; color: { base: string } }[], role: string, fallback: string): string {
  const n = role ? nodes.find((x) => x.label === role) : undefined;
  return n && !n.neutral ? n.color.base : fallback;
}
/** V1.5.57-5: the role node that works right now gets a ring in its colour (id -> colour); empty when nothing runs. */
export function roleRing(data: VaultData | null, nodes: { id: string; label: string; neutral: boolean; color: { base: string } }[], step: LiveStep | null, fallback: (project: string) => string): Map<string, string> {
  const m = new Map<string, string>();
  const role = step ? liveThink(step, rolesOf(data))?.role || '' : '';
  const n = role ? nodes.find((x) => x.label === role) : undefined;
  if (n && step) m.set(n.id, roleColor(nodes, role, fallback(step.project)));
  return m;
}

/** Plain words for the segmented bar (it is colour and shape, so screen readers get this). */
export function barLabel(b: StatusBox): string {
  const done = b.segs.filter((x) => x.kind === 'done').length;
  return b.total ? `${done} of ${b.total} steps done${b.state === 'done' ? '' : `, step ${b.step} ${b.state === 'failed' ? 'failed' : 'current'}`}` : 'No steps yet';
}

export function selfTest(): string[] {
  const f: string[] = [];
  const st = (id: string, label: string, status: 'running' | 'done' | 'failed' | 'skipped') => ({ id, label, startedAt: 1, status });
  const data = { nodes: [{ id: 'Builder', type: 'agent', label: 'Builder' }, { id: 'Project Manager', type: 'agent', label: 'Project Manager' }], edges: [],
    projects: [{ id: 'p:A', name: 'A', currentRound: 'V1.5.56', roundNum: '56', roundTitle: 'GitHub CLI support', hasWork: true }], handoffs: [] } as unknown as VaultData;
  const step: LiveStep = { project: 'A', step: 'builder', round: 'V1.5.56', since: 5, from: 'Assistant', to: 'Builder', level: 'medium' };
  const prog = { project: 'A', startedAt: 5, round: 'V1.5.56', step: 'builder', seen: [], approx: false, effort: 'medium', stages: [st('plan', 'Plan', 'done'), st('build', 'Build', 'running')] } as RunProg;
  const run = statusOf({ data, step, prog, feed: [] });
  if (run.state !== 'running') f.push('running state');
  if (run.step !== 2 || run.total !== 4 || run.segs.map((s) => s.kind).join() !== 'done,current,next,later') f.push(`step of N: got ${run.step} of ${run.total} ${run.segs.map((s) => s.kind).join()}`);
  if (run.round !== 'V1.5.56 R56' || run.title !== 'GitHub CLI support') f.push('round id and title');
  const think = liveThink(step, rolesOf(data));
  if (!run.now || !think || run.now.role !== think.role || run.now.text !== think.task || run.now.skill !== think.skill) f.push('box and Roles & Skills disagree on the current step');
  if (run.next !== 'Check') f.push('next step');
  const idle = statusOf({ data, step: null, prog: null, feed: [] });
  if (idle.state !== 'idle' || idle.idleNext !== 'V1.5.56 R56: GitHub CLI support' || idle.idleProject !== 'A') f.push('idle shows the next queued round');
  const need = { label: 'Blocked', project: 'A', subject: 'Needs your approval to push' } as const;
  const wait = statusOf({ data, step: null, prog: null, feed: [], needs: [need] });
  if (wait.state !== 'waiting' || wait.needsYou !== 'Needs your approval to push') f.push('waiting on Colin shows Needs you');
  const line = { ...data, handoffs: [{ status: 'open', from: 'Builder', to: 'Colin', type: 'ask', text: 'Needs your approval to push', needsColin: true }] } as VaultData;
  if (statusOf({ data: line, step: null, prog: null, feed: [], needs: [] }).state !== 'idle') f.push('an empty Inbox must not keep the graph waiting, whatever Handoffs.md says');
  const parked = [{ id: 3, project: 'A', text: 'Parked: x needs Colin', t: 3 }];
  if (statusOf({ data, step, prog, feed: parked }).state !== 'running' || statusOf({ data, step, prog, feed: parked, needs: [need] }).state !== 'waiting') f.push('a live run waits on Colin only when the Inbox has an item for it');
  const paused = statusOf({ data: { ...data, projects: [{ ...data.projects[0], paused: true }] }, step: null, prog: { ...prog, stages: [st('plan', 'Plan', 'done')] }, feed: [] });
  if (paused.state !== 'paused' || paused.needsYou) f.push('a paused project is Paused, not waiting on Colin');
  const ended = { data, step: null, prog: { ...prog, stages: [st('build', 'Build', 'failed')] }, feed: [{ id: 1, project: 'A', text: 'Failed to run: x', t: 1 }] };
  if (statusOf({ ...ended, needs: [{ label: 'Failed', project: 'A', subject: 'x' }] }).state !== 'failed' || statusOf({ ...ended, clearedAt: 2 }).state !== 'idle') f.push('a failed run stays Failed until its report is read or handled');
  const fail = statusOf({ data, step: null, prog: { ...prog, stages: [st('plan', 'Plan', 'done'), st('build', 'Build', 'failed')] }, feed: [{ id: 1, project: 'A', text: 'Failed to run: x', t: 1 }] });
  if (fail.state !== 'failed' || !fail.segs.some((s) => s.kind === 'failed') || !fail.needsYou) f.push('failed state');
  const done = statusOf({ data, step: null, prog, feed: [{ id: 2, project: 'A', text: 'Run finished OK', t: 2 }] });
  if (done.state !== 'done' || done.step !== done.total || done.segs.some((s) => s.kind !== 'done') || done.now) f.push('done state');
  const one = statusOf({ data, step, prog: { ...prog, role: 'Debugger', task: 'x', stages: [st('t', 'Task', 'running')] }, feed: [] });
  if (one.total !== 1 || one.step !== 1 || one.segs[0].kind !== 'current' || one.next !== 'Last step') f.push('one item: current, Last step');
  if (barLabel(run) !== '1 of 4 steps done, step 2 current') f.push('bar label');
  const dbg = statusOf({ data, step: null, prog: { ...prog, project: 'General tasks', round: '', role: 'Builder', task: '[lane debug] x', stages: [st('task', 'Task', 'running')] }, feed: [] });
  if (dbg.round !== 'Debugging tasks') f.push('a debug-queue run is headed Debugging tasks, whoever runs it');
  return f;
}
