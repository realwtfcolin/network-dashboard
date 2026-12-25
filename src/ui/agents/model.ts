// V1.6.0-2: the shapes core/agentboard.js returns.
export interface AgentDetail { job: string; log: string[]; chain: string[]; stop: { project: string } | null }
export interface Card { key: string; role: string; model: string; effort: string; round: string; title?: string; project: string; step: string; startedAt: number | null; fromRole: string; waiting: boolean; detail: AgentDetail; agent?: string; queue?: string }
export interface AgentSlot { name: string; key: string | null; provider: string; n: number; removed?: boolean }
export interface Provider { id: string; name: string; connected: boolean }
export interface UsageRow { n: number; five: number; hours: number; week: number; verdict: 'Comfortable' | 'Heavy' | 'Too many' }
export interface UsageTable { rows: UsageRow[]; recommended: number; readings: number }
export interface Board { queued: Card[]; running: Card[]; review: Card[]; failed: Card[]; agents: AgentSlot[]; usageStop?: string; counts?: Record<string, number>; providers?: Provider[]; lastWhy?: string; usageTables?: Record<string, UsageTable> }
export const COLUMNS: { key: Exclude<keyof Board, 'agents' | 'counts' | 'providers' | 'lastWhy' | 'usageTables' | 'usageStop'>; title: string }[] = [
  { key: 'queued', title: 'In queue' }, { key: 'running', title: 'Running' }, { key: 'review', title: 'Review' }, { key: 'failed', title: 'Failed' },
];
// V1.6.2-1: the parts of services/roster.js the side list shows.
export interface RosterRole { title: string; purpose: string; model: string; effort?: string; state: 'running' | 'queued' | 'idle' }
