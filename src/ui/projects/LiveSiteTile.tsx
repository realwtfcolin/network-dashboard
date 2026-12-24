// A project's card circle for its published site: green dot when the address answers, gray when not; a click opens it.
// V1.5.161-1: with `site`, a right-click (also the menu key and Shift+F10) opens the take offline / put online menu.
import { useEffect, useState, type MouseEvent, type ReactNode, type SyntheticEvent } from 'react';
import { api, isRemote, LOCAL_ONLY_NOTE } from '../api';
import { ContextMenu } from '../components/ContextMenu';
import sitemenuMod from '../../core/sitemenu.js';
import { DotAvatar } from './HiveTile';
import { askSiteToggle, useSiteJob, type SiteToggleProps } from './SiteToggle';

type Site = NonNullable<Awaited<ReturnType<typeof api.liveStatus>>>;
interface Item { label: string; head?: boolean; toggle?: boolean; disabled?: boolean }
const { siteMenuItems } = sitemenuMod as { siteMenuItems: (o: { siteState?: string; busy: boolean; remote: boolean; remoteNote: string }) => Item[] };
const stop = (e: SyntheticEvent) => e.stopPropagation();

export function LiveSiteAvatar({ name, offline, icon, toast, site }: { name: string; offline?: boolean; icon: ReactNode; toast: (m: string) => void; site?: Omit<SiteToggleProps, 'name'> }) {
  const [s, setS] = useState<Site | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const job = useSiteJob(name);
  useEffect(() => {
    let on = true;
    const read = () => void api.liveStatus(name).then((r) => { if (on) setS(r); }).catch(() => undefined);
    read();
    const t = window.setInterval(read, 3 * 60_000);
    return () => { on = false; window.clearInterval(t); };
  }, [name]);
  if (!s && !site) return <div className="pcard-ic">{icon}</div>;   // not available here (web view) or still checking
  const url = s?.url;
  const open = url ? () => void api.openLive(url).catch(() => toast('The site could not be opened')) : undefined;
  const base = !s ? `${name} site` : url ? `Open the ${name} site (${offline ? 'offline' : s.live ? 'live' : 'not answering'})` : `No site address recorded for ${name} (add a "Website URL:" netlify.app line to its hub note)`;
  const avatar = <DotAvatar icon={icon} on={!!s?.live && !offline} tip={site ? `${base}. Right-click for site options` : base} onOpen={open} />;
  if (!site) return avatar;
  const menu = (e: MouseEvent<HTMLElement>) => {
    e.preventDefault(); e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect(), keyed = !e.clientX && !e.clientY;   // the keyboard may give no pointer position
    setAt({ x: keyed ? r.left : e.clientX, y: keyed ? r.bottom : e.clientY });
  };
  const items = siteMenuItems({ siteState: site.siteState, busy: site.busy || !!job?.busy, remote: isRemote, remoteNote: LOCAL_ONLY_NOTE })
    .map((i) => ({ label: i.label, head: i.head, disabled: i.disabled, onClick: i.toggle ? () => void askSiteToggle({ name, ...site }) : undefined }));
  return (
    // the menu is a portal, but React still bubbles its events to the card: stop them here so nothing selects it
    <span style={{ display: 'contents' }} onClick={stop} onKeyDown={stop} onContextMenu={menu}>
      {avatar}
      {at && <ContextMenu x={at.x} y={at.y} items={items} onClose={() => setAt(null)} />}
    </span>
  );
}
