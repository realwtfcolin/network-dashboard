// V1.5.107: give what the item asks for, right here: a choice, a file, or a link to open.
// V1.5.148: every opened message ends in a reply: one suggested reply (what the sender recommends) and a box to type in, with the thread above it.
// V1.5.158: the reply is always there and only ever sends words. A permission, install, delete, push or publish has its own button above it.
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Check, Clock, Copy, ExternalLink, Reply as ReplyIcon, Send, Upload } from 'lucide-react';
import { api, type ApiResult, type HandoffLine, type Reply, type ReplyThread } from '../api';
import type { BlockerKind } from '../blockers/useBlockers';
import { StepButton, useInboxStep } from '../blockers/InstallButton';
import { RoleIcon } from '../components/RoleIcon';
import { initials } from '../overview/model';
import { renderMarkdown } from '../reports/markdown';
import answerMod from '../../core/inboxanswer.js';
import replyRunMod from '../../core/replyrun.js';
import { Message, replyState, replyTarget, type InboxItem } from './inboxModel';
import { reloadThreads } from './useInbox';

interface Needs { ask: string; choices: string[]; file: { what: string; exts: string[] } | null; url: string; secret: boolean; own: boolean }
const { parseNeeds, refusal, MAX_FILE, MAX_REPLY } = answerMod as unknown as { parseNeeds: (t: string) => Needs; refusal: (t: string) => string; MAX_FILE: number; MAX_REPLY: number };

// Same rule as the old Overview inbox (V1.2.58-2): a `to Colin` finding or note stays with Colin; a change goes to the Project Manager.
const approvedMsg = (x: HandoffLine) => (/^colin$/i.test(String(x.to).trim()) && /^(finding|note)$/i.test(String(x.type).trim())
  ? 'Approved. It stays with you and was moved to Done.' : 'Approved. The Project Manager will apply it at the start of its next run.');
const { label: runLabel } = replyRunMod as unknown as { label: (run: NonNullable<Reply['run']>) => string };
const RESTART ='Restart the dashboard first: this window is newer than the running app.';
const EXACT = 'Please name the one exact step in backticks (the command, or the path of the file) and the project, so this message gets a button for it.';

export function ReplyBox({ it, blocker, onDone, sendSlot }: { it: InboxItem; blocker?: BlockerKind; onDone: () => void; sendSlot: HTMLElement | null }) {
  const formId = useId();   // V1.5.151: Send sits in the message's button row, outside the form
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const x = it.thread ? undefined : it.handoff;   // after the first reply the line is no longer his
  const n = x ? parseNeeds(x.text) : null;
  const sug = it.thread ? null : it.mail.reply;
  // A parked or permission item is approved or declined only by its own buttons above (doing it here would hide it and leave the round parked),
  // and Approve never stands for a permission, install, delete, push or publish: the suggestion is then sent as words.
  const asWords = !sug || sug.action === 'text' || !x || blocker === 'parked' || blocker === 'permission' || (sug.action === 'approve' && !!n && (n.own || n.secret));
  const { step: found, setStep } = useInboxStep(it.key, it.thread);
  // the blocker row above already has the Allow and Install buttons of a parked or permission item
  const step = found && !((blocker === 'parked' || blocker === 'permission') && (found.kind === 'allow' || found.kind === 'install')) ? found : null;
  const canAct = !!step && step.ok && step.run?.status !== 'done';

  /** Runs one action; `done` only after it really worked, so a failed send keeps what he typed. */
  const run = async (p: Promise<ApiResult | null>, done: () => void | Promise<void>) => {
    setBusy(true); setMsg(null);
    const r = await p.catch((e: Error) => ({ ok: false as const, error: e.message }));
    if (!r || !r.ok) setMsg({ text: !r ? 'Do this one on the PC.' : r.error || 'Could not save.', err: true });
    else await done();
    setBusy(false);
  };
  const send = (what: string) => {
    if (busy) return;
    const why = refusal(what);
    if (why) { setMsg({ text: why, err: true }); return; }
    if (!api.inboxReply) { setMsg({ text: RESTART, err: true }); return; }
    void run(api.inboxReply(replyTarget(it), what), async () => { setText((t) => (t.trim() === what ? '' : t)); await reloadThreads(); setMsg({ text: canAct ? 'Sent. To do it, press the button above.' : 'Sent.', err: false }); });
  };
  const decide = (fn: typeof api.approveHandoff, word: string) => {
    if (x && !busy) void run(fn(x, ''), () => { setMsg({ text: word, err: false }); timer.current = setTimeout(onDone, 1200); });
  };
  const suggest = () => {
    if (!sug) return;
    if (asWords) send(sug.text);
    else if (sug.action === 'approve' && x) decide(api.approveHandoff, approvedMsg(x));
    else decide(api.declineHandoff, 'Declined. It was moved to Done.');
  };
  const give = async (f: File | undefined) => {
    if (!f || busy) return;
    if (f.size > MAX_FILE) { setMsg({ text: 'The file is larger than 25 MB.', err: true }); return; }
    if (!api.inboxSendFile) { setMsg({ text: RESTART, err: true }); return; }
    void run(api.inboxSendFile(replyTarget(it), f.name, new Uint8Array(await f.arrayBuffer())), async () => { await reloadThreads(); setMsg({ text: 'Sent.', err: false }); });
  };

  return (
    <section className="ib-reply" aria-label="Reply">
      {step?.ok && <StepButton itemKey={it.key} step={step} onStep={setStep} />}
      {step && !step.ok && !it.thread && <div className="ib-step"><p className="ib-faint">There is no button for this one yet. {step.why.replace(/`/g, '')}</p>
        <button type="button" className="btn" disabled={busy} title={EXACT} onClick={() => send(EXACT)}><Send size={15} aria-hidden="true" />Ask for the exact step</button></div>}
      {n?.url && <div><button type="button" className="btn" title={n.url} disabled={busy} onClick={() => x && void run(api.handoffOpenLink(x), () => setMsg({ text: 'Opened in your browser.', err: false }))}><ExternalLink size={15} />Open the page</button>
        {' '}<a className="ib-faint" href={n.url} target="_blank" rel="noopener noreferrer">{n.url}</a></div>}
      {sug && <button type="button" className="ib-sug" disabled={busy} onClick={suggest}><ReplyIcon size={16} aria-hidden="true" /><span><b>Suggested reply</b><span>{sug.text}</span></span></button>}
      {n?.secret && <p className="ib-faint">Never type a password, key or token into the dashboard.</p>}
      {n?.file && <label className="btn ib-drop"
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void give(e.dataTransfer.files[0]); }}>
        <Upload size={15} />Pick or drop a file: {n.file.what}
        <input type="file" hidden accept={n.file.exts.join(',')} disabled={busy} onChange={(e) => { void give(e.target.files?.[0]); e.target.value = ''; }} />
      </label>}
      <form id={formId}onSubmit={(e) => { e.preventDefault(); send(text.trim()); }}>
        {!!n?.choices.length && <div className="ib-choices" role="group" aria-label="Choices (fill in the reply)">
          {n.choices.map((c) => <button type="button" key={c} className="ib-tool" disabled={busy} title="Put this in the reply" onClick={() => { setText(c); box.current?.focus(); }}>{c}</button>)}</div>}
        <textarea ref={box} className="ib-note" rows={3} maxLength={MAX_REPLY} value={text} aria-label="Your reply" placeholder="Write a reply (no passwords or keys)"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(text.trim()); } }} />
        <p className="ib-faint ib-sendhint">Ctrl+Enter sends. What you type is never taken as an approval.</p>
        {sendSlot && createPortal(<button type="submit" form={formId} className="btn btn-primary" disabled={busy || !text.trim()} title="Send (Ctrl+Enter)"><Send size={15} />Send</button>, sendSlot)}
      </form>
      {msg && <div className={`ib-msg${msg.err ? ' err' : ''}`} role="status">{msg.text}</div>}
    </section>
  );
}

const STATE_TIP = { Sent: 'Saved. It joins the queue the next time the vault is read.', Waiting: 'In the queue. The answer shows here when that task has run.', Answered: 'The answer is below.' };

/** V1.5.157: copies one agent message as its source text, so line breaks, lists and code are kept. */
export function CopyMessage({ text }: { text: string }) {
  const [done, setDone] = useState<'' | 'Copied' | 'Could not copy'>('');
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(''), 1500);
    return () => clearTimeout(t);
  }, [done]);
  const copy = () => void navigator.clipboard.writeText(text).then(() => setDone('Copied'), () => setDone('Could not copy'));
  return (
    <span className="ib-copy">
      <span role="status">{done}</span>
      <button type="button" className="btn ib-icon" aria-label="Copy this message" title="Copy this message" onClick={copy}>
        {done === 'Copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      </button>
    </span>
  );
}

/** His replies and the role's answers, oldest first, as messages under the original one. */
export function Thread({ t, color }: { t: ReplyThread; color: string }) {
  return (
    <section className="ib-thread" aria-label="Replies">
      {t.replies.map((r) => <ThreadPair key={r.id} r={r} color={color} />)}
    </section>
  );
}

function ThreadPair({ r, color }: { r: Reply; color: string }) {
  const state = replyState(r), a = r.answer, running = a ? undefined : r.run;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const runNow = async () => {
    if (busy) return;
    setBusy(true); setFailed('');
    const res = api.inboxRunNow ? await api.inboxRunNow(r.id).catch((e: Error) => ({ ok: false as const, error: e.message })) : null;
    if (!res || !res.ok) setFailed(!api.inboxRunNow ? RESTART : !res ? 'Do this one on the PC.' : res.error || 'Could not start it.');
    await reloadThreads();
    setBusy(false);
  };
  return <>
    <article className="ib-tmsg mine">
      <header><b>You</b><span>to {r.to}</span><time>{Message.whenText(r.at, false)}</time></header>
      <p className="ib-ttext">{r.text}</p>
      {running ? <p className="ib-tstate" role="status">{running.state === 'started' ? <Check size={13} aria-hidden="true" /> : <Clock size={13} aria-hidden="true" />}{runLabel(running)}
        {running.state === 'blocked' && <button type="button" className="btn" disabled={busy} onClick={() => void runNow()}>Run now</button>}</p>
        : <p className="ib-tstate" title={STATE_TIP[state]}>{state === 'Waiting' ? <Clock size={13} aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}{state}{state === 'Waiting' && ` for ${r.to}`}{r.note && `. The task is parked: ${r.note}`}</p>}
      {failed && <p className="ib-msg err" role="status">{failed}</p>}
    </article>
    {a && <article className="ib-tmsg" style={{ '--ib-who': color } as CSSProperties}>
      <header><RoleIcon className="ib-avatar sm" role={r.to} size={20} fallback={initials(r.to)} /><b>{r.to}</b><span>to Colin</span>{a.date && <time>{Message.whenText(Date.parse(`${a.date}T12:00:00`), true)}</time>}<CopyMessage text={a.text} /></header>
      {renderMarkdown(a.text)}
    </article>}
  </>;
}
