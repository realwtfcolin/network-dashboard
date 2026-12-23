// A project's card circle for its published site: green dot when the address answers, gray when not; a click opens it.
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { DotAvatar } from './HiveTile';

type Site = NonNullable<Awaited<ReturnType<typeof api.liveStatus>>>;

export function LiveSiteAvatar({ name, offline, icon, toast }: { name: string; offline?: boolean; icon: ReactNode; toast: (m: string) => void }) {
  const [s, setS] = useState<Site | null>(null);
  useEffect(() => {
    let on = true;
    const read = () => void api.liveStatus(name).then((r) => { if (on) setS(r); }).catch(() => undefined);
    read();
    const t = window.setInterval(read, 3 * 60_000);
    return () => { on = false; window.clearInterval(t); };
  }, [name]);
  if (!s) return <div className="pcard-ic">{icon}</div>;   // not available here (web view) or still checking
  const url = s.url;
  const tip = url ? `Open the ${name} site (${offline ? 'offline' : s.live ? 'live' : 'not answering'})` : `No site address recorded for ${name} (add a "Website URL:" netlify.app line to its hub note)`;
  const open = url ? () => void api.openLive(url).catch(() => toast('The site could not be opened')) : undefined;
  return <DotAvatar icon={icon} on={s.live && !offline} tip={tip} onOpen={open} />;
}
