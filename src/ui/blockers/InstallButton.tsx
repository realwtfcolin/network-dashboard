// The Install and Download buttons (Colin, 2026-12-21/22): shows the exact command or file, runs it on the confirm, then the round is re-queued by the main process.
// V1.5.158: also the action button of an Inbox message (useInboxStep, StepButton): the main process names the one exact step, this shows it and asks first.
import { useCallback, useEffect, useState } from 'react';
import { CircleCheck, Download, FolderInput, Globe, Upload, type LucideIcon } from 'lucide-react';
import { api, type InboxStep, type InstallCmd, type InstallRun } from '../api';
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

/** The step a message asks for (null = none, or on the phone), read again when `tick` changes and every second while it runs. */
export function useInboxStep(key: string, tick: unknown) {
  const [step, setStep] = useState<InboxStep | null>(null);
  const load = useCallback(async () => {
    const r = api.inboxAction && key.startsWith('h|') ? await api.inboxAction(key).catch(() => null) : null;
    setStep(r && r.ok ? r.action : null);
  }, [key]);
  useEffect(() => { void load(); }, [load, tick]);
  const running = !!step && step.ok && step.run?.status === 'running';
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), 1000);
    return () => clearInterval(t);
  }, [running, load]);
  return { step, setStep };
}

const STEP_ICON: Record<string, LucideIcon> = { allow: CircleCheck, install: Download, delete: FolderInput, push: Upload, publish: Globe };
export function StepButton({ itemKey, step, onStep }: { itemKey: string; step: Extract<InboxStep, { ok: true }>; onStep: (s: InboxStep | null) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { run } = step, Icon = STEP_ICON[step.kind] || CircleCheck;
  const start = async () => {
    setBusy(true); setErr('');
    const r = api.inboxAct ? await api.inboxAct(itemKey, step.show, true).catch((e: Error) => ({ ok: false as const, error: e.message })) : null;
    setBusy(false); setOpen(false);
    if (r && r.ok) onStep(r.action); else setErr((r && !r.ok && r.error) || 'Not available here. Nothing was done.');
  };
  return (
    <div className="ib-step">
      {run?.status !== 'done' && <button type="button" className="btn btn-primary" disabled={busy || run?.status === 'running'} title={step.show} onClick={() => { setErr(''); setOpen(true); }}><Icon size={15} aria-hidden="true" />{step.button}</button>}
      {run && <p className={`ib-msg${run.status === 'failed' ? ' err' : ''}`} role="status">{run.status === 'running' ? 'Working on it…' : run.note}</p>}
      {run && run.status !== 'done' && run.lines.length > 0 && <pre className="bk-pre">{run.lines.slice(-8).join('\n')}</pre>}
      {err && <p className="ib-msg err" role="alert">{err}</p>}
      <Modal open={open} onClose={() => setOpen(false)} title={`${step.button}${step.project ? ` for ${step.project}` : ''}?`} width={520}>
        <pre className="bk-pre">{step.show}</pre>
        <p className="bk-p">{step.effect} Check it is the one you expect.</p>
        <div className="bk-foot">
          <button type="button" className="btn" autoFocus onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void start()}>{step.button}</button>
        </div>
      </Modal>
    </div>
  );
}
