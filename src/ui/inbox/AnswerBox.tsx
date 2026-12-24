// V1.5.107: give what the item asks for, right here: a choice, a file, or a link to open.
// V1.5.148: every opened message ends in a reply: one suggested reply (what the sender recommends) and a box to type in, with the thread above it.
// A permission, install, delete, push or publish is never answered here: the card copies the sentence to paste in chat.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Check, Clock, ClipboardCopy, ExternalLink, Reply as ReplyIcon, Send, Upload } from 'lucide-react';
import { api, type ApiResult, type HandoffLine, type Reply, type ReplyThread } from '../api';
import type { BlockerKind } from '../blockers/useBlockers';
import { RoleIcon } from '../components/RoleIcon';
import { initials } from '../overview/model';
import { renderMarkdown } from '../reports/markdown';
import answerMod from '../../core/inboxanswer.js';
import { Message, replyState, replyTarget, type InboxItem } from './inboxModel';
import { reloadThreads } from './useInbox';

interface Needs { ask: string; choices: string[]; file: { what: string; exts: string[] } | null; url: string; secret: boolean; chat: boolean }
const { parseNeeds, refusal, MAX_FILE, MAX_REPLY } = answerMod as unknown as { parseNeeds: (t: string) => Needs; refusal: (t: string) => string; MAX_FILE: number; MAX_REPLY: number };

// Same rule as the old Overview inbox (V1.2.58-2): a `to Colin` finding or note stays with Colin; a change goes to the Project Manager.
const approvedMsg = (x: HandoffLine) => (/^colin$/i.test(String(x.to).trim()) && /^(finding|note)$/i.test(String(x.type).trim())
  ? 'Approved. It stays with you and was moved to Done.' : 'Approved. The Project Manager will apply it at the start of its next run.');
const RESTART = 'Restart the dashboard first: this window is newer than the running app.';

export function ReplyBox({ it, blocker, onDone }: { it: InboxItem; blocker?: BlockerKind; onDone: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const x = it.thread ? undefined : it.handoff;   // after the first reply the line is no longer his
  const n = x ? parseNeeds(x.text) : null, closed = !!n && (n.chat || n.secret);
  // a parked or permission item is approved or declined only by its own buttons above: doing it here would hide it and leave the round parked
  const byBlocker = blocker === 'parked' || blocker === 'permission';
  const sug = it.thread ? null : it.mail.reply;
  const canSuggest = !!sug && (sug.action === 'text' ? !closed && !refusal(sug.text) : !!x && !byBlocker && (sug.action === 'decline' || !closed));
  const inChat = blocker !== 'permission' && !n?.secret && (!!n?.chat || (sug?.action === 'text' && !canSuggest));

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
    void run(api.inboxReply(replyTarget(it), what), async () => { setText((t) => (t.trim() === what ? '' : t)); await reloadThreads(); setMsg({ text: 'Sent.', err: false }); });
  };
  const decide = (fn: typeof api.approveHandoff, word: string) => {
    if (x && !busy) void run(fn(x, ''), () => { setMsg({ text: word, err: false }); timer.current = setTimeout(onDone, 1200); });
  };
  const suggest = () => {
    if (!sug) return;
    if (sug.action === 'text') send(sug.text);
    else if (sug.action === 'approve' && x) decide(api.approveHandoff, approvedMsg(x));
    else decide(api.declineHandoff, 'Declined. It was moved to Done.');
  };
  const give = async (f: File | undefined) => {
    if (!f || busy) return;
    if (f.size > MAX_FILE) { setMsg({ text: 'The file is larger than 25 MB.', err: true }); return; }
    if (!api.inboxSendFile) { setMsg({ text: RESTART, err: true }); return; }
    void run(api.inboxSendFile(replyTarget(it), f.name, new Uint8Array(await f.arrayBuffer())), async () => { await reloadThreads(); setMsg({ text: 'Sent.', err: false }); });
  };
  const copy = () => void navigator.clipboard.writeText(`Please do this and I will approve it here in chat: ${n?.ask || sug?.text || it.subject} (from ${it.sender}: ${it.subject})`)
    .then(() => setMsg({ text: 'Copied. Paste it in chat.', err: false }), () => setMsg({ text: 'Could not copy.', err: true }));

  return (
    <section className="ib-reply" aria-label="Reply">
      {n?.url && <div><button type="button" className="btn" title={n.url} disabled={busy} onClick={() => x && void run(api.handoffOpenLink(x), () => setMsg({ text: 'Opened in your browser.', err: false }))}><ExternalLink size={15} />Open the page</button>
        {' '}<a className="ib-faint" href={n.url} target="_blank" rel="noopener noreferrer">{n.url}</a></div>}
      {sug && (canSuggest
        ? <button type="button" className="ib-sug" disabled={busy} onClick={suggest}><ReplyIcon size={16} aria-hidden="true" /><span><b>Suggested reply</b><span>{sug.text}</span></span></button>
        : <p className="ib-suggest"><b>Suggested reply</b> {sug.text}</p>)}
      {n?.secret && <p className="ib-faint">Never type a password, key or token into the dashboard.</p>}
      {inChat && <div><p className="ib-faint">This one is a chat ask: a reply cannot allow a permission, install, delete, push or publish.</p>
        <button type="button" className="btn" onClick={copy}><ClipboardCopy size={15} />Copy the sentence for chat</button></div>}
      {blocker === 'permission' && <p className="ib-faint">Answer this one with its own buttons above.</p>}
      {n?.file && <label className="btn ib-drop"
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void give(e.dataTransfer.files[0]); }}>
        <Upload size={15} />Pick or drop a file: {n.file.what}
        <input type="file" hidden accept={n.file.exts.join(',')} disabled={busy} onChange={(e) => { void give(e.target.files?.[0]); e.target.value = ''; }} />
      </label>}
      {!closed && blocker !== 'permission' && <form onSubmit={(e) => { e.preventDefault(); send(text.trim()); }}>
        {!!n?.choices.length && <div className="ib-choices" role="group" aria-label="Choices (fill in the reply)">
          {n.choices.map((c) => <button type="button" key={c} className="ib-tool" disabled={busy} title="Put this in the reply" onClick={() => { setText(c); box.current?.focus(); }}>{c}</button>)}</div>}
        <textarea ref={box} className="ib-note" rows={3} maxLength={MAX_REPLY} value={text} aria-label="Your reply" placeholder="Write a reply (no passwords or keys)"
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(text.trim()); } }} />
        <div className="ib-sendrow"><button type="submit" className="btn btn-primary" disabled={busy || !text.trim()} title="Send (Ctrl+Enter)"><Send size={15} />Send</button>
          <span className="ib-faint">Ctrl+Enter sends. What you type is never taken as an approval.</span></div>
      </form>}
      {msg && <div className={`ib-msg${msg.err ? ' err' : ''}`} role="status">{msg.text}</div>}
    </section>
  );
}

const STATE_TIP = { Sent: 'Saved. It joins the queue the next time the vault is read.', Waiting: 'In the queue. The answer shows here when that task has run.', Answered: 'The answer is below.' };

/** His replies and the role's answers, oldest first, as messages under the original one. */
export function Thread({ t, color }: { t: ReplyThread; color: string }) {
  return (
    <section className="ib-thread" aria-label="Replies">
      {t.replies.map((r) => <ThreadPair key={r.id} r={r} color={color} />)}
    </section>
  );
}

function ThreadPair({ r, color }: { r: Reply; color: string }) {
  const state = replyState(r), a = r.answer;
  return <>
    <article className="ib-tmsg mine">
      <header><b>You</b><span>to {r.to}</span><time>{Message.whenText(r.at, false)}</time></header>
      <p className="ib-ttext">{r.text}</p>
      <p className="ib-tstate" title={STATE_TIP[state]}>{state === 'Waiting' ? <Clock size={13} aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}{state}{state === 'Waiting' && ` for ${r.to}`}{r.note && `. The task is parked: ${r.note}`}</p>
    </article>
    {a && <article className="ib-tmsg" style={{ '--ib-who': color } as CSSProperties}>
      <header><RoleIcon className="ib-avatar sm" role={r.to} size={20} fallback={initials(r.to)} /><b>{r.to}</b><span>to Colin</span>{a.date && <time>{Message.whenText(Date.parse(`${a.date}T12:00:00`), true)}</time>}</header>
      {renderMarkdown(a.text)}
    </article>}
  </>;
}
