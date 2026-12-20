// V1.5.58: one card shell for the General tasks side: the same look as every project card (initials avatar, title, status line,
// stat rows, the two usage bars). General tasks, the Nightly vault check and the Debugger are three separate cards that use it
// (the project cards are drawn by Projects.tsx with the same classes). No GitHub row, no queue list.
import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { NEUTRAL_COLOR, type ProjectColor } from '../tokens';

export interface ShellRow { label: string; value: ReactNode; title?: string }

export function CardShell({ title, ic, status, statusKind = 'idle', rows, children, index = 0, reduce = false, accent = NEUTRAL_COLOR, usageNote = 'Usage is not tracked separately for this card yet' }: {
  title: string; ic: string; status: string; statusKind?: string; rows: ShellRow[]; children?: ReactNode; index?: number; reduce?: boolean; accent?: ProjectColor; usageNote?: string;
}) {
  const c = accent;   // only the colour differs between the three task cards (V1.5.58); General tasks passes nothing = neutral
  const style = { '--c': c.base, '--t': c.tint, animationDelay: reduce ? '0ms' : `${index * 90}ms` } as CSSProperties;
  return (
    <div className={`glass pcard pcard-aux${reduce ? ' still' : ''}`} style={style} onClick={(e) => e.stopPropagation()}>
      <div className="pcard-hd">
        <div className="pcard-ic">{ic}</div>
        <div className="min-w-0">
          <h3>{title}</h3>
          <div className={`pcard-st st-${statusKind}`} title={status}>{status}</div>
        </div>
      </div>
      <dl>
        {rows.map((r) => (<Fragment key={r.label}><dt>{r.label}</dt><dd title={r.title}>{r.value}</dd></Fragment>))}
        <dt>Usage this week</dt><dd title={usageNote}>—</dd>
        <dt>Avg per 5-hour window</dt><dd title={usageNote}>—</dd>
      </dl>
      {children}
      <div className="pcard-bar" title={usageNote}><i style={{ width: '0%' }} /><b className="pcard-bl">wk</b></div>
      <div className="pcard-bar five" title={usageNote}><i style={{ width: '0%' }} /><b className="pcard-bl">5h</b></div>
    </div>
  );
}
