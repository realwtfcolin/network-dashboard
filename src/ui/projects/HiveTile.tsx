// The Hive's card circle: a click opens the app; the dot on its top left is green when it is running, gray when it is not.
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';

type Hive = NonNullable<Awaited<ReturnType<typeof api.hiveStatus>>>;

const when = (iso: string): string => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function HiveAvatar({ icon, toast }: { icon: ReactNode; toast: (m: string) => void }) {
  const [s, setS] = useState<Hive | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => void api.hiveStatus().then((r) => { if (live) setS(r); }).catch(() => undefined);
    read();
    const t = window.setInterval(read, 15_000);
    return () => { live = false; window.clearInterval(t); };
  }, []);
  if (!s) return <div className="pcard-ic">{icon}</div>;   // not available here (web view)
  const open = async () => {
    const r = await api.hiveLaunch().catch(() => null);
    toast(r && r.ok ? 'Opening The Hive' : r?.error || 'The Hive could not be started');
  };
  const state = s.running ? 'online' : 'offline';
  const tip = `${s.running ? 'Show' : 'Launch'} The Hive (${state})${s.lastChangeAt ? `. Last change ${when(s.lastChangeAt)}` : ''}`;
  return <DotAvatar icon={icon} on={s.running} tip={tip} onOpen={() => void open()} />;
}

/** The card circle with a status dot; without onOpen a click does nothing. */
export function DotAvatar({ icon, on, tip, onOpen }: { icon: ReactNode; on: boolean; tip: string; onOpen?: () => void }) {
  return (
    <button type="button" className="pcard-ic hive-ic" title={tip} aria-label={tip} aria-disabled={!onOpen}
      style={onOpen ? undefined : { cursor: 'default' }}
      onClick={(e) => { e.stopPropagation(); onOpen?.(); }} onKeyDown={(e) => e.stopPropagation()}>
      {icon}
      <span className={`hive-dot${on ? ' on' : ''}`} aria-hidden="true" />
    </button>
  );
}
