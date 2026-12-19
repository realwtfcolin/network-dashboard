// V1.3.14: what the brain is "thinking". A live run step (from Right now) wins; otherwise the sample loop of the mockup.
import type { BrainRole } from '../api';
import { stepWord, type LiveStep } from '../graph/model';
import type { Mode, ThinkStep } from './engine';

const BSTEPS: [string, string, string][] = [
  ['Colin added a note: "make the intro dynamic"', 'Grill Me', 'Details are missing, so ask one question at a time.'],
  ['Turn the agreed idea into a spec', 'Write a Spec', 'It turns an agreed idea into a spec and a round list.'],
  ['Run the next round from the dashboard', 'Run a Round', 'It starts one tweak round with its lock and caps.'],
  ['Change TWEAKS.md without losing other edits', 'Safe Edit', 'Several roles write that file, so edit it safely.'],
  ['A round stopped with a warning', 'Fix a Report', 'It reads the report, fixes small problems and hands on the rest.'],
  ['Publish the finished demo', 'Deploy', 'It always asks Colin to confirm first.'],
  ['Leave a note for another role', 'Hand Off a Suggestion', "Notes go on Handoffs, never into another role's file."],
  ['Tidy the vault overnight', 'Nightly Vault Check', 'It keeps links, tags and archives healthy.'],
];
const ESTEPS: [string, string, string][] = [
  ['Explore a new feature before building it', 'superpowers:brainstorming', 'It explores options before any code is written.'],
  ['Make the new UI look distinctive', 'frontend-design', 'It guides intentional design instead of defaults.'],
  ['Write a note with links and callouts', 'obsidian:obsidian-markdown', 'Vault notes need Obsidian syntax.'],
  ['Find the cause of a bug', 'superpowers:systematic-debugging', 'Find the cause before proposing a fix.'],
  ['Turn the report into a Word file', 'docx / pptx / xlsx / pdf', 'It creates and edits documents.'],
];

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
  const want = STEP_SKILL[s.step], mine = (roles.find((r) => r.n === role)?.sk || '').split(',').map((x) => x.trim()).filter(Boolean);
  const skill = want && (mine.includes(want) || !mine.length) ? want : mine[0] || want || '';
  return { task: `${s.project}: ${stepWord(s.step)}${s.round ? ' ' + s.round : ''}`, skill, why: 'Live: this is the step running right now.', role, live: true };
}

/** Next sample step for a mode (each mode keeps its own place in its list). */
export function sampler() {
  let bi = 0, ei = 0;
  return (mode: Mode): ThinkStep => {
    const [task, skill, why] = mode === 'external' ? ESTEPS[ei++ % ESTEPS.length] : BSTEPS[bi++ % BSTEPS.length];
    return { task, skill, why };
  };
}
