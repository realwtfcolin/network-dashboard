// V1.5.34: the Inbox reading pane (full screen with a back arrow on the phone).
// V1.5.147: the item reads like an email: title, sender, date, a readable column, pictures, attachments (model: core/inboxmessage.js).
// V1.5.148: the replies and the reply box under it (AnswerBox.tsx) took the place of Approve, Decline and the answer field.
import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowLeft, Archive, Clock, FileText, FolderInput, FolderKanban, Image as ImageIcon, RotateCcw, Trash2, type LucideIcon } from 'lucide-react';
import { api, type InboxFile } from '../api';
import { goTo } from '../nav';
import { jumpToReport } from '../admin/jump';
import { Modal } from '../components/Modal';
import { RoleIcon } from '../components/RoleIcon';
import { initials } from '../overview/model';
import { renderMarkdown } from '../reports/markdown';
import { LABEL_CLASS } from './InboxList';
import { Message, dayOnlyKey, fromKey, type Folder, type Kept, type Mail, type Row } from './inboxModel';
import { projectColor } from '../tokens';
import { TRASH } from './inboxorg';
import { BlockerRow } from '../blockers/BlockerRow';
import { CopyMessage, ReplyBox, Thread } from './AnswerBox';
import { UsageReport } from './UsageReport';
import { FixPanel } from './FixPanel';
import { blockerForItem, useBlockers } from '../blockers/useBlockers';

interface Props {
  row: Row | null; folder: Folder; onBack: () => void; onDone: (key: string) => void;
  onMoveMenu: (at: DOMRect, key: string) => void; onArchive: (keys: string[]) => void; onSnooze: (keys: string[]) => void;   // V1.5.145: the list toolbar's handlers
  onDelete: (keys: string[]) => void; onRestore: (keys: string[]) => void; onPurge: (keys: string[]) => void;
  reveal?: boolean;   // V1.6.5: asked for by an "Open" elsewhere, so it is readable even in Deleted
}

export function ReadingPane({ row, folder, onBack, onDone, onMoveMenu, onArchive, onSnooze, onDelete, onRestore, onPurge, reveal }: Props) {
  const { rows: blockers } = useBlockers(row?.key);   // V1.5.60: the open item shows its blocker's action row
  const { content, reading } = useContent(row);
  const mail = content?.mail, files = useMailFiles(mail);
  const [sendSlot, setSendSlot] = useState<HTMLSpanElement | null>(null);

  if (!row) return <div className="ib-pane ib-pane-empty"><p>Pick an item to read it.</p></div>;
  const it = row.item, report = content?.report, thread = content?.thread;
  const openHistory = () => { if (!report) return; jumpToReport(report.project, report.file, false); goTo('Admin'); };
  const blk = blockerForItem(blockers, it);
  const when = Message.whenText(thread ? thread.time : row.snap.time, dayOnlyKey(row.key));   // the list shows the last reply's time, the message its own

  // V1.5.145: these only move the message; in Archive and Deleted only the ones that apply show (as in the list toolbar)
  const inTrash = folder === TRASH, live = folder !== 'Archive' && !inTrash, hidden = inTrash && !reveal;
  const archived = !inTrash && !!row.st.arch;   // V1.5.152: readable, grayed out, no reply
  const icon = (label: string, title: string, Icon: LucideIcon, run: (keys: string[]) => void) => (
    <button type="button" className="btn ib-icon" aria-label={label} title={title} onClick={() => run([row.key])}><Icon size={15} /></button>
  );

  return (
    <article className="ib-pane ib-mail" aria-label="Message">
      <header className="ib-pane-head">
        <button type="button" className="ib-back" aria-label="Back to the list" title="Back to the list (u)" onClick={onBack}><ArrowLeft size={17} /></button>
        {!hidden && <div className="ib-mail-top">
          <div className="ib-mail-title"><h2 className="ib-h">{row.snap.subject}</h2><span className={`ib-label ${LABEL_CLASS[row.snap.label]}`}>{row.snap.label}</span></div>
          <div className="ib-mail-from" style={{ '--ib-who': content ? content.color : 'var(--faint)' } as CSSProperties}>
            <RoleIcon className="ib-avatar" role={row.snap.sender} size={34} fallback={initials(row.snap.sender)} />
            <div className="ib-who">
              <b>{row.snap.sender}</b>
              <span>to Colin</span>
            </div>
            <div className="ib-when">
              {when && <time>{when}</time>}
              {row.snap.project && <span><i className="ib-dot" />{row.snap.project}</span>}
            </div>
          </div>
        </div>}
      </header>
      <div className="ib-body">
        {hidden ? <div className="ib-col"><p className="ib-p ib-faint">This content has been deleted from the Inbox.</p></div> : <div className={`ib-col${archived ? ' ib-gray' : ''}`}>
          {blk && <BlockerRow b={blk} layout="wide" onDone={() => onDone(row.key)} />}
          {!it && !reading && <p className="ib-p ib-faint">This item was handled and is no longer open. {content ? 'It is kept here to read.' : 'Its text was not kept.'}</p>}
          {content?.usage && <UsageReport r={content.usage} />}
          {content && mail && !content.usage && <>
            <div className="ib-copyrow"><CopyMessage key={'c' + row.key} text={[mail.happened, mail.need && `What I need from you:\n\n${mail.need}`, mail.details].filter(Boolean).join('\n\n')} /></div>
            <section>
              <h3 className="ib-h3">What happened</h3>
              {renderMarkdown(mail.happened)}
            </section>
            {row.key.startsWith('r|') && report && <FixPanel key={'f' + row.key} project={report.project} file={report.file} />}
            <MailImages key={'i' + row.key} files={files} />
            {mail.need && <section className="ib-need">
              <h3 className="ib-h3">What I need from you</h3>
              {renderMarkdown(mail.need)}
            </section>}
            {(files.length > 0 || report) && <section>
              <h3 className="ib-h3">Attachments</h3>
              <ul className="ib-files">
                {report && <li><FileText size={15} aria-hidden="true" /><span>{report.file}</span><button type="button" className="ib-linkbtn" onClick={openHistory}>Open full report in History</button></li>}
                {files.map((f) => <li key={f.path}>{isPicture(f) ? <ImageIcon size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}<span title={f.path}>{f.name}</span>
                  {f.folder && <button type="button" className="ib-linkbtn" onClick={() => void api.openFolder(f.folder)}>Show in folder</button>}</li>)}
              </ul>
            </section>}
            {(mail.details || content.handoff) && <details className="ib-details">
              <summary>Details</summary>
              {renderMarkdown(mail.details)}
              {content.handoff && <p className="ib-faint">A {content.handoff.type} from {content.handoff.from} to {content.handoff.to}, {content.handoff.date}</p>}
            </details>}
          </>}
          {thread && <Thread t={thread} color={content!.color} />}
        </div>}
        {it && !inTrash && !archived && <ReplyBox key={'r' + row.key} it={it} blocker={blk?.kind} onDone={() => onDone(row.key)} sendSlot={sendSlot} />}
      </div>
      <div className="ib-actions">
        <span className="ib-sendslot" ref={setSendSlot} />
        <span className="ib-vsep" aria-hidden="true" />
        {inTrash ? <>
          {icon('Restore', 'Restore', RotateCcw, onRestore)}
          {icon('Delete forever', 'Delete forever (asks first)', Trash2, onPurge)}
        </> : <>
          <button type="button" className="btn ib-icon" aria-label="Move to folder" title="Move to folder" aria-haspopup="menu" onClick={(e) => onMoveMenu(e.currentTarget.getBoundingClientRect(), row.key)}><FolderInput size={15} /></button>
          {live && icon('Archive', 'Archive (e)', Archive, onArchive)}
          {live && icon('Snooze', 'Snooze until tomorrow 08:00', Clock, onSnooze)}
          {icon('Delete', 'Delete (moves to Deleted)', Trash2, onDelete)}
        </>}
        {it && !it.usage && it.project && <button type="button" className="btn ib-openproj" onClick={() => goTo('Projects')}><FolderKanban size={15} />Open the project</button>}
      </div>
    </article>
  );
}

/** V1.5.152: the live item, else the copy kept with it, else (archived earlier) rebuilt from its line or its report file. */
function useContent(row: Row | null): { content: Kept | null; reading: boolean } {
  const have: Kept | null = row ? row.item || row.snap.keep || fromKey(row.key, row.snap) : null;
  const key = row && !have && row.key.startsWith('r|') ? row.key : '';
  const [read, setRead] = useState<{ key: string; content: Kept | null }>({ key: '', content: null });
  useEffect(() => {
    if (!key) return;
    let on = true;
    const [, project, ...rest] = key.split('|'), file = rest.join('|');
    const at = (archived: boolean) => api.reportsRead(project, file, archived).catch(() => null);
    void at(false).then((r) => (r && r.ok ? r : at(true))).then((r) => {
      if (!on) return;
      let content: Kept | null = null;
      if (r && r.ok) {
        const result = (/^\*\*Result:\*\*\s*(.+)$/m.exec(r.text)?.[1] || '').trim();
        const mail = Message.fromRound({ project, round: '', fail: /^FAILED/i.test(result), text: result.replace(/^\w+\s*[:.-]\s*/, ''), file, result, facts: Message.reportFacts(r.text) });
        content = { mail, color: projectColor(project).base, report: mail.attachments.report };
      }
      setRead({ key, content });
    });
    return () => { on = false; };
  }, [key]);
  if (!key) return { content: have, reading: false };
  return read.key === key ? { content: read.content, reading: false } : { content: null, reading: true };
}

const isPicture = (f: InboxFile) => !!f.image || /\.(png|jpe?g|gif|webp|svg)$/i.test(f.name);

/** The files the message names. On the PC only those really found in the vault; the phone gets their names, no pictures. */
function useMailFiles(mail: Mail | undefined): InboxFile[] {
  const names = mail ? [...mail.attachments.images, ...mail.attachments.files] : [];
  const project = mail?.project || '', id = names.join('\n');
  const [files, setFiles] = useState<InboxFile[]>([]);
  useEffect(() => {
    setFiles([]);
    if (!id) return;
    let on = true;
    const list = id.split('\n');
    void api.inboxFiles(project, list).catch(() => null).then((r) => {
      if (!on) return;
      setFiles(r && r.ok ? r.files : list.map((path) => ({ path, name: path.split('/').pop() || path, folder: '', bytes: 0, image: '' })));
    });
    return () => { on = false; };
  }, [project, id]);
  return files;
}

/** Pictures in the message; a click opens one large. */
function MailImages({ files }: { files: InboxFile[] }) {
  const [big, setBig] = useState<InboxFile | null>(null);
  const pics = files.filter((f) => f.image);
  if (!pics.length) return null;
  return (
    <div className="ib-pics">
      {pics.map((f) => <button type="button" key={f.path} title={`Enlarge ${f.name}`} onClick={() => setBig(f)}><img src={f.image} alt={f.name} /></button>)}
      <Modal open={!!big} onClose={() => setBig(null)} title={big?.name} width={1200}>
        {big && <img className="ib-pic-big" src={big.image} alt={big.name} />}
      </Modal>
    </div>
  );
}
