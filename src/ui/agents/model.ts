// V1.6.0-2: the shapes core/agentboard.js returns.
export interface AgentDetail { job: string; log: string[]; chain: string[]; stop: { project: string } | null }
export interface Card { key: string; role: string; model: string; project: string; step: string; startedAt: number | null; fromRole: string; waiting: boolean; detail: AgentDetail }
export interface Board { queued: Card[]; running: Card[]; review: Card[]; failed: Card[] }
export const COLUMNS: { key: keyof Board; title: string }[] = [
  { key: 'queued', title: 'In queue' }, { key: 'running', title: 'Running' }, { key: 'review', title: 'Review' }, { key: 'failed', title: 'Failed' },
];
// V1.6.2-1: the parts of services/roster.js the side list shows.
export interface RosterRole { title: string; purpose: string; model: string; state: 'running' | 'queued' | 'idle' }
