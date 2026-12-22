// V1.3.20: the GitHub controls of a project card (same as the old dashboard's card row, src/renderer/ghrow.js):
// "N commits not on GitHub", "N uncommitted files", Open on GitHub, Refresh, Push, Commit, Open in Claude Code, Open in terminal.
// Local window only: nothing here exists in the web transport (git and opening apps never cross, see Browser Mode Plan).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, Check, Code2, ExternalLink, GitBranch, GitCommitHorizontal, Link2, RefreshCw, SquareTerminal, X } from 'lucide-react';
import { api, isRemote } from '../api';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { ConnectGithub } from './ConnectGithub';
import { onRefresh } from '../graph/useLive';
import type { PProject } from './model';

export interface GitLimits { aheadRed: number; changedRed: number }
interface Gh { hasRemote: boolean; ahead: number; repoUrl: string }
interface Res { ok?: boolean; message?: string; error?: string; gh?: Gh; changed?: number }
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const level = (k: number, lim: number) => (!k ? 'ok' : k >= lim ? 'bad' : 'warn');
const POLL_MS = 30000;

interface Props {
  p: PProject; busy: boolean; limits: GitLimits; toast: (m: string) => void; reload: () => void | Promise<void>;
  confirm: (title: string, body: ReactNode, ok: string) => Promise<boolean>;
}

export function GitRow({ p, busy, limits, toast, reload, confirm }: Props) {
  const [gh, setGh] = useState<Gh | null>((p.gh as Gh | undefined) || null);
  const [changed, setChanged] = useState(p.gitVer?.changed || 0);
  const [spin, setSpin] = useState(false);
  const [working, setWorking] = useState(false);
  const [commitOpen, setCommitOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const dir = p.dir || '';
  useEffect(() => { setGh((p.gh as Gh | undefined) || null); setChanged(p.gitVer?.changed || 0); }, [p.gh, p.gitVer?.changed]);

  const readChanged = useCallback(async () => {
    try { const c = (await api.ghChanged(dir)) as Res | null; if (c && c.ok && typeof c.changed === 'number') setChanged(c.changed); } catch { /* the next poll retries */ }
  }, [dir]);
  // Auto refresh: every 30 s, when the window gets focus, and right after a run on this project ends.
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (!dir) return;
    const t = setInterval(() => void readChanged(), POLL_MS), f = () => void readChanged();
    window.addEventListener('focus', f);
    return () => { clearInterval(t); window.removeEventListener('focus', f); };
  }, [dir, readChanged]);
  useEffect(() => { if (wasBusy.current && !busy) void readChanged(); wasBusy.current = busy; }, [busy, readChanged]);
  // V1.5.61: the top-bar Refresh re-reads this card's GitHub state and changed-file count (read only; no commit or push).
  useEffect(() => {
    if (!dir || isRemote) return;
    return onRefresh(async () => {
      const r = (await api.ghRefresh(dir)) as Res | null;
      if (r && r.ok && r.gh) setGh(r.gh);
      await readChanged();
    });
  }, [dir, readChanged]);

  // V1.5.52: General tasks and other cards without a project folder are never on GitHub: no row at all.
  if (isRemote || !dir || p.general) return null;
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const ahead = gh?.ahead || 0;

  async function refresh() {
    setSpin(true);
    try {
      const r = (await api.ghRefresh(dir)) as Res | null;
      if (r && r.ok && r.gh) setGh(r.gh);
      await readChanged();
    } finally { setSpin(false); }
  }
  async function push() {
    if (!ahead || busy || working) return;
    if (!(await confirm(`Push ${plural(ahead, 'commit')} to GitHub?`, <p>{p.name}: the commits that are only on this computer go to its GitHub repository.</p>, 'Push'))) return;
    setWorking(true);
    try {
      const r = (await api.ghPush(dir)) as Res | null;
      if (r && r.gh) setGh(r.gh);
      toast(r && r.ok ? `${p.name}: ${r.message || 'Pushed.'}` : `${p.name}: push failed: ${(r && (r.error || r.message)) || 'unknown error'}`);
      void reload();
    } finally { setWorking(false); }
  }
  function openCommit() {
    if (!changed || busy || working) return;
    setMsg(`${p.name} ${p.gitVer?.version || 'N/A'}: update`); setErr(''); setCommitOpen(true);
  }
  async function commit() {
    setWorking(true); setErr('');
    try {
      const r = (await api.ghCommit(dir, msg)) as Res | null;
      if (r && r.gh) setGh(r.gh);
      await readChanged();
      if (r && r.ok) { setCommitOpen(false); toast(`${p.name}: ${r.message || 'Committed.'}`); void reload(); }
      else setErr((r && (r.error || r.message)) || 'Commit failed.');
    } finally { setWorking(false); }
  }
  async function createRepo() {
    if (busy || working) return;
    if (!(await confirm(`Create a repository for ${p.name}?`, <p>This only creates local history on this computer (git init and a first commit). Nothing goes to GitHub.</p>, 'Create repository'))) return;
    setWorking(true);
    try {
      const r = (await api.ghInit(dir)) as Res | null;
      toast(r && r.ok ? `${p.name}: ${r.message || 'Repository created.'}` : `${p.name}: ${(r && (r.error || r.message)) || 'could not create the repository'}`);
      void reload();
    } finally { setWorking(false); }
  }
  async function openClaude() {
    try { const r = (await api.openProjectClaude(dir)) as Res | null; if (!r || !r.ok) toast((r && r.error) || 'Could not open Claude Code'); } catch { toast('Could not open Claude Code'); }
  }

  async function openTerminal() {
    try { const r = (await api.openProjectTerminal(dir)) as Res | null; if (!r || !r.ok) toast((r && r.error) || 'Could not open a terminal'); } catch { toast('Could not open a terminal'); }
  }

  const aheadLv = level(ahead, limits.aheadRed), chLv = level(changed, limits.changedRed);
  const icon = (label: string, el: ReactNode, onClick: () => void, disabled = false, title = label) => (
    <button type="button" className="gh-ic" aria-label={label} title={title} disabled={disabled} onClick={(e) => { stop(e); onClick(); }}>{el}</button>
  );
  const why = 'Connect GitHub first';
  const chip = (cls: string, ok: boolean, text: string, tip = '') => (
    <span className={`gh-chip ${cls}`} title={tip || text}>
      {ok ? <Check size={12} aria-label="Yes" /> : <X size={12} aria-label="No" />}<span className="gh-t">{text}</span>
    </span>
  );
  return (
    <div className="gh-row" onClick={stop} onKeyDown={stop}>
      {gh && gh.hasRemote ? (
        <>
          <div className="gh-r1">
            <Button className="gh-connect" disabled={!gh.repoUrl} title="Open this project on GitHub"
              onClick={(e) => { stop(e); if (gh.repoUrl) void api.openRepo(gh.repoUrl); }}><ExternalLink size={14} /> Open on GitHub</Button>
          </div>
          <div className="gh-r2">
            {chip('ok', true, 'Connected')}
            {chip(aheadLv, !ahead, ahead ? `${ahead} not pushed` : 'All pushed',
              aheadLv === 'bad' ? `${plural(ahead, 'commit')} only on this computer: use Push` : ahead ? `${plural(ahead, 'commit')} not on GitHub` : 'All commits are on GitHub')}
          </div>
          <div className="gh-r3 gh-ctl">
            {icon('Open on GitHub', <ExternalLink size={14} />, () => void api.openRepo(gh.repoUrl), !gh.repoUrl)}
            {icon('Refresh git status', <RefreshCw size={14} className={spin ? 'gh-spin' : ''} />, () => void refresh(), spin)}
            {icon('Push to GitHub', <ArrowUp size={14} />, () => void push(), !ahead || busy || working,
              busy ? 'A round is running' : !ahead ? 'Nothing to push' : `Push ${plural(ahead, 'commit')} to GitHub`)}
            {icon('Commit changes', <><GitCommitHorizontal size={14} />{changed > 0 && <b className={`gh-badge ${chLv}`} aria-label={plural(changed, 'uncommitted file')}>{changed > 99 ? '99+' : changed}</b>}</>, openCommit, !changed || busy || working,
              busy ? 'A round is running. Wait for the run to finish' : !changed ? 'Nothing to commit' : `Commit ${plural(changed, 'file')} (local only, not pushed)`)}
            <i className="gh-div" />
            {icon('Open in Claude Code', <Code2 size={14} />, () => void openClaude())}
            {icon('Open in terminal', <SquareTerminal size={14} />, () => void openTerminal())}
          </div>
        </>
      ) : (
        <>
          <div className="gh-r1">
            {!p.gitVer ? (
              <Button variant="primary" className="gh-connect" disabled={busy || working} title={busy ? 'A round is running' : 'Create local history first'}
                onClick={(e) => { stop(e); void createRepo(); }}><GitBranch size={14} /> Create repository</Button>
            ) : (
              <Button variant="primary" className="gh-connect" disabled={busy || working} title={busy ? 'A round is running' : 'Connect this project to GitHub'}
                onClick={(e) => { stop(e); setConnectOpen(true); }}><Link2 size={14} /> Connect GitHub</Button>
            )}
          </div>
          <div className="gh-r2">
            {chip('', false, 'Not connected', 'Not connected to GitHub')}
            {chip('', false, 'No commits', 'No commits on GitHub')}
          </div>
          <div className="gh-r3 gh-ctl">
            {icon('Open on GitHub', <ExternalLink size={14} />, () => {}, true, why)}
            {icon('Refresh git status', <RefreshCw size={14} />, () => {}, true, why)}
            {icon('Push to GitHub', <ArrowUp size={14} />, () => {}, true, why)}
            {icon('Commit changes', <GitCommitHorizontal size={14} />, () => {}, true, why)}
            <i className="gh-div" />
            {icon('Open in Claude Code', <Code2 size={14} />, () => void openClaude())}
            {icon('Open in terminal', <SquareTerminal size={14} />, () => void openTerminal())}
          </div>
        </>
      )}
      <ConnectGithub open={connectOpen} onClose={(linked) => { setConnectOpen(false); if (linked) { void refresh(); void reload(); } }} dir={dir} name={p.name} onLinked={(m) => toast(`${p.name}: ${m}`)} onDone={(m) => { setConnectOpen(false); toast(`${p.name}: ${m}`); void refresh(); void reload(); }} />
      <Modal open={commitOpen} onClose={() => setCommitOpen(false)} title={`Commit ${plural(changed, 'file')} in ${p.name}?`} width={440}>
        <div className="pj-add">
          <p className="g-muted">Local only: nothing is pushed.</p>
          <label>Message<input autoFocus value={msg} maxLength={120} autoComplete="off" onChange={(e) => setMsg(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && msg.trim() && !working) void commit(); }} /></label>
          {err && <p className="gh-err">{err}</p>}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setCommitOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={!msg.trim() || working} onClick={() => void commit()}>{working ? 'Committing…' : 'Commit'}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
