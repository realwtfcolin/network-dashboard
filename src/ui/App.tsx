// V1.3.0 (R7a): app shell. Slim icon sidebar (Overview, Projects, Graph, Roles & Skills, Agents; Inbox, Admin, Settings at the bottom),
// top bar (view title, Live, Claude presence placeholder, usage placeholder) and animated view switching.
import { useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { api, isRemote } from './api';
import appIcon from '../../assets/app-icon.svg';
import { Setup } from './views/Setup';
import { AnimatePresence, motion } from 'motion/react';
import { Admin } from './views/Admin';
import { Bot, Brain, Inbox,TerminalSquare, FolderKanban, LayoutDashboard, Maximize2, Minimize2, Network, Settings,type LucideProps } from 'lucide-react';
import { Roles } from './views/Roles';
import { Agents } from './views/Agents';
import { useMotionPrefs } from './motionPrefs';
import { Placeholder } from './Placeholder';
import { Graph } from './views/Graph';
import { Overview } from './views/Overview';
import { Projects } from './views/Projects';
import { InboxView } from './inbox/InboxView';
import { useInbox } from './inbox/useInbox';
import { SelectionProvider } from './selection';
import { RunNotices } from './notices/RunNotices';
import { ColinNotice } from './notices/ColinNotice';
import { ViewBoundary } from './ViewBoundary';
import { Chip } from './components/Chip';
import { TopUsage } from './usage/TopUsage';
import { ClaudeChip } from './components/ClaudeChip';
import { springs } from './tokens';
import { ConnectionBanner, ConnectionChip, SignOutButton } from './remote/ConnectionStatus';
import { BeepToggle } from './remote/TabNotice';
import { SoundMute } from './soundUi';
import { RefreshButton } from './components/RefreshButton';
import { useLive } from './graph/useLive';
import { registerNav, takeSavedView } from './nav';
import { attentionOf, badgeText, useSeen } from './projects/attention';
import type { PProject } from './projects/model';
import { RunRing } from './projects/RunRing';
import { useQueueCount, type QueueCount } from './projects/queueCount';
import { runLabel, useRunColor } from './projects/runColor';
import { useRestartNeeded } from './appbuild';

type View = 'Overview' | 'Projects' | 'Graph' | 'Roles & Skills' | 'Agents' | 'Inbox' | 'Admin' | 'Settings';
const MAIN: { view: View; Icon: ComponentType<LucideProps> }[] = [
  { view: 'Overview', Icon: LayoutDashboard },
  { view: 'Projects', Icon: FolderKanban },
  { view: 'Graph', Icon: Network },
  { view: 'Roles & Skills', Icon: Brain },   // V1.3.14
  { view: 'Agents', Icon: Bot },             // V1.6.0
];
// V1.6.3-1: the bottom group, in this order (Settings is last).
const FOOT: typeof MAIN = [
  { view: 'Inbox', Icon: Inbox },            // V1.5.34: the owner Inbox (reports live in Admin > History)
  { view: 'Admin', Icon: TerminalSquare },   // V1.3.15: Console, History, Controls
  { view: 'Settings', Icon: Settings },
];
const ICON = { size: 21, strokeWidth: 1.7 };

/** V1.5.23: a small count on a sidebar button (hidden at 0), with its words in the tooltip and the aria-label. */
interface Badge { n: number; note: string; error?: boolean }
/** V1.5.137-1: what a button's running border shows (undefined: this button never has one). */
interface Busy { on: boolean; auto: boolean; color: string; note: string; still: boolean }
function NavButton({ on, tip, onClick, badge, busy, queued, children }: { on: boolean; tip: string; onClick: () => void; badge?: Badge; busy?: Busy; queued?: QueueCount; children: ReactNode }) {
  const n = badge ? badge.n : 0;
  const q = queued && queued.n > 0 ? queued : undefined;
  const full = (n > 0 && badge ? `${tip}: ${badge.note}` : tip) + (q ? ` · ${q.note}` : '') + (busy?.on ? ` · ${busy.note}` : '');
  return (
    <button type="button" data-qa="safe" className={`nav-btn ${on ? 'on' : ''}`} data-tip={full} aria-label={full} aria-pressed={on} onClick={onClick}>
      {busy && <span className={`nav-live${busy.on ? ' on' : ''}${busy.still ? ' still' : ''}`} style={{ '--rc': busy.color } as CSSProperties} aria-hidden="true"><RunRing on={busy.on} auto={busy.auto} /></span>}
      {on && <motion.span layoutId="nav-on" className="nav-on" transition={springs.slide} />}
      {on && <motion.span layoutId="nav-bar" className="nav-bar" transition={springs.slide} />}
      <span className="relative z-[1]">{children}</span>
      {n > 0 && badge && <span className={`nav-badge${badge.error ? ' err' : ''}${q ? ' low' : ''}`} aria-hidden="true">{badgeText(n)}</span>}
      {q && <span className="nav-badge queued" aria-hidden="true">{q.text}</span>}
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
  const [view, setView] = useState<View>(() => { const v = takeSavedView(); return ((v === 'Setup' ? 'Settings' : v) as View) || 'Overview'; });   // V1.5.76: the tab survives a Refresh that loads a new build
  const viewNow = useRef<View>(view); viewNow.current = view;
  const { reduce } = useMotionPrefs();
  const isFull = useIsFull();
  useEffect(() => { registerNav((v) => setView(v as View), () => viewNow.current); return () => registerNav(null); }, []);
  // V1.5.23: sidebar dots from the existing live data: reports that need you (not opened yet) and Owner Inbox decisions.
  const { data } = useLive({});
  const rc = useRunColor(data);
  const restart = useRestartNeeded();   // V1.5.138-1
  const busy: Busy = { on: rc.running.length > 0, auto: rc.auto, color: rc.color.base, still: reduce,
    note: `${rc.auto ? 'Auto run' : 'Running'}: ${rc.running.map(runLabel).join(', ')}` };
  const seen = useSeen();
  const att = useMemo(() => attentionOf(data ? (data.projects as PProject[]) : [], seen), [data, seen, seen.size]);   // eslint-disable-line react-hooks/exhaustive-deps
  const queued = useQueueCount();   // V1.5.153-1
  const inbox = useInbox().counts;   // V1.5.34: the Inbox badge is its unread count (error color when an unread one blocks work)
  const badgeFor = (v: View): Badge | undefined => {
    if (v === 'Projects') return { n: att.count, note: `${att.count} report${att.count === 1 ? '' : 's'} need${att.count === 1 ? 's' : ''} you`, error: att.anyFail };
    if (v === 'Inbox') return { n: inbox.unread, note: `${inbox.unread} unread item${inbox.unread === 1 ? '' : 's'} need${inbox.unread === 1 ? 's' : ''} you`, error: inbox.error };
    return undefined;
  };
  return (
    <>
    <div className="app-shell relative z-[1] grid h-full grid-cols-[72px_1fr]">
      <nav className="nav glass" aria-label="Main">
        <img className="logo" src={appIcon} alt="Network Dashboard" />
        {MAIN.map(({ view: v, Icon }) => (
          <NavButton key={v} on={view === v} tip={v} badge={badgeFor(v)} queued={v === 'Projects' ? queued : undefined} busy={v === 'Projects' || v === 'Graph' || v === 'Roles & Skills' ? busy : undefined} onClick={() => setView(v)}><Icon {...ICON} /></NavButton>
        ))}
        <div className="flex-1" />
        {FOOT.map(({ view: v, Icon }) => (
          <NavButton key={v} on={view === v} tip={v} badge={badgeFor(v)} onClick={() => setView(v)}><Icon {...ICON} /></NavButton>
        ))}
      </nav>

      <main className="app-main relative flex min-w-0 flex-col gap-3 pt-[14px] pr-[18px] pb-[18px] pl-[14px]">
        <header className="app-head flex h-11 items-center gap-[14px]" style={{ ...DRAG, paddingRight: isFull ? 0 : 132 }}>
          <h1 className="text-[17px] font-semibold tracking-[.2px]">{view}</h1>
          <span className="live hide-phone"><i className="live-dot" />Live</span>
          <div className="flex-1" />
          <div className="hide-phone" style={NO_DRAG}>
            <ClaudeChip />
          </div>
          <div className="hide-phone" style={NO_DRAG}><TopUsage /></div>
          <SoundMute />
          <RefreshButton />
          {!isRemote && <span className="hide-phone"><FullscreenButton /></span>}
          {isRemote && <div style={NO_DRAG} className="flex items-center gap-2"><ConnectionChip /><BeepToggle /><SignOutButton /></div>}
        </header>
        <ConnectionBanner />
        {restart && (
          <div role="alert" className="glass" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 14px', border: '1px solid var(--warn, #FFB020)' }}>
            <b>Restart to update</b><span style={{ flex: 1 }}>The dashboard's own code changed since it opened. Until a restart, what you see may be wrong (running cards included).</span>
            <button type="button" className="refresh-restart" onClick={() => { void api.restartApp(); }}>Restart to update</button>
          </div>
        )}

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
                {view === 'Graph' ? <Graph /> : view === 'Projects' ? <Projects /> : view === 'Overview' ? <Overview /> : view === 'Settings' ? <Setup /> : view === 'Inbox' ? <InboxView /> : view === 'Roles & Skills' ? <Roles /> : view === 'Agents' ? <Agents /> :view === 'Admin' ? <Admin /> : <Placeholder view={view} />}
              </ViewBoundary>
            </motion.section>
          </AnimatePresence>
          </SelectionProvider>
        </div>
      </main>
      <RunNotices />
      <ColinNotice onOpenInbox={() => setView('Inbox')} />
    </div>
    </>
  );
}
