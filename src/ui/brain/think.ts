// V1.3.14: what the brain is "thinking": the role and skill of a live run step (V1.5.121: no sample loop, nothing made up).
import type { BrainRole } from '../api';
import { stepWord, type LiveStep } from '../graph/model';
import type { ThinkStep } from './engine';

const STEP_ROLE: Record<string, string> = { builder: 'Builder', 'pm-plan': 'Project Manager', 'pm-review': 'Project Manager', deploy: 'Production Director' };
const STEP_SKILL: Record<string, string> = { builder: 'Run a Round', 'pm-plan': 'Write a Tweak Round', 'pm-review': 'Run a Round', deploy: 'Deploy' };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The role a live step runs as: the step's own role, else the role node its edge points at. */
export function liveRole(s: LiveStep, roles: BrainRole[]): string {
  const want = STEP_ROLE[s.step];
  if (want && roles.some((r) => r.n === want)) return want;
  const id = slug(s.to);
  return roles.find((r) => slug(r.n) === id)?.n || roles.find((r) => slug(r.n) === slug(s.from))?.n || '';
}

export function liveThink(s: LiveStep, roles: BrainRole[]): ThinkStep | null {
  const role = liveRole(s, roles);
  if (!role) return null;
  return { task: `${s.project}: ${stepWord(s.step)}${s.round ? ' ' + s.round : ''}`, skill: STEP_SKILL[s.step] || '', role };
}
