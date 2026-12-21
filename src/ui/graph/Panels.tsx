// V1.3.1 (R7b): floating glass panels over the graph: "Right now" (top left) and the Focus legend (bottom left).
// V1.5.57-4: the Right now panel is now the status box (StatusBox.tsx, data from statusModel.ts); refreshes on events only.
import type { ProjectColor } from '../tokens';
import type { FeedItem } from './useLive';
import type { GNode, LiveStep, VaultData } from './model';
import { StatusBox } from './StatusBox';

export function RightNow(p: { data: VaultData | null; steps: LiveStep[]; feed: FeedItem[]; nodes: GNode[]; colorFor: (p: string) => ProjectColor; reduce: boolean }) {
  return <StatusBox {...p} />;
}

export function Legend({ projects, focus, onFocus }: { projects: { name: string; color: ProjectColor }[]; focus: string | null; onFocus: (p: string | null) => void }) {
  if (!projects.length) return null;
  return (
    <nav className="glass g-legend" aria-label="Focus on a project">
      <button type="button" data-qa="safe" className={focus === null ? 'on' : ''} onClick={() => onFocus(null)} title="Show every project">
        <i style={{ background: 'rgba(255,255,255,.7)' }} />All
      </button>
      {projects.map((p) => (
        <button key={p.name} type="button" data-qa="safe" className={focus === p.name ? 'on' : ''} title={`Focus on ${p.name} (dims the others)`}
          onClick={() => onFocus(focus === p.name ? null : p.name)}>
          <i style={{ background: p.color.base }} />{p.name}
        </button>
      ))}
    </nav>
  );
}
