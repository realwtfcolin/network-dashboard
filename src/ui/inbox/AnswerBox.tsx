// V1.5.107: give what the item asks for, right here: a choice or typed answer, a file, or a link to open.
// A permission, install, delete, push or publish has no button: the card copies the sentence to paste in chat.
import { useState } from 'react';
import { ClipboardCopy, ExternalLink, Send, Upload } from 'lucide-react';
import { api, type ApiResult, type HandoffLine } from '../api';
import answerMod from '../../core/inboxanswer.js';

interface Needs { ask: string; choices: string[]; file: { what: string; exts: string[] } | null; url: string; secret: boolean; chat: boolean }
const { parseNeeds, MAX_FILE } = answerMod as unknown as { parseNeeds: (t: string) => Needs; MAX_FILE: number };

export function AnswerBox({ x, subject, onDone }: { x: HandoffLine; subject: string; onDone: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const n = parseNeeds(x.text);

  const after = async (p: Promise<ApiResult | null>, ok: string, close = true) => {
    setBusy(true);
    const r = await p.catch((e: Error) => ({ ok: false as const, error: e.message }));
    if (!r || !r.ok) { setMsg({ text: !r ? 'Do this one on the PC.' : r.error || 'Could not save.', err: true }); setBusy(false); return; }
    setMsg({ text: ok, err: false });
    if (close) setTimeout(onDone, 1200); else setBusy(false);
  };
  const SENT = `Saved. ${x.from} gets your answer.`;
  const send = (a: string) => void after(api.answerHandoff(x, a), SENT);
  const give = async (f: File | undefined) => {
    if (!f || busy) return;
    if (f.size > MAX_FILE) { setMsg({ text: 'The file is larger than 25 MB.', err: true }); return; }
    void after(api.handoffFile(x, f.name, new Uint8Array(await f.arrayBuffer())), SENT);
  };
  const copy = () => void navigator.clipboard.writeText(`Please do this and I will approve it here in chat: ${n.ask || subject} (from ${x.from}, ${x.date}: ${subject})`)
    .then(() => setMsg({ text: 'Copied. Paste it in chat.', err: false }), () => setMsg({ text: 'Could not copy.', err: true }));

  return (
    <div style={{ display: 'grid', gap: 8, margin: '8px 0' }}>
      {n.url && <div><button type="button" className="btn" title={n.url} disabled={busy} onClick={() => void after(api.handoffOpenLink(x), 'Opened in your browser.', false)}><ExternalLink size={15} />Open the page</button>
        {' '}<a className="ib-faint" href={n.url} target="_blank" rel="noopener noreferrer">{n.url}</a></div>}
      {n.secret && <p className="ib-faint">Never type a password, key or token into the dashboard.</p>}
      {n.chat && <div><p className="ib-faint">This one is a chat ask: no button here can allow, install, delete, push or publish.</p>
        <button type="button" className="btn" onClick={copy}><ClipboardCopy size={15} />Copy the sentence for chat</button></div>}
      {n.choices.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {n.choices.map((c) => <button type="button" key={c} className="btn" disabled={busy} onClick={() => send(c)}>{c}</button>)}</div>}
      {n.file && <label className="btn" style={{ justifyContent: 'center', borderStyle: 'dashed', padding: 16 }}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void give(e.dataTransfer.files[0]); }}>
        <Upload size={15} />Pick or drop a file: {n.file.what}
        <input type="file" hidden accept={n.file.exts.join(',')} disabled={busy} onChange={(e) => { void give(e.target.files?.[0]); e.target.value = ''; }} />
      </label>}
      {!n.chat && !n.secret && <form style={{ display: 'flex', gap: 6 }} onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(text.trim()); }}>
        <input className="ib-note" style={{ flex: 1, margin: 0 }} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} placeholder="Or type your answer (no passwords or keys)" />
        <button type="submit" className="btn" disabled={busy || !text.trim()}><Send size={15} />Send answer</button>
      </form>}
      {msg && <div className={`ib-msg${msg.err ? ' err' : ''}`} role="status">{msg.text}</div>}
    </div>
  );
}
