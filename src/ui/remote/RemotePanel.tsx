// V1.3.6: Remote access card (Setup, PC window only). Off by default. Switch on or off, the local address, the
// Tailscale command, the link with the token and its QR code, Rotate token, and the kill switch
// "Turn remote access off now" (stops the server and revokes the token). Nothing is installed from here.
import { useEffect, useState, type ReactNode } from 'react';
import { Glass } from '../components/Glass';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { api, type RemoteResult, type RemoteStatus } from '../api';

function Qr({ rows }: { rows: string[] }) {
  const n = rows.length, q = 4;
  let d = '';
  rows.forEach((r, y) => { for (let x = 0; x < n; x++) if (r[x] === '1') d += `M${x + q},${y + q}h1v1h-1z`; });
  return (
    <svg viewBox={`0 0 ${n + q * 2} ${n + q * 2}`} width={180} height={180} role="img" aria-label="QR code of the phone link" shapeRendering="crispEdges"
      style={{ background: '#fff', borderRadius: 8 }}>
      <path d={d} fill="#000" />
    </svg>
  );
}

function Copy({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => undefined); }}>
      {done ? 'Copied' : label}
    </Button>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="mt-3">
    <div className="text-[12px] text-muted">{label}</div>
    <div className="mt-1 flex flex-wrap items-center gap-2">{children}</div>
  </div>
);
const Code = ({ children }: { children: ReactNode }) => (
  <code className="chip" style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, wordBreak: 'break-all', borderRadius: 10 }}>{children}</code>
);

export function RemotePanel() {
  const [st, setSt] = useState<RemoteStatus | null>(null);
  const [msg, setMsg] = useState<{ text: string; err: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<'rotate' | 'off' | null>(null);   // V1.4.2: confirm before Rotate or Switch off
  const take = (r: RemoteResult) => {
    if (r && r.ok) { setSt(r); setMsg(r.error ? { text: r.error, err: true } : r.note ? { text: r.note, err: false } : null); }
    else setMsg({ text: (r && r.error) || 'Remote access is not available here.', err: true });
  };
  const act = async (fn: () => Promise<RemoteResult>) => { setBusy(true); try { take(await fn()); } finally { setBusy(false); } };
  useEffect(() => { void api.remoteStatus().then(take); }, []);

  const ts = st?.tailscale;
  return (
    <Glass className="p-6">
      <div className="flex items-center gap-3">
        <h2 className="text-[17px] font-semibold">Remote access</h2>
        <div className="flex-1" />
        <button type="button" role="switch" aria-checked={!!st?.on} disabled={busy || !st} className="btn"
          title={st?.on ? 'Switch remote access off' : 'Switch remote access on'} onClick={() => void act(() => api.remoteSet(!st?.on))}>
          {st?.on ? 'On' : 'Off'}
        </button>
      </div>
      <p className="mt-2 text-[13px] text-muted">
        Open this dashboard from your phone or another computer through Tailscale. It is off until you switch it on, it only listens on
        this PC (127.0.0.1) and it stops when the app closes. Opening files, folders and Claude Code stays on the PC.
      </p>
      {msg && <p className="mt-3 text-[13px]" role="status" style={{ color: msg.err ? '#F29A94' : 'var(--muted)' }}>{msg.text}</p>}
      {st && !st.uiBuilt && <p className="mt-3 text-[13px]" style={{ color: '#F2C894' }}>The new UI is not built yet, so the link would show a notice: run npm run ui:build on the PC.</p>}

      {st?.on && (
        <>
          <Row label="Local address (this PC only)"><Code>{st.address}</Code></Row>
          {ts && !ts.installed && (
            <Row label="Tailscale">
              <span className="text-[13px]">Tailscale is not installed. Get it from <Code>{st.download}</Code> (the dashboard does not install anything).</span>
            </Row>
          )}
          {ts && ts.installed && !ts.running && (
            <Row label="Tailscale"><span className="text-[13px]">Tailscale is installed but not running. Start it and sign in, then reopen this page.</span></Row>
          )}
          {ts?.running && (
            <Row label="Run this once in a terminal on the PC (shares the dashboard on your tailnet only)">
              <Code>{st.command}</Code><Copy text={st.command} />
            </Row>
          )}
          {st.linkShown ? (
            <>
              {st.phoneLink && (
                <Row label="Phone link (contains the token: share it with no one)">
                  <Code>{st.phoneLink}</Code><Copy text={st.phoneLink} />
                </Row>
              )}
              {st.qr && <div className="mt-3 flex flex-wrap items-end gap-3"><Qr rows={st.qr} />{st.phoneLink && <Copy text={st.phoneLink} label="Copy link" />}</div>}
              {st.localLink && <Row label="Link on this PC"><Code>{st.localLink}</Code><Copy text={st.localLink} /></Row>}
            </>
          ) : (
            <p className="mt-3 text-[13px] text-muted">The link is not shown after the app restarts, because only a scrambled copy of it is kept. Rotate the token to make a new link.</p>
          )}
          {st.linkShown && !st.phoneLink && ts?.running && !ts.dnsName && (
            <p className="mt-3 text-[13px] text-muted">Tailscale is running but this PC has no tailnet name yet. Check that you are signed in to Tailscale, then reopen this page.</p>
          )}
          <p className="mt-3 text-[12px] text-muted">
            Last used: {st.lastUsed ? new Date(st.lastUsed).toLocaleString() : 'not since this was switched on'}. A link lasts {st.tokenHours ?? 168} hours; make a new one with Rotate token.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button disabled={busy} title="Make a new link; the old one stops working at once" onClick={() => setAsk('rotate')}>Rotate token</Button>
          </div>
        </>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <Button disabled={busy || !st} title="Stop the server now and revoke the token" onClick={() => setAsk('off')}
          style={{ borderColor: 'rgba(242,154,148,.6)', color: '#F29A94' }}>
          Turn remote access off now
        </Button>
      </div>
      <Modal open={ask !== null} onClose={() => setAsk(null)} title={ask === 'rotate' ? 'Make a new link?' : 'Turn remote access off?'} width={420}>
        <p className="text-[13px]">
          {ask === 'rotate' ? 'The old link stops working at once, on every phone and computer that uses it.' : 'The server stops and the link is revoked. You will need a new link to use it again.'}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button autoFocus onClick={() => setAsk(null)}>Cancel</Button>
          <Button onClick={() => { const a = ask; setAsk(null); void act(() => (a === 'rotate' ? api.remoteRotate() : api.remoteOff())); }}>
            {ask === 'rotate' ? 'Rotate token' : 'Turn off'}
          </Button>
        </div>
      </Modal>
    </Glass>
  );
}
