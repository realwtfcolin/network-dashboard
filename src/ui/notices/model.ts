// V1.5.24-3/-4: pure notice list model. Newest first, history capped, needs-you and failed stay until dismissed.
export interface Note { id: number; kind: 'ok' | 'needs' | 'stopped' | 'failed'; gone?: boolean }
export const HISTORY = 20;
export const SHOW_MS = 9000;

export const addNote = <T extends Note>(xs: T[], n: T): T[] => [n, ...xs].slice(0, HISTORY);
export const goneNote = <T extends Note>(xs: T[], id: number): T[] => xs.map((x) => (x.id === id ? { ...x, gone: true } : x));
export const shownNotes = <T extends Note>(xs: T[]): T[] => xs.filter((x) => !x.gone);
export const plusN = (xs: Note[]): number => Math.max(0, shownNotes(xs).length - 1);
/** Milliseconds until a notice goes by itself; 0 = stays until dismissed or opened. */
export const autoMs = (kind: Note['kind']): number => (kind === 'ok' || kind === 'stopped' ? SHOW_MS : 0);   // = notify.ts levelOfKind / fadeMs (info fades, urgent stays); kept here so this note model stays dependency-free

export function selfTest(): string[] {
  const f: string[] = [];
  let xs: Note[] = [];
  xs = addNote(xs, { id: 1, kind: 'ok' }); xs = addNote(xs, { id: 2, kind: 'failed' }); xs = addNote(xs, { id: 3, kind: 'needs' });
  if (xs[0].id !== 3) f.push('newest must be first');
  if (plusN(xs) !== 2) f.push('+N must count the others');
  xs = goneNote(xs, 3);
  if (shownNotes(xs)[0].id !== 2 || plusN(xs) !== 1) f.push('a dismissed notice leaves the pill but stays in the list');
  if (xs.length !== 3) f.push('dismissed ones stay in the history');
  for (let i = 10; i < 40; i++) xs = addNote(xs, { id: i, kind: 'ok' });
  if (xs.length !== HISTORY) f.push('history cap is 20');
  if (autoMs('needs') !== 0 || autoMs('failed') !== 0) f.push('needs-you and failed must not auto-dismiss');
  if (autoMs('ok') <= 0 || autoMs('stopped') <= 0) f.push('passed and stopped auto-dismiss');
  return f;
}
