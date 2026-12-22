// The Install button (Colin, 2026-12-21): shows the exact command, runs it on the confirm, then the round is re-queued by the main process.
import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { api, type InstallCmd, type InstallRun } from '../api';
import { Modal } from '../components/Modal';

export function InstallButton({ project, round, cmd, className, onDone }: { project: string; round: string; cmd: InstallCmd; className: string; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const [run, setRun] = useState<InstallRun | null>(null);
  const [err, setErr] = useState('');
  const running = run?.status === 'running';
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => { void api.installStatus(project, round).then((r) => { if (r && r.ok) setRun(r); }, () => undefined); }, 1000);
    return () => clearInterval(t);
  }, [running, project, round]);
  const start = async () => {
    setErr('');
    const r = await api.installRun(project, round, cmd.command).catch((e: Error) => ({ ok: false as const, error: e.message }));
    if (r && r.ok) setRun(r); else setErr(`${(r && !r.ok && r.error) || 'Not available here.'} Nothing was installed.`);
  };
  const close = () => { setOpen(false); if (run && !running) { setRun(null); onDone?.(); } };
  return (
    <>
      <button type="button" className={className} title={`Install: ${cmd.show}`} onClick={() => { setErr(''); setOpen(true); }}><Download size={13} aria-hidden="true" />Install</button>
      <Modal open={open} onClose={close} title={`Install for ${round} of ${project}?`} width={520}>
        <pre className="bk-pre">{cmd.show}</pre>
        <p className="bk-p">{cmd.kind === 'winget' ? 'This installs a tool on your whole PC; Windows may ask you to approve it.' : "Adds this package to the project. The package's own install scripts stay off."} Check the name is the one you expect. When it works, {round} is re-queued.</p>
        {run && <p className="bk-p" role="status">{running ? 'Installing…' : run.note}</p>}
        {run && run.lines.length > 0 && <pre className="bk-pre">{run.lines.slice(-8).join('\n')}</pre>}
        {err && <div className="bk-errline" role="alert">{err}</div>}
        <div className="bk-foot">
          <button type="button" className="btn" onClick={close}>{run && !running ? 'Close' : 'Cancel'}</button>
          {!run && <button type="button" className="btn btn-primary" onClick={() => void start()}>Install</button>}
        </div>
      </Modal>
    </>
  );
}
