// V1.5.87-1: the shared "Current task" row (one ellipsized line + count badge button). Used by the Debugging tasks card and the General tasks card.
import { useState, type ReactNode } from 'react';
import { Modal } from '../components/Modal';

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const stop = (e: { stopPropagation(): void }) => e.stopPropagation();

/** Trim `Handle this open handoff from X: ...` down to its In short sentence (or the text after the colon). */
export function taskLine(text: string): string {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const m = /In short:?\s*(.+?)(?:\.\s|\.$|$)/i.exec(t);
  if (m && m[1]) return m[1].trim();
  return t.replace(/^Handle this open handoff from [^:]*:\s*/i, '');
}

export function CurrentTask({ line, title, n, noun, empty, onAll }: { line: string; title?: string; n: number; noun: string; empty: string; onAll: () => void }) {
  return (
    <span className="dbc-cur" onClick={stop} onKeyDown={stop}>
      <span className="dbc-ct" title={title}>{line ? short(line, 60) : empty}</span>
      {n > 0 && <button type="button" className="dbc-n" aria-label={`Show all ${n} ${noun}s`} title={`${n} open ${noun}${n === 1 ? '' : 's'}: show the list`} onClick={onAll}>{n > 99 ? '99+' : n}</button>}
    </span>
  );
}

/** General tasks card row: first waiting task + badge opening the list pop-up. `running` = a General task is going. */
export function GeneralCurrentTask({ tasks }: { tasks: { text: string }[] }): ReactNode {
  const [all, setAll] = useState(false);
  const n = tasks.length;
  return (
    <>
      <CurrentTask line={n ? taskLine(tasks[0].text) : ''} title={n ? tasks[0].text : 'None'} n={n} noun="general task" empty="None" onAll={() => setAll(true)} />
      <Modal open={all} onClose={() => setAll(false)} title={`General tasks: ${n} open`} width={560}>
        <div className="dbc dbc-all dbc-pop">{tasks.map((t, i) => <div className="dbc-row" key={i}><div className="dbc-t" title={t.text}>{taskLine(t.text)}</div></div>)}</div>
      </Modal>
    </>
  );
}
