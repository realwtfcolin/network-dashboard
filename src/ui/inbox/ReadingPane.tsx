// V1.5.34: the Inbox reading pane (full screen with a back arrow on the phone).
// V1.5.147: the item reads like an email: title, sender, date, a readable column, pictures, attachments (model: core/inboxmessage.js).
// V1.5.148: the replies and the reply box under it (AnswerBox.tsx) took the place of Approve, Decline and the answer field.
import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowLeft, Archive, Clock, FileText, FolderKanban, Image as ImageIcon, MailOpen, RotateCcw, Trash2, type LucideIcon } from 'lucide-react';
import { api, type InboxFile } from '../api';
import { goTo } from '../nav';
import { jumpToReport } from '../admin/jump';
import { Modal } from '../components/Modal';
import { RoleIcon } from '../components/RoleIcon';
import { initials } from '../overview/model';
import { renderMarkdown } from '../reports/markdown';
import { LABEL_CLASS } from './InboxList';
import { Message, dayOnlyKey, type Folder, type Mail, type Row } from './inboxModel';
import { TRASH } from './inboxorg';
import { BlockerRow } from '../blockers/BlockerRow';
import { ReplyBox, Thread } from './AnswerBox';
import { UsageReport } from './UsageReport';
import { blockerForItem, useBlockers } from '../blockers/useBlockers';

interface Props {
  row: Row | null; folder: Folder; onBack: () => void; onDone: (key: string) => void;
  onRead: (keys: string[]) => void; onArchive: (keys: string[]) => void; onSnooze: (keys: string[]) => void;   // V1.5.145: the list toolbar's handlers
  onDelete: (keys: string[]) => void; onRestore: (keys: string[]) => void; onPurge: (keys: string[]) => void;
}

export function ReadingPane({ row, folder, onBack, onDone, onRead, onArchive, onSnooze, onDelete, onRestore, onPurge }: Props) {
  const { rows: blockers } = useBlockers(row?.key);   // V1.5.60: the open item shows its blocker's action row
  const mail = row?.item?.mail, files = useMailFiles(mail);

  if (!row) return <div className="ib-pane ib-pane-empty"><p>Pick an item to read it.</p></div>;
  const it = row.item, x = it?.handoff;
  const openHistory = () => { if (!it?.report) return; jumpToReport(it.report.project, it.report.file, false); goTo('Admin'); };
  const blk = blockerForItem(blockers, it);
  const when = Message.whenText(it?.thread ? it.thread.time : row.snap.time, dayOnlyKey(row.key));   // the list shows the last reply's time, the message its own

  // V1.5.145: these only move the message; in Archive and Deleted only the ones that apply show (as in the list toolbar)
  const inTrash = folder === TRASH, live = folder !== 'Archive' && !inTrash;
  const icon = (label: string, title: string, Icon: LucideIcon, run: (keys: string[]) => void) => (
    <button type="button" className="btn ib-icon" aria-label={label} title={title} onClick={() => run([row.key])}><Icon size={15} /></button>
  );

  return (
    <article className="ib-pane ib-mail" aria-label="Message">
      <header className="ib-pane-head">
        <button type="button" className="ib-back" aria-label="Back to the list" title="Back to the list (u)" onClick={onBack}><ArrowLeft size={17} /></button>
        <div className="ib-mail-top">
          <div className="ib-mail-title"><h2 className="ib-h">{row.snap.subject}</h2><span className={`ib-label ${LABEL_CLASS[row.snap.label]}`}>{row.snap.label}</span></div>
          <div className="ib-mail-from" style={{ '--ib-who': it ? it.color : 'var(--faint)' } as CSSProperties}>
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
        </div>
      </header>
      <div className="ib-body">
        <div className="ib-col">
          {blk && <BlockerRow b={blk} layout="wide" onDone={() => onDone(row.key)} />}
          {!it && <p className="ib-p ib-faint">This item was handled and is no longer open. It is kept here in Archive.</p>}
          {it?.usage && <UsageReport r={it.usage} />}
          {it && mail && !it.usage && <>
            <section>
              <h3 className="ib-h3">What happened</h3>
              {renderMarkdown(mail.happened)}
            </section>
            <MailImages key={'i' + row.key} files={files} />
            {mail.need && <section className="ib-need">
              <h3 className="ib-h3">What I need from you</h3>
              {renderMarkdown(mail.need)}
            </section>}
            {(files.length > 0 || it.report) && <section>
              <h3 className="ib-h3">Attachments</h3>
              <ul className="ib-files">
                {it.report && <li><FileText size={15} aria-hidden="true" /><span>{it.report.file}</span><button type="button" className="ib-linkbtn" onClick={openHistory}>Open full report in History</button></li>}
                {files.map((f) => <li key={f.path}>{isPicture(f) ? <ImageIcon size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}<span title={f.path}>{f.name}</span>
                  {f.folder && <button type="button" className="ib-linkbtn" onClick={() => void api.openFolder(f.folder)}>Show in folder</button>}</li>)}
              </ul>
            </section>}
            {(mail.details || x) && <details className="ib-details">
              <summary>Details</summary>
              {renderMarkdown(mail.details)}
              {x && <p className="ib-faint">A {x.type} from {x.from} to {x.to}, {x.date}</p>}
            </details>}
          </>}
          {it?.thread && <Thread t={it.thread} color={it.color} />}
          {it && !inTrash && <ReplyBox key={'r' + row.key} it={it} blocker={blk?.kind} onDone={() => onDone(row.key)} />}
        </div>
      </div>
      <div className="ib-actions">
        {it && !it.usage && it.project && <>
          <button type="button" className="btn" onClick={() => goTo('Projects')}><FolderKanban size={15} />Open the project</button>
          <span className="ib-vsep" aria-hidden="true" />
        </>}
        {inTrash ? <>
          {icon('Restore', 'Restore', RotateCcw, onRestore)}
          {icon('Delete forever', 'Delete forever (asks first)', Trash2, onPurge)}
        </> : <>
          {icon('Mark read', 'Mark read', MailOpen, onRead)}
          {live && icon('Archive', 'Archive (e)', Archive, onArchive)}
          {live && icon('Snooze', 'Snooze until tomorrow 08:00', Clock, onSnooze)}
          {icon('Delete', 'Delete (moves to Deleted)', Trash2, onDelete)}
        </>}
      </div>
    </article>
  );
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
