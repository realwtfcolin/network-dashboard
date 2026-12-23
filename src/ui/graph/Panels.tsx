// V1.3.1 (R7b): floating glass panels over the graph: "Right now" (top left) and the Focus legend (top right, V1.5.126: one entry per row).
// V1.5.57-4: the Right now panel is now the status box (StatusBox.tsx, data from statusModel.ts); refreshes on events only.
import type { ProjectColor } from '../tokens';
import type { InboxItem } from '../inbox/inboxModel';
import type { FeedItem } from './useLive';
import type { GNode, LiveStep, VaultData } from './model';
import { StatusBox } from './StatusBox';

export function RightNow(p: { needs: InboxItem[]; data: VaultData | null; steps: LiveStep[]; feed: FeedItem[]; nodes: GNode[]; colorFor: (p: string) => ProjectColor; reduce: boolean }) {
  return <StatusBox {...p} />;
}

// V1.5.121: `pick` = the Roles & Skills tab uses it only to choose the run bar's target (no All, no unpick).
// V1.5.126: `needs` = projects with an open Inbox item (useNeeds): a small amber mark after the name.
export function Legend({ projects, focus, onFocus, pick, needs }: { needs?: ReadonlySet<string>; projects: { name: string; color: ProjectColor }[]; focus: string | null; onFocus: (p: string | null) => void; pick?: boolean }) {
  if (!projects.length) return null;
  return (
    <nav className="glass g-legend" aria-label={pick ? 'Pick a target' : 'Focus on a project'}>
      {!pick && <button type="button" data-qa="safe" className={focus === null ? 'on' : ''} onClick={() => onFocus(null)} title="Show every project">
        <i style={{ background: 'rgba(255,255,255,.7)' }} />All
      </button>}
      {projects.map((p) => (
        <button key={p.name} type="button" data-qa="safe" className={focus === p.name ? 'on' : ''} title={pick ? `Target: ${p.name}` :`Focus on ${p.name} (dims the others)`}
          onClick={() => onFocus(!pick && focus === p.name ? null : p.name)}>
          <i style={{ background: p.color.base }} /><span className="g-legend-n">{p.name}</span>
          {needs?.has(p.name) && <b className="g-legend-need" role="img" aria-label="needs you" title="Has an open Inbox item" />}
        </button>
      ))}
    </nav>
  );
}
