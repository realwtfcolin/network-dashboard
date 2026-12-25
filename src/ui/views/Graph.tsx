// V1.3.1 (R7b): the Graph view. Full-canvas animated glass graph with floating panels: Right now (top left),
// Focus legend (top right), run dock (bottom centre), hover preview and the click-to-expand detail panel.
// Live by events only: vault:changed (debounced), run:line, run:exit and live; no timers that re-fetch.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { useMotionPrefs } from '../motionPrefs';
import { Toast } from '../components/Toast';
import { runExitToast } from '../notices/column';
import { projectColor } from '../tokens';
import { colorOfRun } from '../projects/runColor';
import { useRunState } from '../projects/runState';
import { buildGraph, colorOf, shapeKey, type GNode } from '../graph/model';
import { useGate, useLive } from '../graph/useLive';
import { Stage } from '../graph/Stage';
import { useAgentDots } from '../graph/agentDots';
import { Legend, RightNow } from '../graph/Panels';
import { newestStep, roleRing } from '../graph/statusModel';
import { useNeeds } from '../inbox/useInbox';
import { RunDock } from '../components/RunDock';
import { WorkerList } from '../fanout/WorkerList';
import { WorkerChips } from '../fanout/WorkerChips';
import { useFanout } from '../fanout/useFanout';
import { FANOUT_ORANGE, fanoutLook, isFanoutProject } from '../fanout/look';
import { useSelection } from '../selection';
import { Detail, HoverCard, type Spot } from '../graph/Detail';
import '../graph/graph.css';

export function Graph() {
  const { reduce: flag } = useMotionPrefs();
  const osReduce = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const reduce = flag || osReduce;
  const [toast, setToast] = useState<string | null>(null);
  const live = useLive({
    onExit: (r) => runExitToast(r, setToast),   // V1.5.160-2: no toast when a run card says it
  });
  const gate = useGate();
  const { data, steps: stepMap } = live;
  const needs = useNeeds(data);   // V1.5.126: the one source for "needs Colin" (what the Inbox lists): status box, nodes and legend
  const needNames = useMemo(() => new Set(needs.map((i) => i.project).filter(Boolean)), [needs]);
  const graph = useMemo(() => (data ? buildGraph(data) : { nodes: [] as GNode[], edges: [], areas: [] }), [data]);
  // V1.3.10: a running fan-out adds orange split/merge pulses and per-role progress rings (look only).
  const fo = useFanout();
  const look = useMemo(() => fanoutLook(fo.status, graph.nodes, 0), [fo.status, graph.nodes]);
  const steps = useMemo(() => [...stepMap.values(), ...look.steps], [stepMap, look.steps]);
  const agents = useAgentDots(stepMap);   // V1.6.14
  const shape = useMemo(() => shapeKey(graph), [graph]);
  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const dataRef = useRef(data); dataRef.current = data;
  const colorFor = useCallback((name: string) => (isFanoutProject(name) ? FANOUT_ORANGE : colorOf(dataRef.current, name)), []);
  // V1.5.57-5: the role that works right now gets a ring in its colour (cleared when the step ends).
  const hl = useMemo(() => roleRing(data, graph.nodes, newestStep(stepMap.values()), (p) => colorFor(p).base), [data, graph.nodes, stepMap, colorFor]);

  const [focus, setFocusRaw] = useState<string | null>(null);
  const { selected, setSelected } = useSelection();
  // V1.3.8: a Focus button also picks the dock's target (shared with the Projects view).
  const setFocus = useCallback((name: string | null) => { setFocusRaw(name); if (name) setSelected(name); }, [setSelected]);
  const byIdRef = useRef(byId); byIdRef.current = byId;
  const [sel, setSel] = useState<{ id: string; spot: Spot | null } | null>(null);
  const [hover, setHover] = useState<{ id: string; spot: Spot } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const spotOf = (el: HTMLElement | null): Spot | null => {
    const b = box.current;
    if (!el || !b) return null;
    const face = (el.querySelector('.gnode-face') as HTMLElement | null) || el;
    const r = face.getBoundingClientRect(), s = b.getBoundingClientRect();
    return { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height };
  };
  const onSelect = useCallback((id: string | null, el: HTMLElement | null) => {
    setHover(null);
    setSel(id ? { id, spot: spotOf(el) } : null);
    const p = id ? byIdRef.current.get(id)?.project : undefined;
    if (p) setSelected(p.name);
  }, [setSelected]);
  const onHover = useCallback((id: string | null, el: HTMLElement | null) => {
    const spot = id ? spotOf(el) : null;
    setHover(id && spot ? { id, spot } : null);
  }, []);

  useEffect(() => {
    if (!sel) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSel(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel]);

  const projects = useMemo(() => (data ? data.projects.filter((p) => !p.general).map((p) => ({ name: p.name, color: projectColor(p.name) })) : []), [data]);
  // The dock acts on the selected project (shared with Projects), else the focused project, else the first project with work.
  const rs = useRunState(data);   // V1.5.138-1
  const target = useMemo(() => {
    if (!data) return undefined;
    const real = data.projects.filter((p) => !p.general);
    return data.projects.find((p) => p.name === selected) || real.find((p) => p.name === focus) || real.find((p) => rs.has(p.name)) || real.find((p) => p.hasWork) || real[0];
  }, [data, selected, focus]);

  const workOf = (id: string) => {
    const st = steps.find((s) => s.to === id);
    if (st) return colorFor(st.project);
    const n = byId.get(id);
    return n && rs.node(n) && !n.neutral ? n.color : null;
  };
  const selNode = sel ? byId.get(sel.id) : undefined;
  const hovNode = hover && (!sel || hover.id !== sel.id) ? byId.get(hover.id) : undefined;

  return (
    <div ref={box} className="g-view">
      {graph.nodes.length > 0 && (
        <Stage nodes={graph.nodes} edges={graph.edges} areas={graph.areas} shape={shape} steps={steps} runs={rs} colorFor={colorFor} focus={focus}
          selected={sel ? sel.id : null} rings={look.rings} hl={hl} reduce={reduce} agents={agents} onSelect={onSelect} onHover={onHover} />
      )}
      {!data && <div className="g-empty">{live.error || 'Loading the vault…'}</div>}
      <RightNow needs={needs} data={data} steps={steps} feed={live.feed} nodes={graph.nodes} colorFor={colorFor} reduce={reduce} />
      <Legend needs={needNames} projects={projects} focus={focus} onFocus={setFocus} />
      <WorkerList />
      <WorkerChips project={target && !target.general ? target.name : undefined} />
      <RunDock data={data} target={target} targetColor={colorOfRun(target?.name || '')} mine={live.mine} gate={gate}
        toast={setToast} markStarted={live.markStarted} markEnded={live.markEnded} reload={live.reload} reduce={reduce} />
      <AnimatePresence>
        {hovNode && hover && <HoverCard needs={needs} key={'tip-' + hovNode.id} n={hovNode} spot={hover.spot} runs={rs} steps={steps} work={workOf(hovNode.id)}
          stageW={box.current ? box.current.clientWidth : undefined} stageH={box.current ? box.current.clientHeight : undefined} />}
      </AnimatePresence>
      <AnimatePresence>
        {selNode && sel && (
          <Detail needs={needs} key={'detail-' + selNode.id} n={selNode} spot={sel.spot} stageW={box.current ? box.current.clientWidth : 1000} data={data}
            runs={rs} steps={steps} work={workOf(selNode.id)} focus={focus} onFocus={setFocus} onClose={() => setSel(null)} />
        )}
      </AnimatePresence>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
