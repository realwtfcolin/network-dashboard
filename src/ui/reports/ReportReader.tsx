// V1.3.11: the Reports reader panel: header with the local-only open buttons, the "Your turn" checklist, then the report.
import { useEffect, useMemo, useState } from 'react';
import { api, isRemote, LOCAL_ONLY_NOTE, type ReportItem } from '../api';
import { Button } from '../components/Button';
import { Glass } from '../components/Glass';
import { projectColor } from '../tokens';
import { renderMarkdown, splitYourTurn } from './markdown';
import { ResultIcon, resultWord } from './ResultIcon';

export function ReportReader({ item }: { item: ReportItem | null }) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [ticked, setTicked] = useState<Record<number, boolean>>({});
  const key = item ? item.key : '';

  useEffect(() => {
    setText(null); setErr(''); setNote(''); setTicked({});
    if (!item) return;
    let live = true;
    api.reportsRead(item.project, item.file, item.archived).then((r) => {
      if (!live) return;
      if (r && r.ok) setText(r.text); else setErr((r && !r.ok && r.error) || 'Could not read this report.');
    }).catch(() => live && setErr('Could not read this report.'));
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const parts = useMemo(() => (text == null ? null : splitYourTurn(text)), [text]);
  const body = useMemo(() => (parts ? renderMarkdown(parts.rest) : null), [parts]);

  const open = async (what: 'obsidian' | 'folder') => {
    if (!item) return;
    setNote('');
    const r = (what === 'obsidian' ? await api.openReport(item.project, item.file, item.archived) : await api.openReports(item.project)) as { ok?: boolean; error?: string; note?: string } | null;
    if (r && r.ok === false) setNote(r.error || 'Could not open it.'); else if (r && r.note) setNote(r.note);
  };

  if (!item) return <Glass className="rp-panel"><div className="rp-empty">Pick a report on the left to read it.</div></Glass>;
  const c = projectColor(item.project);
  return (
    <Glass className="rp-panel" aria-label="Report">
      <div className="rp-head">
        <div style={{ minWidth: 0 }}>
          <div className="rp-meta"><span className="rp-dot" style={{ background: c.base }} />{item.project}{item.round && <span>· {item.round}</span>}<span>· {item.stamp}</span>{item.archived && <span className="rp-tag">Archive</span>}</div>
          <div className="mt-1 flex items-center gap-2 text-[15px] font-semibold"><ResultIcon item={item} size={17} />{resultWord(item)}</div>
        </div>
        <div className="flex gap-2">
          <Button disabled={isRemote} title={isRemote ? LOCAL_ONLY_NOTE : 'Open this report in Obsidian'} onClick={() => open('obsidian')}>Open in Obsidian</Button>
          <Button disabled={isRemote} title={isRemote ? LOCAL_ONLY_NOTE : 'Open the Reports folder'} onClick={() => open('folder')}>Open folder</Button>
        </div>
      </div>
      <div className="rp-reader">
        {note && <p className="rp-p" style={{ color: 'var(--warn)' }}>{note}</p>}
        {err && <p className="rp-p" style={{ color: 'var(--error)' }}>{err}</p>}
        {!err && text == null && <p className="rp-p text-muted">Reading…</p>}
        {parts && parts.turn.length > 0 && (
          <div className="rp-turn">
            <div className="mb-1 text-[13px] font-semibold">Your turn</div>
            {parts.turn.map((t, i) => (
              <label key={i}>
                <input type="checkbox" checked={!!ticked[i]} onChange={() => setTicked((s) => ({ ...s, [i]: !s[i] }))} />
                <span className={ticked[i] ? 'done' : ''}>{t.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => b || a).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '')}</span>
              </label>
            ))}
          </div>
        )}
        {body}
      </div>
    </Glass>
  );
}
