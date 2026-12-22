// V1.5.108: the remembered Wireframe / Neural choice and the detail levels. Import-free (the build's self-test runs it in Node).
export type BrainStyle = 'wire' | 'neural';
const KEY = 'nd-brain-style';
type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function readStyle(s?: Store): BrainStyle {
  try { return (s || localStorage).getItem(KEY) === 'neural' ? 'neural' : 'wire'; } catch { return 'wire'; }
}
export function saveStyle(v: BrainStyle, s?: Store) {
  try { (s || localStorage).setItem(KEY, v); } catch { /* not remembered, still works */ }
}

/** Detail levels: sharpness cap, points in the Neural style, and whether the run glow is drawn. */
export const LEVELS = [{ dpr: 2, points: 1600, glow: true }, { dpr: 1.25, points: 1000, glow: false }, { dpr: 1, points: 600, glow: false }];
/** Neural points for a level in a view of this size (small views never need more than 1,000). */
export const pointsFor = (level: number, w: number, h: number) => (w * h < 900 * 800 ? Math.min(1000, LEVELS[level].points) : LEVELS[level].points);
/** One level down when the average frame takes longer than 24 ms (under about 42 frames a second). */
export const nextLevel = (level: number, avgMs: number) => (avgMs > 24 ? Math.min(LEVELS.length - 1, level + 1) : level);

export function selfTest(): string[] {
  const f: string[] = [], m = new Map<string, string>();
  const s: Store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } };
  if (readStyle(s) !== 'wire') f.push('Wireframe is the default');
  saveStyle('neural', s); if (readStyle(s) !== 'neural') f.push('the choice must be remembered');
  saveStyle('wire', s); if (readStyle(s) !== 'wire') f.push('switching back must be remembered');
  if (nextLevel(0, 16) !== 0 || nextLevel(0, 40) !== 1 || nextLevel(2, 90) !== 2) f.push('detail drops one level only when frames are slow');
  if (pointsFor(0, 600, 560) !== 1000 || pointsFor(0, 1400, 900) !== 1600 || pointsFor(2, 1400, 900) !== 600) f.push('points per size and level');
  return f;
}
