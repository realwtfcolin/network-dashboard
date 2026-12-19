// V1.3.0 (R7a): app shell. Slim icon sidebar (Overview, Projects, Graph, Reports; Reduce motion and Setup at the bottom),
// top bar (view title, Live, Claude presence placeholder, usage placeholder) and animated view switching.
import { useState, type ComponentType, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { FileText, FolderKanban, LayoutDashboard, Network, Settings, Waves, type LucideProps } from 'lucide-react';
import { useMotionPrefs } from './motionPrefs';
import { Placeholder } from './Placeholder';
import { Chip } from './components/Chip';
import { springs } from './tokens';

type View = 'Overview' | 'Projects' | 'Graph' | 'Reports' | 'Setup';
const MAIN: { view: View; Icon: ComponentType<LucideProps> }[] = [
  { view: 'Overview', Icon: LayoutDashboard },
  { view: 'Projects', Icon: FolderKanban },
  { view: 'Graph', Icon: Network },
  { view: 'Reports', Icon: FileText },
];
const ICON = { size: 21, strokeWidth: 1.7 };

function NavButton({ on, tip, onClick, children }: { on: boolean; tip: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`nav-btn ${on ? 'on' : ''}`} data-tip={tip} aria-label={tip} aria-pressed={on} onClick={onClick}>
      {on && <motion.span layoutId="nav-on" className="nav-on" transition={springs.slide} />}
      {on && <motion.span layoutId="nav-bar" className="nav-bar" transition={springs.slide} />}
      <span className="relative z-[1]">{children}</span>
    </button>
  );
}

export default function App() {
  const [view, setView] = useState<View>('Overview');
  const { reduce, setReduce } = useMotionPrefs();
  return (
    <div className="relative z-[1] grid h-full grid-cols-[72px_1fr]">
      <nav className="nav glass">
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

      <main className="relative flex min-w-0 flex-col gap-3 pt-[14px] pr-[18px] pb-[18px] pl-[14px]">
        <header className="flex h-11 items-center gap-[14px]">
          <h1 className="text-[17px] font-semibold tracking-[.2px]">{view}</h1>
          <span className="live"><i className="live-dot" />Live</span>
          <div className="flex-1" />
          <Chip title="Shows what Claude Code is doing in the vault (coming in a later round)">
            <i className="chip-dot" style={{ background: 'var(--faint)' }} />Claude idle
          </Chip>
          <Chip title="Usage readings (coming in R7c)">5h —% · week —%</Chip>
        </header>

        <div className="relative min-h-0 flex-1">
          <AnimatePresence mode="wait">
            <motion.section
              key={view}
              className="absolute inset-0 overflow-auto"
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.995 }}
              transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <Placeholder view={view} />
            </motion.section>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
