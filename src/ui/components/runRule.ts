// V1.5.5: the one rule for the run bar on every card and dock. Auto run (hold) and its "(hold for auto)" hint exist only
// when more than one thing is queued; with exactly one the button is a plain "Run round" and a hold behaves as one click.
// count: items queued for the target (a project: open rounds counting CURRENT ROUND; General tasks: waiting tasks);
// null = not known yet (treated as "more than one" for a project with a current round, so Auto never disappears by accident).
export interface RunRule { many: boolean; hint: string; title: string; aria: string }

export function runRule(count: number | null, general: boolean): RunRule {
  // V1.5.15: General tasks follow the same rule as projects (count = waiting tasks); a hold starts the task Auto loop (taskAuto.ts).
  const many = count === null || count > 1;
  const what = general ? 'one task' : 'one round';
  return many
    ? { many, hint: ' (hold for auto)', title: `Click to run ${what}. Hold to turn on Auto run.`, aria: `Click to run ${what}. Hold to turn on Auto run.` }
    : { many, hint: '', title: `Click to run ${what}.`, aria: `Run ${what}.` };
}

/** How many are queued for a project: the open rounds, plus CURRENT ROUND when the list (capped) does not hold it. */
export function queuedCount(rows: { id: string }[] | undefined, current: string | undefined): number | null {
  if (!rows) return null;
  const cur = current && !/^(none|n\/a|na)$/i.test(current) ? current : '';
  return rows.length + (cur && !rows.some((r) => r.id === cur) ? 1 : 0);
}

export function selfTest(): string[] {
  const f: string[] = [];
  if (!runRule(3, false).many || runRule(3, false).hint !== ' (hold for auto)') f.push('3 queued');
  if (runRule(1, false).many || runRule(1, false).hint || /hold/i.test(runRule(1, false).title + runRule(1, false).aria)) f.push('1 queued');
  if (runRule(0, false).many) f.push('0 queued');
  if (runRule(null, false).many !== true) f.push('unknown');
  if (!runRule(2, true).many || runRule(2, true).hint !== ' (hold for auto)' || !/Hold to turn on Auto run/.test(runRule(2, true).title) || !/one task/.test(runRule(2, true).title)) f.push('2 tasks hold');
  if (runRule(1, true).many || runRule(1, true).hint) f.push('1 task plain');  if (queuedCount([{ id: 'A' }, { id: 'B' }], 'A') !== 2 || queuedCount([{ id: 'A' }], 'B') !== 2 || queuedCount([], 'none') !== 0 || queuedCount(undefined, 'A') !== null) f.push('count');
  return f;
}
