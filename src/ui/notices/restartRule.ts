// V1.5.11-3: should a finished run show "The UI was updated. Restart the dashboard to see the changes."?
// Yes when dist-ui was built after this window started and that build was not already shown (once per build, so once per
// finished round that rebuilt the UI). No note when dist-ui is missing or older than the window.
export const RESTART_TEXT = 'The UI was updated. Restart the dashboard to see the changes.';

export function needsRestart(builtAt: number | undefined, startedAt: number, shown: number): boolean {
  const b = Number(builtAt) || 0;
  return b > 0 && b > startedAt && b !== shown;
}

export function selfTest(): string[] {
  const f: string[] = [];
  if (!needsRestart(2000, 1000, 0)) f.push('a build newer than the window must show the note');
  if (needsRestart(500, 1000, 0)) f.push('a build older than the window must not show the note');
  if (needsRestart(0, 1000, 0) || needsRestart(undefined, 1000, 0)) f.push('no dist-ui must not show the note');
  if (needsRestart(2000, 1000, 2000)) f.push('the same build must show the note only once');
  if (!needsRestart(3000, 1000, 2000)) f.push('a newer build after a shown one must show the note again');
  return f;
}
