// V1.3.14: the brain panel of Roles & Skills: four thinking cards, the canvas (BrainCanvas engine), the Internal /
// External tabs, Pause and Reset, the collapsible legend and the hover tip. Same look and behaviour as the mockup.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Globe, Maximize2, Network } from 'lucide-react';
import type { BrainRole, BrainSkill } from '../api';
import { Segmented } from '../components/Segmented';
import { BrainEngine, type CardText, type Mode, type RingInfo, type ThinkStep } from './engine';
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
  active: boolean;   // V1.3.19: a run is active (animations play only then)
  reduce: boolean;
  ringColors: string[];
}

const CARDS = [['Task', ''], ['Role to use', ''], ['Skill to use', ''], ['Why', 'why']] as const;

function legendRows(mode: Mode, ringBg: string): [ReactNode, string][] {
  return mode === 'internal'
    ? [[<span className="o" />, 'Orange: the Assistant, and whatever it is using right now'],
       [<span className="ps" />, 'Pulse: the decision traveling Assistant, role, skill'],
       [<span className="sb1" />, 'Large glowing orb: a role (a region of the brain)'],
       [<span className="rg" style={{ background: ringBg }} />, "Ring on a role: its share of this week's usage (est.), colored by project"],
       [<span className="sb2" />, 'Small glowing orb: a skill that role uses']]
    : [[<span className="o" />, 'Orange: the Assistant, and the skill it is using right now'],
       [<span className="ps" />, 'Pulse: the decision traveling Assistant, plugin, skill'],
       [<span className="bx" />, 'Slab: a plugin package (6 per rack, new racks appear as you add more)'],
       [<span className="blk" />, 'Block on a slab: a skill from that plugin'],
       [<span className="em" />, 'Dashed outline: a free plugin bay or skill slot (8 per plugin)']];
}

export function BrainPanel(p: Props) {
  const host = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), eng = useRef<BrainEngine | null>(null);
  const P = useRef(p); P.current = p;
  const [cards, setCards] = useState<{ stage: number | null; d: CardText | null; live: boolean }>({ stage: null, d: null, live: false });
  const [tip, setTip] = useState<{ n: BNode; x: number; y: number; w: number; h: number } | null>(null);
  const [play, setPlay] = useState(true);
  const [legOpen, setLegOpen] = useState(true);
  const [style, setStyle] = useState<BrainStyle>(() => readStyle());

  useEffect(() => {
    const e = new BrainEngine(cv.current!, host.current!, {
      reduce: () => P.current.reduce,
      ring: (r) => P.current.ring(r),
      onSelect: (id) => P.current.onSelect(id),
      onHover: (n, x, y) => setTip(n ? { n, x, y, w: e.cam.W, h: e.cam.H } : null),
      onCards: (stage, d, live) => setCards((c) => (c.stage === stage && c.live === live && (!d || d === c.d) ? c : { stage, d: d || c.d, live })),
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
  useEffect(() => { if (p.liveKey) eng.current?.restart(200); }, [p.liveKey]);

  const togglePlay = () => { const on = !play; setPlay(on); eng.current?.setPlay(on); if (!on) setCards((c) => ({ ...c, stage: null })); };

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
      <div className="br-side">
      <div className={`br-leg glass ${legOpen ? '' : 'shut'}`}>
        <button type="button" className="lh" aria-expanded={legOpen} onClick={() => setLegOpen(!legOpen)}>What you are seeing<i>⌃</i></button>
        {legOpen && legendRows(p.mode, ringBg).map(([g, t]) => <div className="li" key={t}><div className="gl">{g}</div><span>{t}</span></div>)}
      </div>
      <div className="br-steps" aria-live="polite">
        <div className="br-src">{play ? (cards.live ? <><b>Live</b> · the step running right now</> : (p.active ? 'A run is active · waiting for its next step' : 'Idle · the brain animates while a run is active')) : 'Thinking paused'}</div>
        {CARDS.map(([label, cls], i) => {
          const on = cards.stage != null && i <= cards.stage, cur = cards.stage === i;
          return (
            <div key={label} className={`br-card ${cls} ${on ? 'on' : ''} ${cur ? 'cur' : ''}`}>
              <div className="lb">{label}</div>
              <div className="bt">{cards.d ? cards.d[i] : ''}</div>
              {i === 1 && <div className="bs">{cards.d ? cards.d[4] : ''}</div>}
            </div>
          );
        })}
      </div>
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
