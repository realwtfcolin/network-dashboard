// V1.5.24-3/-4: pure notice list model. Newest first, history capped, needs-you and failed stay until closed.
// V1.5.150-1: info cards fade with age and go when their time is up; urgent ones stack above them and never time out.
export interface Note { id: number; kind: 'ok' | 'needs' | 'stopped' | 'failed' | 'info'; gone?: boolean }   // V1.5.157: info = small general card
export const HISTORY = 20;
export const INFO_LIFE_MS = 20000;

/** Milliseconds until a notice goes by itself; 0 = stays until closed. */
export const autoMs = (kind: Note['kind']): number => (kind === 'info' || kind === 'stopped' ? INFO_LIFE_MS : 0);   // V1.5.157: a completed run stays until closed, like needs-you and failed; kept here so this note model stays dependency-free
/** Card opacity by age: nearly full (readable) for the first half of its time, then fading out further. */
export const ageOpacity = (age: number, life: number): number => {
  const x = life > 0 ? Math.min(1, Math.max(0, age / life)) : 0;
  return x <= 0.5 ? 1 - 0.3 * x : 0.85 - (x - 0.5) * 1.2;
};

/** Newest first, capped; an urgent notice not yet closed is never pushed out by the cap. */
export const addNote = <T extends Note>(xs: T[], n: T): T[] => {
  const all = [n, ...xs];
  let extra = all.length - HISTORY;
  for (let i = all.length - 1; i > 0 && extra > 0; i--) if (all[i].gone || autoMs(all[i].kind)) { all.splice(i, 1); extra--; }
  return all;
};
export const goneNote = <T extends Note>(xs: T[], id: number): T[] => xs.map((x) => (x.id === id ? { ...x, gone: true } : x));
/** Cards on screen, top to bottom: urgent above info, newest first in each group. */
export const shownNotes = <T extends Note>(xs: T[]): T[] => {
  const open = xs.filter((x) => !x.gone);
  return [...open.filter((x) => !autoMs(x.kind)), ...open.filter((x) => autoMs(x.kind))];
};
export const plusN = (xs: Note[]): number => Math.max(0, shownNotes(xs).length - 1);

export function selfTest(): string[] {
  const f: string[] = [];
  let xs: Note[] = [];
  xs = addNote(xs, { id: 1, kind: 'ok' }); xs = addNote(xs, { id: 2, kind: 'failed' }); xs = addNote(xs, { id: 3, kind: 'needs' });
  if (xs[0].id !== 3) f.push('newest must be first');
  if (plusN(xs) !== 2) f.push('+N must count the others');
  xs = goneNote(xs, 3);
  if (shownNotes(xs)[0].id !== 2 || plusN(xs) !== 1) f.push('a closed notice leaves the stack but stays in the list');
  if (xs.length !== 3) f.push('closed ones stay in the history');
  for (let i = 10; i < 40; i++) xs = addNote(xs, { id: i, kind: 'info' });
  if (xs.length !== HISTORY) f.push('history cap is 20');
  if (shownNotes(xs)[0].id !== 2) f.push('an open urgent notice stays, above the info ones');
  if (autoMs('ok') !== 0 || autoMs('needs') !== 0 || autoMs('failed') !== 0) f.push('completed, needs-you and failed must not auto-dismiss');
  if (autoMs('info') <= 0 || autoMs('stopped') <= 0) f.push('info and stopped auto-dismiss');
  if (ageOpacity(0, 100) !== 1 || ageOpacity(50, 100) < 0.8 || ageOpacity(100, 100) >= ageOpacity(75, 100)) f.push('age fade: full at first, readable at half, then fading');
  return f;
}
