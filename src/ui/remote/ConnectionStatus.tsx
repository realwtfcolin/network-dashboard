// V1.4.2-3: web-only connection status. A small chip in the header ("Connected to <this page's host>", "Reconnecting…",
// "Offline"; never the token) and a thin banner under the header that says in one sentence what is wrong and what to do.
// Nothing renders in the Electron window. Reduce motion / no pulsing: the chip never animates.
import { useEffect, useState } from 'react';
import { getConnection, isRemote, onConnection, signOutNow, type Connection } from '../api';

function useConnection(): Connection {
  const [c, setC] = useState<Connection>(getConnection());
  useEffect(() => (isRemote ? onConnection(setC) : undefined), []);
  return c;
}

const DOT: Record<Connection, string> = { connected: '#7DF9C8', reconnecting: '#F5C542', offline: '#F29A94', expired: '#F29A94' };

export function ConnectionChip() {
  const c = useConnection();
  if (!isRemote) return null;
  const host = location.hostname || 'the PC';
  const text = c === 'connected' ? `Connected to ${host.split('.')[0] || host}` : c === 'reconnecting' ? 'Reconnecting…' : c === 'offline' ? 'Offline' : 'Signed out';
  return (
    <span className="chip" role="status" title={c === 'connected' ? `Connected to ${host}` : text} style={{ gap: 6 }}>
      <i style={{ width: 8, height: 8, borderRadius: 4, background: DOT[c], display: 'inline-block' }} />
      {text}
    </span>
  );
}

export function SignOutButton() {
  if (!isRemote) return null;
  return <button type="button" className="btn" title="Forget this sign-in on this device" onClick={() => signOutNow()}>Sign out</button>;
}

export function ConnectionBanner() {
  const c = useConnection();
  if (!isRemote || c === 'connected') return null;
  const text = c === 'reconnecting' ? 'Lost the connection to the PC; trying again quietly. Nothing is lost.'
    : c === 'offline' ? 'The PC cannot be reached. Check that the dashboard is open on the PC and that Tailscale is running there.'
      : 'This link has expired. Make a new one in Settings on the PC.';
  return <div className="chip" role="status" style={{ borderRadius: 10, justifyContent: 'center', fontSize: 12.5 }}>{text}</div>;
}
