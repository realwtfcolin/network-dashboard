// V1.3.1 (R7b): graph model for the new UI. Nodes and edges come from window.api.loadVault() exactly as the old
// graph gets them; home positions come from the shared Tidy layout (src/core/tidy.js).
import { Tidy } from '../core';
import { NEUTRAL_COLOR, ROLE_ACCENT, projectColor, type ProjectColor } from '../tokens';

export interface Project {
  id: string; name: string; general?: boolean; running?: boolean; paused?: boolean; hasWork?: boolean;
  currentRound?: string; roundNum?: string; roundTitle?: string; inboxNew?: number;
  suggested?: { level?: string } | null;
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
export interface LiveStep { project: string; step: string; round: string; since: number; from: string; to: string; level: string }

const R = { colin: 30, assistant: 36, agent: 26, tool: 20, project: 26 };
const STEP_WORD: Record<string, string> = { 'pm-plan': 'Plan', builder: 'Build', 'pm-review': 'Review', task: 'Task', deploy: 'Deploy' };
export const stepWord = (s: string) => STEP_WORD[s] || 'Step';

export function isVault(d: unknown): d is VaultData {
  const v = d as VaultData | null;
  return !!v && !v.error && Array.isArray(v.nodes) && Array.isArray(v.edges) && Array.isArray(v.projects);
}

const avatarId = (n: VaultNode) => (n.type === 'agent' ? n.id : n.type === 'colin' ? 'colin' : n.type === 'assistant' ? 'assistant'
  : n.data && (n.data as { general?: boolean }).general ? 'general-tasks' : 'project');

/** Nodes with home positions and colors; edges stay as the vault gives them. */
export function buildGraph(d: VaultData): { nodes: GNode[]; edges: GEdge[] } {
  const home = Tidy.tidyLayout(d.nodes, d.config && d.config.GRAPH, d.edges) || {};
  const byProjId = new Map(d.projects.map((p) => [p.id, p]));
  const nodes = d.nodes.map((n, i): GNode => {
    const p = n.type === 'project' ? byProjId.get(n.id) : undefined;
    const real = !!p && !p.general;
    const pos = home[n.id] || { x: (i % 6) * 120 - 300, y: Math.floor(i / 6) * 120 };
    const purpose = n.data && typeof n.data.purpose === 'string' ? n.data.purpose : '';
    const sub = p ? (p.general ? 'General tasks lane' : p.currentRound && p.currentRound !== 'none' ? `${p.currentRound}${p.roundTitle ? ': ' + p.roundTitle : ''}` : 'No round queued')
      : n.type === 'colin' ? 'You' : n.mode ? 'Assistant mode' : n.specialist ? 'Specialist' : purpose;
    return {
      id: n.id, type: n.type, label: n.label, x: pos.x, y: pos.y,
      r: n.type === 'colin' ? R.colin : n.type === 'assistant' ? R.assistant : n.type === 'project' ? R.project : n.specialist ? R.tool : R.agent,
      color: real ? projectColor(p!.name) : ROLE_ACCENT[n.label] || NEUTRAL_COLOR, project: p, sub, avatar: avatarId(n), neutral: !real,
    };
  });
  const edges = d.edges.map((e) => ({ id: e.id, from: e.from, to: e.to, kind: e.kind, label: e.label || '' }));
  return { nodes, edges };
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
