// V1.3.0 (R7a): app shell. Slim icon sidebar (Overview, Projects, Graph, Reports; Reduce motion and Setup at the bottom),
// top bar (view title, Live, Claude presence placeholder, usage placeholder) and animated view switching.
import { useEffect, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { api, isRemote } from './api';
import { Setup } from './views/Setup';
import { AnimatePresence, motion } from 'motion/react';
import { Admin } from './views/Admin';
import { Brain, FileText, TerminalSquare, FolderKanban, LayoutDashboard, Maximize2, Minimize2, Network, Settings, Waves, type LucideProps } from 'lucide-react';
import { Roles } from './views/Roles';
import { useMotionPrefs } from './motionPrefs';
import { Placeholder } from './Placeholder';
import { Graph } from './views/Graph';
import { Overview } from './views/Overview';
import { Projects } from './views/Projects';
import { Reports } from './views/Reports';
import { SelectionProvider } from './selection';
import { RunNotices } from './notices/RunNotices';
import { ColinNotice } from './notices/ColinNotice';
import { ViewBoundary } from './ViewBoundary';
import { Chip } from './components/Chip';
import { ClaudeChip } from './components/ClaudeChip';
import { springs } from './tokens';
import { ConnectionBanner, ConnectionChip, SignOutButton } from './remote/ConnectionStatus';
import { BeepToggle } from './remote/TabNotice';

type View = 'Overview' | 'Projects' | 'Graph' | 'Roles & Skills' | 'Reports' | 'Admin' | 'Setup';
const MAIN: { view: View; Icon: ComponentType<LucideProps> }[] = [
  { view: 'Overview', Icon: LayoutDashboard },
  { view: 'Projects', Icon: FolderKanban },
  { view: 'Graph', Icon: Network },
  { view: 'Roles & Skills', Icon: Brain },   // V1.3.14
  { view: 'Reports', Icon: FileText },
  { view: 'Admin', Icon: TerminalSquare },   // V1.3.15: Console, History, Controls
];
const ICON = { size: 21, strokeWidth: 1.7 };

function NavButton({ on, tip, onClick, children }: { on: boolean; tip: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" data-qa="safe" className={`nav-btn ${on ? 'on' : ''}`} data-tip={tip} aria-label={tip} aria-pressed={on} onClick={onClick}>
      {on && <motion.span layoutId="nav-on" className="nav-on" transition={springs.slide} />}
      {on && <motion.span layoutId="nav-bar" className="nav-bar" transition={springs.slide} />}
      <span className="relative z-[1]">{children}</span>
    </button>
  );
}

// V1.3.4: the top bar is the window's drag area (title bar is hidden); interactive pieces opt out.
const DRAG = { WebkitAppRegion: 'drag' } as CSSProperties;
const NO_DRAG = { WebkitAppRegion: 'no-drag' } as CSSProperties;

// Full screen = the viewport is as big as the screen. Then the native caption buttons are gone and the bar needs no gap.
const viewportIsScreen = () => window.innerWidth >= screen.width - 1 && window.innerHeight >= screen.height - 1;
function useIsFull() {
  const [f, setF] = useState(viewportIsScreen);
  useEffect(() => {
    const u = () => setF(viewportIsScreen());
    window.addEventListener('resize', u);
    api.onFullscreenChanged(() => setTimeout(u, 60));
    return () => window.removeEventListener('resize', u);
  }, []);
  return f;
}

function FullscreenButton() {
  const [full, setFull] = useState(true);   // the new UI window opens full screen
  useEffect(() => { api.onFullscreenChanged(setFull); }, []);
  const tip = full ? 'Exit full screen' : 'Full screen';
  return (
    <button type="button" className="nav-btn" style={{ ...NO_DRAG, width: 34, height: 34 }} data-tip={tip} title={tip} aria-label={tip}
      onClick={() => { void api.toggleFullscreen().then((on) => { if (typeof on === 'boolean') setFull(on); }); }}>
      <span className="relative z-[1]">{full ? <Minimize2 size={17} strokeWidth={1.7} /> : <Maximize2 size={17} strokeWidth={1.7} />}</span>
    </button>
  );
}

export default function App() {
  const [view, setView] = useState<View>('Overview');
  const { reduce, setReduce } = useMotionPrefs();
  const isFull = useIsFull();
  return (
    <div className="app-shell relative z-[1] grid h-full grid-cols-[72px_1fr]">
      <nav className="nav glass" aria-label="Main">
        <div className="logo">ND</div>
        {MAIN.map(({ view: v, Icon }) => (
          <NavButton key={v} on={view === v} tip={v} onClick={() => setView(v)}><Icon {...ICON} /></NavButton>
        ))}
        <div className="flex-1" />
        <NavButton on={reduce} tip={reduce ? 'Reduce motion: on' : 'Reduce motion: off'} onClick={() => setReduce(!reduce)}>
          <Waves {...ICON} />
        </NavButton>
        <NavButton on={view === 'Setup'} tip="Setup" onClick={() => setView('Setup')}><Settings {...ICON} /></NavButton>
      </nav>

      <main className="app-main relative flex min-w-0 flex-col gap-3 pt-[14px] pr-[18px] pb-[18px] pl-[14px]">
        <header className="app-head flex h-11 items-center gap-[14px]" style={{ ...DRAG, paddingRight: isFull ? 0 : 132 }}>
          <h1 className="text-[17px] font-semibold tracking-[.2px]">{view}</h1>
          <span className="live hide-phone"><i className="live-dot" />Live</span>
          <div className="flex-1" />
          <div className="hide-phone" style={NO_DRAG}>
            <ClaudeChip />
          </div>
          <div className="hide-phone" style={NO_DRAG}><Chip title="Usage readings (coming in R7c)">5h —% · week —%</Chip></div>
          {!isRemote && <span className="hide-phone"><FullscreenButton /></span>}
          {isRemote && <div style={NO_DRAG} className="flex items-center gap-2"><ConnectionChip /><BeepToggle /><SignOutButton /></div>}
        </header>
        <ConnectionBanner />

        <div className="relative min-h-0 flex-1">
          <SelectionProvider>
          <AnimatePresence mode="wait">
            <motion.section
              key={view}
              className="absolute inset-0 overflow-auto"
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.995 }}
              transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <ViewBoundary name={view} needsCore={view === 'Graph' || view === 'Projects'}>
                {view === 'Graph' ? <Graph /> : view === 'Projects' ? <Projects /> : view === 'Overview' ? <Overview /> : view === 'Setup' ? <Setup /> : view === 'Reports' ? <Reports /> : view === 'Roles & Skills' ? <Roles /> : view === 'Admin' ? <Admin onOpenReport={() => setView('Reports')} /> : <Placeholder view={view} />}
              </ViewBoundary>
            </motion.section>
          </AnimatePresence>
          </SelectionProvider>
        </div>
      </main>
      <RunNotices />
      <ColinNotice onOpenInbox={() => setView('Overview')} />
    </div>
  );
}
