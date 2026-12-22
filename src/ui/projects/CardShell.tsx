// V1.5.58: one card shell for the General tasks side: the same look as every project card (initials avatar, title, status line,
// stat rows, the two usage bars). General tasks, the Nightly vault check and the Debugger are three separate cards that use it
// (the project cards are drawn by Projects.tsx with the same classes). No GitHub row, no queue list.
// V1.5.64: the shell behaves like a project card too: a click picks it as the run dock's target (selection highlight, keyboard
// Enter/Space), a run shows the working animation, and the usage bars sit directly under the usage rows (children go above them).
import { createContext, Fragment, useContext, type CSSProperties, type ReactNode } from 'react';
import { pct, usageTip, type UsageNums } from './model';
import { NEUTRAL_COLOR, type ProjectColor } from '../tokens';
import { FoldButton, useFolded } from './fold';   // V1.5.81

/** V1.5.96: usage per card title (the category on the Usage Log lines); no entry = the dash stays. */
export const CardUsage = createContext<Map<string, UsageNums> | null>(null);

export interface ShellRow { label: string; value: ReactNode; title?: string }

export function CardShell({ title, ic, status, statusKind = 'idle', rows, children, index = 0, reduce = false, accent = NEUTRAL_COLOR, usageNote = 'No usage reading for this card yet',selected = false, running = false, onSelect, pick }: {
  title: string; ic: string; status: string; statusKind?: string; rows: ShellRow[]; children?: ReactNode; index?: number; reduce?: boolean; accent?: ProjectColor; usageNote?: string;
  selected?: boolean; running?: boolean; onSelect?: () => void; pick?: string;
}) {
  const c = accent;   // only the colour differs between the three task cards (V1.5.58); General tasks passes nothing = neutral
  const style = { '--c': c.base, '--t': c.tint, animationDelay: reduce ? '0ms' : `${index * 90}ms` } as CSSProperties;
  const clickable = !!onSelect;
  const folded = useFolded(title);
  const u = useContext(CardUsage)?.get(title);
  const tip = u ? usageTip(u) : usageNote;
  const fill = (n: number | null | undefined) => (running ? '100%' : `${Math.min(100, Math.max(0, n || 0))}%`);
  return (
    <div className={`glass pcard pcard-aux${running ? ' is-working' : ''}${selected ? ' sel' : ''}${folded ? ' folded' : ''}${reduce ? ' still' : ''}`} style={style}
      {...(clickable ? { role: 'button', tabIndex: 0, 'aria-pressed': selected, title: pick || `Pick ${title} as the run dock's target`,
        onClick: onSelect, onKeyDown: (e: React.KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect!(); } } } : { onClick: (e: React.MouseEvent) => e.stopPropagation() })}>
      <div className="pcard-hd">
        <div className="pcard-ic">{ic}</div>
        <div className="min-w-0 pcard-tt">
          <h3>{title}</h3>
          <div className={`pcard-st st-${statusKind}`} title={status}>{status}</div>
        </div>
        <FoldButton name={title} folded={folded} />
      </div>
      <div className="pcard-body" inert={folded ? true : undefined}><div className="pcard-in">
      <dl>
        {rows.map((r) => (<Fragment key={r.label}><dt>{r.label}</dt><dd title={r.title}>{r.value}</dd></Fragment>))}
        <dt>Usage this week</dt><dd title={tip}>{pct(u?.week)}</dd>
        <dt>Avg per 5-hour window</dt><dd title={tip}>{pct(u?.avgFive)}</dd>
      </dl>
      <div className={`pcard-bar${running ? ' run' : ''}`} title={running ? 'Running' : tip}><i style={{ width: fill(u?.week) }} /><b className="pcard-bl">wk</b></div>
      <div className={`pcard-bar five${running ? ' run' : ''}`} title={running ? 'Running' : tip}><i style={{ width: fill(u?.avgFive) }} /><b className="pcard-bl">5h</b></div>
      {children}
      </div></div>
    </div>
  );
}
