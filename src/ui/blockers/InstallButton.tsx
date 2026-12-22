// The Install and Download buttons (Colin, 2026-12-21/22): shows the exact command or file, runs it on the confirm, then the round is re-queued by the main process.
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
  const file = cmd.kind === 'download', verb = file ? 'Download' : 'Install';
  const start = async () => {
    setErr('');
    const r = await api.installRun(project, round, cmd.command).catch((e: Error) => ({ ok: false as const, error: e.message }));
    if (r && r.ok) setRun(r); else setErr(`${(r && !r.ok && r.error) || 'Not available here.'} Nothing was ${file ? 'downloaded' : 'installed'}.`);
  };
  const close = () => { setOpen(false); if (run && !running) { setRun(null); onDone?.(); } };
  return (
    <>
      <button type="button" className={className} title={`${verb}: ${cmd.show}`} onClick={() => { setErr(''); setOpen(true); }}><Download size={13} aria-hidden="true" />{verb}</button>
      <Modal open={open} onClose={close} title={`${verb} for ${round} of ${project}?`} width={520}>
        {(cmd.packages?.length || 0) > 1 && <><p className="bk-p">Packages:</p><pre className="bk-pre">{cmd.packages!.join('\n')}</pre></>}
        <pre className="bk-pre">{file ? `File: ${cmd.url}\nSize: ${cmd.size}\nInto: ${cmd.folder}` : cmd.show}</pre>
        <p className="bk-p">{file ? 'Saves this one file in the project folder. It is never run or unpacked, and nothing is overwritten. Check the address is the one you expect.'
          : <>{cmd.kind === 'winget' ? 'This installs a tool on your whole PC; Windows may ask you to approve it.' : 'Adds to the project. Package install scripts stay off.'} Check each name is the one you expect.</>} When it works, {round} is re-queued.</p>
        {run && <p className="bk-p" role="status">{running ? (file ? 'Downloading…' : 'Installing…') : run.note}</p>}
        {run && run.lines.length > 0 && <pre className="bk-pre">{run.lines.slice(-8).join('\n')}</pre>}
        {err && <div className="bk-errline" role="alert">{err}</div>}
        <div className="bk-foot">
          <button type="button" className="btn" onClick={close}>{run && !running ? 'Close' : 'Cancel'}</button>
          {!run && <button type="button" className="btn btn-primary" onClick={() => void start()}>{verb}</button>}
        </div>
      </Modal>
    </>
  );
}
