// V1.3.1 (R7b): one graph node: frosted-glass circle with the real avatar (src/renderer/art/avatars.js, unchanged),
// a project-color ring for project nodes, a breathing ring while its agent works and a ripple when work arrives.
// Its position is written as a transform by the Stage loop (no React render per frame).
import { memo, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { Avatars } from '../core';
import type { ProjectColor } from '../tokens';
import type { GNode } from './model';

interface Props {
  n: GNode;
  work: ProjectColor | null;
  dim: boolean;
  sel: boolean;
  ripple: string;
  progress?: number;
  hl?: string;   // V1.5.57-5: ring colour while this role works (V1.5.41 keeps the orange working border)
  reduce: boolean;
  register: (id: string, el: HTMLDivElement | null) => void;
  onDown: (id: string, e: PointerEvent<HTMLDivElement>) => void;
  onHover: (id: string | null) => void;
  onPick: (id: string) => void;
}

export const GraphNode = memo(function GraphNode({ n, work, dim, sel, ripple, progress, hl, reduce, register, onDown, onHover, onPick }: Props) {
  const face = useRef<HTMLDivElement>(null);
  const d = n.r * 2;
  useLayoutEffect(() => {
    const el = face.current;
    if (!el) return;
    try {
      if (!Avatars) throw new Error('no avatars');
      const svg = Avatars.get(n.avatar, Math.round(d - 10), n.neutral ? null : { color: n.color.base });
      svg.setAttribute('aria-hidden', 'true');
      el.replaceChildren(svg);
    } catch { el.textContent = n.label.slice(0, 2).toUpperCase(); }
  }, [n.avatar, d, n.neutral, n.color.base, n.label]);
  const c = work || n.color;
  const style = { '--c': c.base,'--t': c.tint } as CSSProperties;
  const box = { width: d, height: d, left: -n.r, top: -n.r };
  const cls = `gnode${n.neutral ? '' : ' proj'}${work ? ' working' : ''}${dim ? ' dim' : ''}${sel ? ' sel' : ''}`;
  return (
    <div
      ref={(el) => register(n.id, el)}
      className={cls}
      style={style}
      role="button"
      tabIndex={0}
      aria-label={`${n.label}${work ? ', working' : ''}`}
      onPointerDown={(e) => onDown(n.id, e)}
      onPointerEnter={() => onHover(n.id)}
      onPointerLeave={() => onHover(null)}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(n.id); } }}
    >
      <span className={`gnode-ring${work ? ' is-working' : ''}`} style={{ width: d + 8, height: d + 8, left: -n.r - 4, top: -n.r - 4 }} />
      {hl && <span className="gnode-hl" style={{ width: d + 16, height: d + 16, left: -n.r - 8, top: -n.r - 8, borderColor: hl }} aria-hidden="true" />}
      {progress !== undefined && <span className="gnode-prog" style={{ width: d + 14, height: d + 14, left: -n.r - 7, top: -n.r - 7, '--p': `${Math.round(progress * 360)}deg`, '--fo': '#FF9F43' } as CSSProperties} role="progressbar" aria-label="Worker progress" aria-valuenow={Math.round(progress * 100)} />}
      <div ref={face} className="gnode-face" style={box} />
      {ripple && !reduce && <span key={ripple} className="gnode-ripple" style={box} />}
      <span className="gnode-lab" style={{ top: n.r + 9 }}>{n.label}</span>
      {n.project && n.project.paused && !n.project.running && <span className="gnode-paused" style={{ bottom: n.r + 6 }} title="Paused: Resume from the run dock">Paused</span>}
    </div>
  );
});
