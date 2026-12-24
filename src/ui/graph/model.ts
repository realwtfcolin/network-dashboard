// V1.3.1 (R7b): graph model for the new UI. Nodes and edges come from window.api.loadVault() exactly as the old
// graph gets them; home positions come from the shared Tidy layout (src/core/tidy.js).
import { Tidy, type GraphArea } from '../core';
import stepsMod from '../../core/runsteps.js';
import { DEBUGGER_COLOR, NEUTRAL_COLOR, ROLE_ACCENT, VAULT_COLOR, projectColor, type ProjectColor } from '../tokens';

export interface Project {
  id: string; name: string; general?: boolean; running?: boolean; paused?: boolean; hasWork?: boolean;
  currentRound?: string; nextRound?: string; roundNum?: string; roundTitle?: string; inboxNew?: number;
  suggested?: { level?: string } | null;
  queue?: string;   // V1.5.128-1: the General tasks lane: the running task's queue, from its lock file
  laneQueues?: string[];   // V1.5.130-1: the queue of each live own-lane run
  slots?: { general?: boolean; debug?: boolean; vault?: boolean };   // V1.5.136-1: one run slot per queue (running = general only)
}
export interface VaultNode { id: string; type: string; label: string; data?: Record<string, unknown> | null; mode?: boolean; specialist?: boolean }
export interface VaultEdge { id: string; from: string; to: string; kind: string; label?: string; count?: number }
export interface Handoff { status: string; from: string; to: string; type: string; text?: string; needsColin?: boolean }
export interface VaultData {
  vaultPath?: string; error?: string;
  nodes: VaultNode[]; edges: VaultEdge[]; projects: Project[]; handoffs?: Handoff[];
  priorities?: Record<string, string>; config?: { GRAPH?: unknown; CAPS?: { builderUsd?: number; pmUsd?: number } };
  usagePoints?: unknown[];
  uiBuiltAt?: number;   // V1.5.11-3: dist-ui/index.html build time (ms), 0 when not built
  autoRuns?: string[];   // V1.3.18: projects with an Auto run (Run until done) on, from the main process
}

export interface GNode {
  id: string; type: string; label: string; r: number; x: number; y: number;
  color: ProjectColor; project?: Project; sub: string; avatar: string; neutral: boolean;
}
export interface GEdge { id: string; from: string; to: string; kind: string; label: string }

/** One live step of a run: the edge it travels and who it is for. */
export interface LiveStep { project: string; step: string; round: string; since: number; from: string; to: string; level: string; text?: string }

const R = { colin: 30, assistant: 36, agent: 26, tool: 24, mode: 34, project: 26 };   // V1.5.69-2: the three mode roles are the biggest roles
const STEP_WORD: Record<string, string> = { 'pm-plan': 'Plan', builder: 'Build', 'pm-review': 'Review', task: 'Task', deploy: 'Deploy' };
export const stepWord = (s: string) => STEP_WORD[s] || 'Step';

export function isVault(d: unknown): d is VaultData {
  const v = d as VaultData | null;
  return !!v && !v.error && Array.isArray(v.nodes) && Array.isArray(v.edges) && Array.isArray(v.projects);
}

const avatarId = (n: VaultNode) => (n.type === 'agent' ? n.id : n.type === 'colin' ? 'colin' : n.type === 'assistant' ? 'assistant'
  : n.data && (n.data as { general?: boolean }).general ? 'general-tasks' : 'project');

/** V1.5.69-3: the Vault check and Debugging tasks are task nodes next to General tasks (the vault data has no node for them). */
export const TASK_NODES = [
  { id: 't:Vault check', label: 'Vault check', color: VAULT_COLOR, avatar: 'Vault Librarian', sub: 'Nightly vault check task' },
  { id: 't:Debugging tasks', label: 'Debugging tasks', color: DEBUGGER_COLOR, avatar: 'Debugger', sub: 'Debugging tasks lane' },
] as const;
const GENERAL_ID = 'p:General tasks';

/** The task node a General-tasks-lane run belongs to, by the same rule as the Projects cards (runsteps.typeOfRole): ONLY its own node lights. */
export function taskNodeId(role: string, text?: string): string {
  const t = stepsMod.typeOfRole(role || '', text);
  return t === 'vault' ? TASK_NODES[0].id : t === 'debug' ? TASK_NODES[1].id : GENERAL_ID;
}

/** Nodes with home positions and colors; edges stay as the vault gives them (plus the Assistant's line to each task node). */
export function buildGraph(d: VaultData): { nodes: GNode[]; edges: GEdge[]; areas: GraphArea[] } {
  const hub = d.nodes.some((n) => n.type === 'assistant');
  const vnodes: VaultNode[] = hub ? d.nodes.concat(TASK_NODES.map((t) => ({ id: t.id, type: 'task', label: t.label, data: null }))) : d.nodes;
  const vedges: VaultEdge[] = hub ? d.edges.concat(TASK_NODES.map((t) => ({ id: `a:${t.id}`, from: 'Assistant', to: t.id, kind: 'plan', label: `The Assistant runs ${t.label}` }))) : d.edges;
  const home = Tidy.tidyLayout(vnodes, d.config && d.config.GRAPH, vedges) || {};
  const areas = hub ? Tidy.tidyAreas(vnodes) : [];
  const byProjId = new Map(d.projects.map((p) => [p.id, p]));
  const taskOf = new Map<string, (typeof TASK_NODES)[number]>(TASK_NODES.map((t) => [t.id, t]));
  const nodes = vnodes.map((n, i): GNode => {
    const t = taskOf.get(n.id);
    if (t) {
      const pos = home[n.id] || { x: (i % 6) * 120 - 300, y: Math.floor(i / 6) * 120 };
      return { id: n.id, type: 'task', label: n.label, x: pos.x, y: pos.y, r: R.project, color: t.color, sub: t.sub, avatar: t.avatar, neutral: false };
    }
    const p = n.type === 'project' ? byProjId.get(n.id) : undefined;
    const real = !!p && !p.general;
    const pos = home[n.id] || { x: (i % 6) * 120 - 300, y: Math.floor(i / 6) * 120 };
    const purpose = n.data && typeof n.data.purpose === 'string' ? n.data.purpose : '';
    const sub = p ? (p.general ? 'General tasks lane' : p.currentRound && p.currentRound !== 'none' ? `${p.currentRound}${p.roundTitle ? ': ' + p.roundTitle : ''}` : 'No round queued')
      : n.type === 'colin' ? 'You' : n.mode ? 'Assistant mode' : n.specialist ? 'Specialist' : purpose;
    return {
      id: n.id, type: n.type, label: n.label, x: pos.x, y: pos.y,
      r: n.type === 'colin' ? R.colin : n.type === 'assistant' ? R.assistant : n.type === 'project' ? R.project : n.mode ? R.mode : n.specialist ? R.tool : R.agent,
      color: real ? projectColor(p!.name) : ROLE_ACCENT[n.label] || NEUTRAL_COLOR, project: p, sub, avatar: avatarId(n), neutral: !real,
    };
  });
  const edges = vedges.map((e) => ({ id: e.id, from: e.from, to: e.to, kind: e.kind, label: e.label || '' }));
  return { nodes, edges, areas };
}

/** Signature of what the graph draws: positions survive a reload when this stays the same. */
export const shapeKey = (g: { nodes: GNode[]; edges: GEdge[] }) => g.nodes.map((n) => n.id).join('|') + '#' + g.edges.map((e) => e.id).join('|');

export function projectOf(d: VaultData | null, name: string): Project | undefined {
  return d ? d.projects.find((p) => p.name === name) : undefined;
}

/** Color of a project by name (General tasks and unknown names stay neutral). */
export function colorOf(d: VaultData | null, name: string): ProjectColor {
  const p = projectOf(d, name);
  return p && !p.general ? projectColor(p.name) : NEUTRAL_COLOR;
}
