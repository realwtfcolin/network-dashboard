// V1.3.14: the brain panel of Roles & Skills: the run's vertical progress (V1.5.121), the canvas (BrainCanvas engine), the Internal /
// External tabs, Pause and Reset, the legend (top left, V1.6.7) and the hover tip. V1.5.125: the canvas fills the panel.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Globe, Maximize2, Network } from 'lucide-react';
import type { BrainRole, BrainSkill } from '../api';
import { Avatars } from '../core';
import { Segmented } from '../components/Segmented';
import { BrainEngine, type Mode, type RingInfo, type ThinkStep } from './engine';
import { readStyle, saveStyle, type BrainStyle } from './brainStyle';
import type { BNode } from './scene';

interface Props {
  roles: BrainRole[]; skills: BrainSkill[];
  mode: Mode; onMode: (m: Mode) => void;
  sel: string | null; hov: string | null; onSelect: (id: string) => void;
  ring: (role: string) => RingInfo | null;
  roleLine: (role: string) => string;
  nextStep: (mode: Mode) => ThinkStep | null;
  liveKey: string;
  side: ReactNode;   // V1.5.121: the live run progress, on the left
  active: boolean;   // V1.3.19: a run is active (animations play only then)
  reduce: boolean;
  ringColors: string[];
}

// V1.5.133: the Assistant's own avatar, as on its centre node; the plain orange dot stays if it cannot be drawn.
function AssistantIcon() {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    try { if (Avatars && el.current) { el.current.replaceChildren(Avatars.get('assistant', 16)); el.current.className = 'av'; } } catch { /* keep the dot */ }
  }, []);
  return <span className="o" ref={el} />;
}

function legendRows(mode: Mode, ringBg: string): [ReactNode, string][] {
  return mode === 'internal'
    ? [[<AssistantIcon />,'Orange: the Assistant. The project colour marks what the run is using'],
       [<span className="ps" />, 'Pulse (only during a run): Assistant, role, skill of the current step'],
       [<span className="sb1" />, 'Large glowing orb: a role (a region of the brain)'],
       [<span className="rg" style={{ background: ringBg }} />, "Ring on a role: its share of this week's usage (est.), colored by project"],
       [<span className="sb2" />, 'Small glowing orb: a skill that role uses']]
    : [[<AssistantIcon />,'Orange: the Assistant. The project colour marks the plugin skill in use'],
       [<span className="ps" />, 'Pulse (only during a run): Assistant, plugin, skill of the current step'],
       [<span className="bx" />, 'Slab: a plugin package (6 per rack, new racks appear as you add more)'],
       [<span className="blk" />, 'Block on a slab: a skill from that plugin'],
       [<span className="em" />, 'Dashed outline: a free plugin bay or skill slot (8 per plugin)']];
}

export function BrainPanel(p: Props) {
  const host = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), eng = useRef<BrainEngine | null>(null);
  const P = useRef(p); P.current = p;
  const [tip, setTip] = useState<{ n: BNode; x: number; y: number; w: number; h: number } | null>(null);
  const [play, setPlay] = useState(true);
  const [style, setStyle] = useState<BrainStyle>(() => readStyle());

  useEffect(() => {
    const e = new BrainEngine(cv.current!, host.current!, {
      reduce: () => P.current.reduce,
      ring: (r) => P.current.ring(r),
      onSelect: (id) => P.current.onSelect(id),
      onHover: (n, x, y) => setTip(n ? { n, x, y, w: e.cam.W, h: e.cam.H } : null),
      nextStep: (m) => P.current.nextStep(m),
      active: () => P.current.active,
    });
    eng.current = e;
    return () => { e.destroy(); eng.current = null; };
  }, []);
  useEffect(() => { eng.current?.setData(p.roles, p.skills); }, [p.roles, p.skills]);
  useEffect(() => { eng.current?.setMode(p.mode); }, [p.mode]);
  useEffect(() => { if (eng.current) eng.current.style = style; }, [style]);
  useEffect(() => { eng.current?.setSel(p.sel); }, [p.sel]);
  useEffect(() => { eng.current?.setHov(p.hov); }, [p.hov]);
  useEffect(() => { eng.current?.restart(200); }, [p.liveKey]);

  const togglePlay = () => { const on = !play; setPlay(on); eng.current?.setPlay(on); };

  let tipBody: ReactNode = null;
  if (tip) {
    const n = tip.n;
    const text = n.type === 'role' ? <>{n.role?.d}<br />{p.roleLine(n.name)}</>
      : n.type === 'skill' || n.type === 'blade' ? <>{n.skill?.d}<br />Most used by {n.rs?.[0]}</>
      : n.type === 'unit' ? <>{n.d}</> : <>Colin&apos;s one Assistant. It decides which role and skill to use.</>;
    const left = tip.x + 16 > tip.w - 240 ? tip.x - 236 : tip.x + 16;
    tipBody = <div className="br-tip glass" style={{ left, top: Math.max(8, Math.min(tip.h - 90, tip.y - 10)) }}><b>{n.name}</b>{text}</div>;
  }

  const ringBg = p.ringColors.length
    ? `conic-gradient(${p.ringColors.map((c, i) => `${c} ${(i / p.ringColors.length) * 80}% ${((i + 1) / p.ringColors.length) * 80}%`).join(',')}, rgba(255,255,255,.1) 80%)`
    : 'conic-gradient(rgba(255,255,255,.5) 0 60%, rgba(255,255,255,.1) 60%)';

  return (
    <div className="br-panel glass">
      <div className="br-left">
        <div className="br-leg glass">
          <h2 className="lh">What you are seeing</h2>
          {legendRows(p.mode, ringBg).map(([g, t]) => <div className="li" key={t}><div className="gl">{g}</div><span>{t}</span></div>)}
        </div>
        <div className="br-side">{p.side}</div>
      </div>
      <div className="br-3d" ref={host}>
        <canvas ref={cv} aria-label="The Assistant's brain: roles and skills in 3D" />
        <div className="br-mode">
          <Segmented<Mode> ariaLabel="Brain view" value={p.mode} onChange={p.onMode}
            options={[{ value: 'internal', label: 'Internal · vault' }, { value: 'external', label: 'External · plugins' }]} />
        </div>
        <div className="br-ctl glass">
          <button type="button" className="btn" onClick={togglePlay}>{play ? 'Pause thinking' : 'Resume thinking'}</button>
          <button type="button" data-qa="safe" className="btn" title="Reset view" aria-label="Reset view" onClick={() => eng.current?.resetView()}><Maximize2 size={14} strokeWidth={1.8} /></button>
        </div>
        {p.mode === 'internal' && (
          <div className="br-style">
            <Segmented<BrainStyle> ariaLabel="Brain style" value={style} onChange={(v) => { setStyle(v); saveStyle(v); }}
              options={[{ value: 'wire', label: <><Globe size={14} /><span>Wireframe</span></>, title: 'Wireframe: fold lines', ariaLabel: 'Wireframe' },
                { value: 'neural', label: <><Network size={14} /><span>Neural</span></>, title: 'Neural: points and links', ariaLabel: 'Neural' }]} />
          </div>
        )}
        <div className="br-hint">Drag to rotate · shift-drag to pan · scroll to zoom · double-click to reset · click a node</div>
        {tipBody}
      </div>
    </div>
  );
}
