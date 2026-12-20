// V1.3.0 (R7a): one tokens file for the new UI. Values come from notes/mockup/R7 Mockup.html (:root).
// styles.css mirrors these as CSS variables; keep both in step.
import seed from './projectColors.json';

export const neutrals = {
  bg: '#07090D',
  surface: '#0E1117',
  surface2: '#141821',
  glass: 'rgba(255,255,255,0.035)',
  glass2: 'rgba(255,255,255,0.07)',
  line: 'rgba(255,255,255,0.10)',
  text: '#E6E9EF',
  muted: '#8B94A5',
  faint: '#5F6778',
} as const;

// Error, warning and ok use dim neutral-leaning tones, never a project color.
export const status = { ok: '#8FA79A', warn: '#B5A57E', error: '#B88380' } as const;

export const blur = 20; // px
export const radii = { panel: 18, stage: 22, button: 12, nav: 13, seg: 11, segPill: 9, badge: 10, chip: 999 } as const;
export const shadows = {
  panel: '0 12px 36px rgba(0,0,0,.5)',
  lift: '0 16px 44px rgba(0,0,0,.55)',
} as const;

// Spring settings (Motion). `pop` = pop-ups and badges, `slide` = sliding pills, `lift` = hover lifts, `view` = view switch.
export const springs = {
  pop: { type: 'spring', stiffness: 420, damping: 28, mass: 0.9 },
  slide: { type: 'spring', stiffness: 380, damping: 30 },
  lift: { type: 'spring', stiffness: 500, damping: 30 },
  view: { type: 'spring', stiffness: 260, damping: 30 },
} as const;
export const ease = { out: [0.2, 0.8, 0.2, 1], back: [0.34, 1.56, 0.64, 1] } as const;

// Fixed project palette, in assignment order. Never changes once assigned.
export type PaletteKey = 'green' | 'pink' | 'lime' | 'coral' | 'indigo' | 'cyan' | 'amber' | 'violet';
export const PALETTE_ORDER: PaletteKey[] = ['green', 'pink', 'lime', 'coral', 'indigo', 'cyan', 'amber', 'violet'];
const BASE: Record<PaletteKey, string> = {
  green: '#3DB843', pink: '#FF5C9E', lime: '#B5E61D', coral: '#FF6B55',
  indigo: '#4F63D8', cyan: '#2ED3EA', amber: '#FFAA2B', violet: '#A56BFF',
};
// Text and thin lines on dark: only indigo needs a lighter tone.
const TEXT: Partial<Record<PaletteKey, string>> = { indigo: '#8496FF' };

export function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export interface ProjectColor { key: PaletteKey | 'neutral'; base: string; tint: string; text: string }
const make = (key: PaletteKey): ProjectColor => ({
  key, base: BASE[key], tint: alpha(BASE[key], 0.12), text: TEXT[key] ?? BASE[key],
});
export const palette: Record<PaletteKey, ProjectColor> = Object.fromEntries(
  PALETTE_ORDER.map((k) => [k, make(k)]),
) as Record<PaletteKey, ProjectColor>;

// Shared roles and project-less items stay white.
export const NEUTRAL_COLOR: ProjectColor = { key: 'neutral', base: '#FFFFFF', tint: 'rgba(255,255,255,0.12)', text: neutrals.text };

// Assignments: seeded from projectColors.json; a new project takes the next unused color.
// Writing a new assignment back to projectColors.json (and the project hub) needs IPC and comes in a later round.
const assigned = new Map<string, PaletteKey>(Object.entries(seed as Record<string, PaletteKey>));

export function projectColor(name: string): ProjectColor {
  if (!name) return NEUTRAL_COLOR;
  let key = assigned.get(name);
  if (!key) {
    const used = new Set(assigned.values());
    key = PALETTE_ORDER.find((k) => !used.has(k)) ?? PALETTE_ORDER[assigned.size % PALETTE_ORDER.length];
    assigned.set(name, key);
  }
  return palette[key];
}

export const projectAssignments = (): Record<string, PaletteKey> => Object.fromEntries(assigned);
