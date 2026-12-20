// V1.5.21: the "Connect GitHub" pop-up of a project card. Two paths: A = GitHub CLI (`gh repo create`), B = paste a link.
// Local window only. No token is read, stored or printed; nothing here pushes.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';

interface Res { ok?: boolean; message?: string; error?: string; installed?: boolean; signedIn?: boolean }
// Same filters as src/core/gitconnect.js (the main process checks again).
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const URL_OK = /^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}(\.git)?$/;
const suggest = (f: string) => f.trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9._-]/g, '').replace(/^[^A-Za-z0-9]+/, '').slice(0, 100);
const copy = (t: string) => { try { void navigator.clipboard.writeText(t); } catch { /* the text stays visible */ } };

interface Props { open: boolean; onClose: () => void; dir: string; name: string; onDone: (msg: string) => void }

export function ConnectGithub({ open, onClose, dir, name, onDone }: Props) {
  const [cli, setCli] = useState<Res | null>(null);
  const [repo, setRepo] = useState(suggest(name));
  const [pub, setPub] = useState(false);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!open) return;
    setErr(''); setCli(null); setRepo(suggest(name)); setPub(false); setUrl('');
    void (async () => { try { setCli((await api.ghCliStatus()) as Res); } catch { setCli({ installed: false, signedIn: false }); } })();
  }, [open, name]);

  async function go(fn: () => Promise<unknown>) {
    setBusy(true); setErr('');
    try {
      const r = (await fn()) as Res | null;
      if (r && r.ok) onDone(r.message || 'Connected.'); else setErr((r && (r.error || r.message)) || 'Could not connect.');
    } catch { setErr('Could not connect.'); } finally { setBusy(false); }
  }
  const nameOk = NAME.test(repo) && !repo.includes('..') && !/\.git$/i.test(repo);
  const urlOk = URL_OK.test(url.trim()) && !url.includes('..');
  const pathA = !!(cli && cli.installed && cli.signedIn);
  const step = (t: string) => <div className="flex items-center gap-2"><code className="grow">{t}</code><Button onClick={() => copy(t)}>Copy</Button></div>;

  return (
    <Modal open={open} onClose={onClose} title={`Connect ${name} to GitHub`} width={520}>
      <div className="pj-add">
        {!cli && <p className="g-muted">Checking the GitHub CLI…</p>}
        {pathA && (
          <>
            <p className="g-muted">The GitHub CLI is signed in. It can make the repository and connect it. Nothing is pushed.</p>
            <label>Repository name<input value={repo} maxLength={100} autoComplete="off" onChange={(e) => setRepo(e.target.value)} /></label>
            <div className="flex gap-2">
              <Button variant={pub ? 'default' : 'primary'} onClick={() => setPub(false)}>Private</Button>
              <Button variant={pub ? 'primary' : 'default'} onClick={() => setPub(true)}>Public</Button>
            </div>
            {pub && <p className="gh-err">Public means anyone on the internet can read this project's files.</p>}
            <Button variant="primary" disabled={!nameOk || busy} onClick={() => void go(() => api.ghCreate(dir, repo, pub))}>
              {busy ? 'Working…' : 'Create the repository and connect it'}
            </Button>
          </>
        )}
        {cli && !pathA && (
          <>
            <p className="g-muted">{cli.installed ? 'The GitHub CLI is installed but not signed in.' : 'The GitHub CLI is not installed.'} Connect by hand instead:</p>
            <ol className="g-muted" style={{ paddingLeft: 18 }}>
              <li>On github.com, make a new empty repository (no README).</li>
              <li>Paste its link here.</li>
            </ol>
            <label>Repository link<input value={url} autoComplete="off" placeholder="https://github.com/<user>/<repo>" onChange={(e) => setUrl(e.target.value)} /></label>
            <Button variant="primary" disabled={!urlOk || busy} onClick={() => void go(() => api.ghAddRemote(dir, url.trim()))}>{busy ? 'Working…' : 'Connect'}</Button>
            <p className="g-muted">To sign in with the GitHub CLI, run this once in a terminal:</p>
            {step('gh auth login')}
          </>
        )}
        {err && <p className="gh-err">{err}</p>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Close</Button></div>
      </div>
    </Modal>
  );
}
