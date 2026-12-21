// V1.5.2-2: calm pop-up for parked items only Colin can do (an Open line `to Colin` marked `needs Colin`). It shows when the
// dashboard opens and whenever the handoffs change (so also when a run ends), each line once (dismissed keys in localStorage).
// It only reads the handoffs: it never approves, closes or hides a line; the Owner Inbox keeps it. Chain lines for the
// Debugger and the Project Manager (hops 1 and 2) never trigger it. Also works in web mode (a read, no write).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { isVault } from '../graph/model';
import { onVaultChange } from '../graph/useLive';
import colinNoticeMod from '../../core/colinnotice.js';

interface Row { key: string; project: string; round: string; ids: string[]; need: string }
interface Api { pending(h: unknown[], dismissed: Set<string>, projects: string[]): Row[] }
const CN = colinNoticeMod as Api;
const STORE = 'nd.colinNotice.dismissed';
const readSet = (): Set<string> => { try { return new Set<string>(JSON.parse(localStorage.getItem(STORE) || '[]')); } catch { return new Set(); } };
const saveSet = (s: Set<string>) => { try { localStorage.setItem(STORE, JSON.stringify([...s].slice(-200))); } catch { /* storage unavailable */ } };

export function ColinNotice({ onOpenInbox }: { onOpenInbox: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);

  useEffect(() => {
    let alive = true, t: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      const d = await api.loadVault().catch(() => null);
      if (!alive || !isVault(d)) return;
      const names = d.projects.filter((p) => !p.general).map((p) => p.name);
      const next = CN.pending((d.handoffs as unknown[]) || [], readSet(), names);
      setRows((cur) => (cur.length === next.length && cur.every((r, i) => r.key === next[i].key) ? cur : next));
    };
    void load();
    const off = onVaultChange(() => { clearTimeout(t); t = setTimeout(() => void load(), 600); }, load);
    return () => { alive = false; clearTimeout(t); off(); };
  }, []);

  const later = useCallback(() => {
    const s = readSet();
    for (const r of rows) s.add(r.key);
    saveSet(s);
    setRows([]);
  }, [rows]);

  return (
    <Modal open={rows.length > 0} onClose={later} width={480} title="Something is waiting for you">
      {rows.length > 0 && (
        <>
          <div className="g-confirm">
            <div className="ov-faint">Only you can do {rows.length === 1 ? 'this one' : 'these'}. It is not an error, and nothing is lost: it stays in your Owner Inbox until you decide.</div>
            <ul className="nt-list">
              {rows.map((r) => (
                <li key={r.key}>
                  <b>{[r.project, r.round].filter(Boolean).join(' ')}{r.ids.length ? `: ${r.ids.join(', ')}` : ''}</b>
                  <div>{r.need}</div>
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button autoFocus onClick={later}>Later</Button>
            <Button variant="primary" onClick={() => { later(); onOpenInbox(); }}>Open Owner Inbox</Button>
          </div>
        </>
      )}
    </Modal>
  );
}
