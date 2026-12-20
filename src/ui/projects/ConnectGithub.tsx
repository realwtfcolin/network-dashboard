// V1.5.21: the "Connect GitHub" pop-up of a project card. Two paths: A = GitHub CLI (`gh repo create`), B = paste a link.
// Local window only. No token is read, stored or printed; nothing here pushes.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';

interface Info { isRepo: boolean; remote: string; hasGitignore: boolean }
interface Res { ok?: boolean; alreadyLinked?: boolean; message?: string; error?: string; installed?: boolean; signedIn?: boolean; state?: string; account?: string; version?: string; hint?: string; url?: string }
// Same filters as src/core/gitconnect.js (the main process checks again).
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const URL_OK = /^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}(\.git)?$/;
const suggest = (f: string) => f.trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9._-]/g, '').replace(/^[^A-Za-z0-9]+/, '').slice(0, 100);
const copy = (t: string) => { try { void navigator.clipboard.writeText(t); } catch { /* the text stays visible */ } };

interface Props { open: boolean; onClose: (linked?: boolean) => void; dir: string; name: string; onDone: (msg: string) => void; onLinked?: (msg: string) => void }

export function ConnectGithub({ open, onClose, dir, name, onDone, onLinked }: Props) {
  const [cli, setCli] = useState<Res | null>(null);
  const [repo, setRepo] = useState(suggest(name));
  const [pub, setPub] = useState(false);
  const [desc, setDesc] = useState('');
  const [info, setInfo] = useState<Info | null>(null);
  const [ask, setAsk] = useState(false);
  const [made, setMade] = useState('');
  const [linkedNote, setLinkedNote] = useState(false);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // Looked up again each time the pop-up opens and on "Check again" (no restart after installing gh).
  const check = () => { setCli(null); void (async () => { try { setCli((await api.ghCliStatus()) as Res); } catch { setCli({ state: 'error', hint: 'Could not check the GitHub CLI.' }); } })(); };
  useEffect(() => {
    if (!open) return;
    setErr(''); setRepo(suggest(name)); setPub(false); setDesc(''); setAsk(false); setMade(''); setUrl(''); setInfo(null);
    check();
    void (async () => { try { const r = (await api.ghInspect(dir)) as (Info & { ok?: boolean }) | null; if (r && r.ok) setInfo({ isRepo: !!r.isRepo, remote: r.remote || '', hasGitignore: !!r.hasGitignore }); } catch { /* the confirm then assumes nothing is set up */ } })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, name]);
  const close = () => onClose(!!made);
  const descOk = desc.length <= 200 && !/[\r\n]/.test(desc);
  // Only this call sets the confirm flag, and only after the confirm pop-up's button.
  async function create() {
    setBusy(true); setErr('');
    try {
      const r = (await api.ghCreate(dir, repo, pub, { description: desc.trim(), confirmed: true })) as Res | null;
      setAsk(false);
      if (r && r.ok) { setMade(r.url || `https://github.com/${cli?.account}/${repo}`); onLinked?.(r.message || 'Repository created.'); setLinkedNote(!!r.alreadyLinked); }
      else setErr((r && (r.error || r.message)) || 'gh could not create the repository.');
    } catch { setAsk(false); setErr('Could not create the repository.'); } finally { setBusy(false); }
  }

  async function go(fn: () => Promise<unknown>) {
    setBusy(true); setErr('');
    try {
      const r = (await fn()) as Res | null;
      if (r && r.ok) onDone(r.message || 'Connected.'); else setErr((r && (r.error || r.message)) || 'Could not connect.');
    } catch { setErr('Could not connect.'); } finally { setBusy(false); }
  }
  const nameOk = NAME.test(repo) && !repo.includes('..') && !/\.git$/i.test(repo);
  const urlOk = URL_OK.test(url.trim()) && !url.includes('..');
  const pathA = !!(cli && cli.state === 'ready');
  const owner = cli?.account || '';
  // Same text as confirmText() in src/core/gitconnect.js.
  const confirmLines = [`Repository: ${owner}/${repo}`, `Visibility: ${pub ? 'Public (anyone can read it)' : 'Private'}`, `Description: ${desc.trim() || '(none)'}`, `Folder: ${dir}`,
    ...(info && !info.isRepo ? ["This folder isn't a git repository yet, so it will be set up first (git init, main branch)."] : []),
    ...(!info || !info.hasGitignore ? ['A .gitignore will be added first: node_modules/, dist/, dist-ui/, .env, *.log.'] : []),
    'Nothing is committed or pushed. Pushing stays a separate step.'];
  const linked = !!(info && info.remote);
  const step = (t: string) => <div className="flex items-center gap-2"><code className="grow">{t}</code><Button onClick={() => copy(t)}>Copy</Button></div>;

  return (
    <Modal open={open} onClose={close} title={`Connect ${name} to GitHub`} width={520}>
      <div className="pj-add">
        {!cli && <p className="g-muted">Checking the GitHub CLI…</p>}
        {pathA && made && (
          <>
            <p className="g-muted">{linkedNote ? 'This folder was already connected to GitHub; the card is linked to it.' : 'Repository created and linked to this project. Not pushed yet: pushing stays a separate step.'}</p>
            <div className="flex items-center gap-2"><code className="grow" style={{ overflowWrap: 'anywhere' }}>{made}</code><Button onClick={() => void api.openLive(made)}>Open</Button><Button onClick={() => copy(made)}>Copy</Button></div>
          </>
        )}
        {pathA && !made && linked && info && (
          <>
            <p className="g-muted">This folder is already connected to GitHub:</p>
            <div className="flex items-center gap-2"><code className="grow" style={{ overflowWrap: 'anywhere' }}>{info.remote}</code><Button onClick={() => copy(info.remote)}>Copy</Button></div>
            <Button variant="primary" onClick={() => { onLinked?.('Linked to the existing repository.'); setMade(info.remote.replace(/\.git$/, '')); setLinkedNote(true); }}>Link this card to it</Button>
          </>
        )}
        {pathA && !made && !linked && (
          <>
            <p className="g-muted">GitHub CLI ready, signed in as {owner || 'your account'}. It can make the repository and connect it.</p>
            <label>Repository name<input value={repo} maxLength={100} autoComplete="off" onChange={(e) => setRepo(e.target.value)} /></label>
            <label>Description (optional)<input value={desc} maxLength={200} autoComplete="off" onChange={(e) => setDesc(e.target.value)} /></label>
            <div className="flex gap-2">
              <Button variant={pub ? 'default' : 'primary'} onClick={() => setPub(false)}>Private</Button>
              <Button variant={pub ? 'primary' : 'default'} onClick={() => setPub(true)}>Public</Button>
            </div>
            {pub && <p className="gh-err">Public means anyone on the internet can read this project's files.</p>}
            <Button variant="primary" disabled={!nameOk || !descOk || busy} onClick={() => setAsk(true)}>
              {busy ? 'Working…' : 'Create new repository'}
            </Button>
          </>
        )}
        {cli && !pathA && cli.state !== 'error' && (
          <>
            <p className="g-muted">{cli.state === 'not-signed-in' ? 'GitHub CLI not signed in.' : 'GitHub CLI not installed.'} {cli.state === 'not-signed-in' ? 'Run this yourself in a terminal (the dashboard never asks for a password or token):' : 'Install it, then press Check again:'}</p>
            {cli.state === 'not-signed-in' ? step('gh auth login') : step('winget install --id GitHub.cli')}
            <div><Button onClick={check}>Check again</Button></div>
            <p className="g-muted">Or connect by hand:</p>
            <ol className="g-muted" style={{ paddingLeft: 18 }}>
              <li>On github.com, make a new empty repository (no README).</li>
              <li>Paste its link here.</li>
            </ol>
            <label>Repository link<input value={url} autoComplete="off" placeholder="https://github.com/<user>/<repo>" onChange={(e) => setUrl(e.target.value)} /></label>
            <Button variant="primary" disabled={!urlOk || busy} onClick={() => void go(() => api.ghAddRemote(dir, url.trim()))}>{busy ? 'Working…' : 'Connect'}</Button>
          </>
        )}
        {cli && cli.state === 'error' && (
          <>
            <p className="gh-err">{cli.hint || 'Could not check the GitHub CLI.'}</p>
            <div><Button onClick={check}>Check again</Button></div>
          </>
        )}
        {err && <p className="gh-err">{err}</p>}
        <div className="flex justify-end gap-2"><Button onClick={close}>Close</Button></div>
      </div>
      <Modal open={ask} onClose={() => setAsk(false)} title="Create repository?" width={460}>
        <div className="pj-add">
          {confirmLines.map((l) => <p key={l} style={{ overflowWrap: 'anywhere' }}>{l}</p>)}
          {pub && <p className="gh-err">Public means anyone on the internet can read this project's files.</p>}
          <div className="flex justify-end gap-2">
            <Button autoFocus onClick={() => setAsk(false)}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={() => void create()}>{busy ? 'Working…' : 'Create repository'}</Button>
          </div>
        </div>
      </Modal>
    </Modal>
  );
}
