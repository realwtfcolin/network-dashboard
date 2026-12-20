// V1.5.34: the Inbox tab (Gmail-style owner inbox). Left: folders Inbox (count), Starred, Snoozed, Archive. Middle: the
// list. Right: the reading pane (full screen on the phone). Keys: j/k move, Enter open, e archive, s star, u back, / search, ? help.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, Clock, Inbox as InboxIcon, Star, type LucideProps } from 'lucide-react';
import type { ComponentType, CSSProperties } from 'react';
import { useSplit } from '../components/useSplit';
import { FOLDERS, folderRows, matches, patchState, snapOf, snoozeUntil, type Folder } from './inboxModel';
import { useInbox } from './useInbox';
import { InboxList } from './InboxList';
import { ReadingPane } from './ReadingPane';
import './inbox.css';

const ICONS: Record<Folder, ComponentType<LucideProps>> = { Inbox: InboxIcon, Starred: Star, Snoozed: Clock, Archive };
const KEYS: [string, string][] = [['j / k', 'Next / previous item'], ['Enter', 'Open the item'], ['e', 'Archive'], ['s', 'Star or unstar'], ['u', 'Back to the list'], ['/', 'Search'], ['?', 'This help']];

export function InboxView() {
  const { items, state, now, counts } = useInbox();
  const [folder, setFolder] = useState<Folder>('Inbox');
  const [q, setQ] = useState('');
  const [openKey, setOpenKey] = useState('');
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [help, setHelp] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  // V1.5.47-2: the reading pane's default share is 1.5 times the old one (old 1 of 2.35 = 0.426; new 0.64), draggable, saved.
  const split = useSplit('nd.inbox.split', 0.64, 0.3, 0.75);

  const rows = useMemo(() => folderRows(items, state, folder, now).filter((r) => matches(r, q)), [items, state, folder, now, q]);
  const open = rows.find((r) => r.key === openKey) || null;
  const folderCount = (f: Folder) => (f === 'Inbox' ? counts.total : folderRows(items, state, f, now).length);
  useEffect(() => { setCursor((c) => Math.min(c, Math.max(0, rows.length - 1))); }, [rows.length]);

  const byKey = (k: string) => items.find((i) => i.key === k);
  const openItem = (k: string) => { setOpenKey(k); setCursor(Math.max(0, rows.findIndex((r) => r.key === k))); patchState([k], (s) => ({ ...s, read: true })); };
  // Archive keeps a snapshot of the live item, so it still lists the item after the vault drops it.
  const archiveKeys = (keys: string[]) => {
    const t = Date.now();
    patchState(keys, (s, k) => { const it = byKey(k); return { ...s, read: true, arch: t, snap: s.snap || (it ? snapOf(it) : undefined) }; });
    setPicked(new Set()); if (keys.includes(openKey)) setOpenKey('');
  };
  const markRead = (keys: string[]) => { patchState(keys, (s) => ({ ...s, read: true })); setPicked(new Set()); };
  const snooze = (keys: string[]) => { const t = snoozeUntil(); patchState(keys, (s) => ({ ...s, snooze: t })); setPicked(new Set()); if (keys.includes(openKey)) setOpenKey(''); };
  const star = (k: string) => patchState([k], (s) => ({ ...s, star: !s.star }));
  const pick = (keys: string[], on: boolean) => setPicked((p) => { const n = new Set(p); for (const k of keys) { if (on) n.add(k); else n.delete(k); } return n; });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) { if (e.key === 'Escape') t.blur(); return; }
      const cur = rows[cursor];
      if (e.key === 'j') setCursor((c) => Math.min(rows.length - 1, c + 1));
      else if (e.key === 'k') setCursor((c) => Math.max(0, c - 1));
      else if (e.key === 'Enter' && cur) openItem(cur.key);
      else if (e.key === 'e' && folder !== 'Archive') { const k = openKey || cur?.key; if (k) archiveKeys([k]); }
      else if (e.key === 's') { const k = openKey || cur?.key; if (k) star(k); }
      else if (e.key === 'u') setOpenKey('');
      else if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === '?') setHelp((h) => !h);
      else if (e.key === 'Escape') setHelp(false);
      else return;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div ref={split.box} className={`ib-root${openKey ? ' has-open' : ''}`} style={{ '--ib-l': `${(1 - split.frac).toFixed(3)}fr`, '--ib-r': `${split.frac.toFixed(3)}fr` } as CSSProperties}>
      <nav className="ib-folders glass" aria-label="Inbox folders">
        {FOLDERS.map((f) => {
          const Icon = ICONS[f], n = folderCount(f);
          return (
            <button key={f} type="button" className={`ib-folder${folder === f ? ' on' : ''}`} aria-pressed={folder === f} onClick={() => { setFolder(f); setOpenKey(''); setPicked(new Set()); setCursor(0); }}>
              <Icon size={16} aria-hidden="true" /><span>{f}</span>{n > 0 && <span className={`ib-fcount${f === 'Inbox' && counts.unread ? ' hot' : ''}`}>{n}</span>}
            </button>
          );
        })}
        <button type="button" className="ib-helpbtn" onClick={() => setHelp(true)} title="Keyboard keys (?)">Keys ?</button>
      </nav>
      <div className="ib-main glass">
        <InboxList folder={folder} rows={rows} now={now} openKey={openKey} cursor={cursor} picked={picked} q={q} setQ={setQ} searchRef={searchRef}
          onPick={pick} onOpen={openItem} onArchive={archiveKeys} onRead={markRead} onSnooze={snooze} onStar={star} />
      </div>
      <div className="ib-split" aria-label="Resize the reading pane" {...split.grip}><i /></div>
      <div className="ib-side glass">
        <ReadingPane row={open} onBack={() => setOpenKey('')} onDone={(k) => archiveKeys([k])} />
      </div>
      {help && (
        <div className="ib-help glass" role="dialog" aria-label="Keyboard keys" onClick={() => setHelp(false)}>
          <h3 className="ib-h3">Keyboard keys</h3>
          <dl>{KEYS.map(([k, w]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{w}</dd></div>)}</dl>
        </div>
      )}
    </div>
  );
}
