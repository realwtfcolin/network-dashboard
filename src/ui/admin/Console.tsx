// V1.3.15: Admin > Console. One stream of every run's output with time and project color, filter by project,
// pause auto-scroll, copy and clear. The lines live in consoleStore.ts (last 2000).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { Glass } from '../components/Glass';
import { Segmented } from '../components/Segmented';
import { projectColor } from '../tokens';
import { clearConsole, useConsoleLines } from './consoleStore';

const clock = (t: number) => new Date(t).toTimeString().slice(0, 8);

export function Console() {
  const all = useConsoleLines();
  const [project, setProject] = useState('All');
  const [paused, setPaused] = useState(false);
  const [note, setNote] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const projects = useMemo(() => ['All', ...Array.from(new Set(all.map((l) => l.project || 'General'))).sort()], [all]);
  const shown = useMemo(() => (project === 'All' ? all : all.filter((l) => (l.project || 'General') === project)), [all, project]);

  useEffect(() => { if (!paused && box.current) box.current.scrollTop = box.current.scrollHeight; }, [shown, paused]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(shown.map((l) => `${clock(l.t)} [${l.project || 'General'}] ${l.text}`).join('\n')); setNote(`Copied ${shown.length} lines.`); }
    catch { setNote('Could not copy.'); }
    setTimeout(() => setNote(''), 2500);
  };

  return (
    <Glass className="ad-panel">
      <div className="ad-tools">
        <div className="rp-scroll-x"><Segmented<string> ariaLabel="Project" value={project} onChange={setProject} options={projects.map((p) => ({ value: p, label: p }))} /></div>
        <div className="ad-actions">
          {note && <span className="ad-note" role="status">{note}</span>}
          <span className="ad-count">{shown.length} lines</span>
          <Button onClick={() => setPaused(!paused)} aria-pressed={paused} title="Stop the view following new lines">{paused ? 'Resume scroll' : 'Pause scroll'}</Button>
          <Button onClick={() => void copy()} disabled={!shown.length}>Copy</Button>
          <Button onClick={clearConsole} disabled={!all.length}>Clear</Button>
        </div>
      </div>
      <div className="ad-console" ref={box} role="log" aria-label="Run output">
        {!shown.length && <div className="rp-empty">No run output yet. Lines appear here as a run goes.</div>}
        {shown.map((l) => (
          <div key={l.id} className={`ad-line ${l.tone}`}>
            <span className="ad-time">{clock(l.t)}</span>
            <span className="rp-dot" style={{ background: projectColor(l.project || 'General').base }} title={l.project || 'General'} />
            <span className="ad-text">{l.text}</span>
          </div>
        ))}
      </div>
    </Glass>
  );
}
