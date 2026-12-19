// V1.3.13: pure helpers for the run-end notice and the "Fix this issue" pop-up. They follow the same rules as the
// old dashboard: src/core/exitword.js (how a run ended, from the report's Result line) and src/core/failreport.js
// (FAILED steps; a checkpoint-tag failure is not a real problem). No I/O here.

export type RunKind = 'ok' | 'needs' | 'stopped' | 'failed';

/** exitword.js fromResult: "OK. ...", "NEEDS YOU. ...", "Stopped by you. ...", anything else is failed. */
export function kindOf(result: string): RunKind {
  const s = String(result || '').trim();
  if (/^ok\b/i.test(s)) return 'ok';
  if (/^(needs you|stopped: needs you)/i.test(s) || /^(ended|stopped|finished)?[^a-z]*(\(|: ?)needs you/i.test(s) || /^run until done (stopped|ask): needs you/i.test(s)) return 'needs';
  if (/^stopped by you/i.test(s)) return 'stopped';
  return 'failed';
}

const WORD: Record<RunKind, string> = { ok: 'OK', needs: 'needs you: see Owner Inbox', stopped: 'Stopped by you', failed: 'failed' };
/** exitword.js finishLine. */
export const finishLine = (name: string, kind: RunKind) => `Run finished: ${name} (${WORD[kind]})`;

/** The plain sentence for the toast: what happened, in words Colin can read at a glance. */
export function plainSentence(name: string, kind: RunKind, plain: string): string {
  const lead = { ok: `${name} finished.`, needs: `${name} finished and needs you.`, stopped: `${name} was stopped by you.`, failed: `${name} failed.` }[kind];
  const rest = String(plain || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/).slice(0, 1).join(' ');
  return rest && !rest.startsWith(lead) ? `${lead} ${rest}`.slice(0, 220) : lead;
}

const clean = (s: string, n: number) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The problems in a Round Report, one plain line each (failed steps, then parked or left items). Empty when there are none. */
export function problemsOf(text: string): string[] {
  const t = String(text || '');
  const out: string[] = [];
  for (const m of t.matchAll(/^###\s+FAILED:\s*(.+)\n([\s\S]*?)(?=^###\s|(?![\s\S]))/gm)) {
    if (/checkpoint tag|git tag failed/i.test(m[1] + ' ' + m[2])) continue;
    const err = (m[2].split('\n').map((l) => l.trim()).find((l) => l) || '').replace(/\\n/g, ' ');
    out.push(`Step failed: ${clean(m[1], 80)}${err ? '. ' + clean(err, 160) : ''}`);
  }
  for (const m of t.matchAll(/^\s*(?:[-*]\s*)?(Parked|Left):\s*(.+)$/gim)) out.push(`${m[1] === 'Left' ? 'Left undone' : 'Parked, needs you'}: ${clean(m[2], 160)}`);
  const result = clean((t.match(/\*\*Result:\*\*\s*(.+)/) || [, ''])[1], 200);
  if (!out.length && result && kindOf(result) !== 'ok') out.push(result);
  return [...new Set(out)].slice(0, 8);
}
