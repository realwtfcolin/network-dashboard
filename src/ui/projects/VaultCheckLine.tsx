// V1.5.53-2 / V1.5.58 / V1.5.64: the "Nightly vault check" card (its own card next to General tasks). Same layout as every project card:
// the status line under the title is Idle or Running, one Next run row (click to change the start time, V1.5.98), no usage
// rows (V1.5.104). No run button on the card: click the card to pick it, then Run check in the run bar. Text comes from main (vaultcheck.js view()).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { CardShell } from './CardShell';
import { VAULT_COLOR } from '../tokens';
import { onQueueChange } from './queueLive';
import { Check, ChevronDown, Clock, Minus, X } from 'lucide-react';
import { Modal } from '../components/Modal';
import { BlockerRow } from '../blockers/BlockerRow';
import { useBlockers } from '../blockers/useBlockers';
import { TimePicker } from './TimePicker';

/** V1.5.98 / V1.5.111: the "Next run" value; click it to pick the start time. */
function NextRun({ text, startMin, title, onSave }: { text: string; startMin: number; title: string; onSave: (m: number) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="pcard-time" title={`${title}. Click to change the time.`} aria-haspopup="dialog" onClick={(e) => { e.stopPropagation(); setOpen(true); }} onKeyDown={(e) => e.stopPropagation()}>
        <Clock size={14} aria-hidden="true" />{text}<ChevronDown size={14} aria-hidden="true" />
      </button>
      <TimePicker open={open} startMin={startMin} onSave={onSave} onClose={() => setOpen(false)} />
    </>
  );
}

/** V1.5.155: how long ago the recorded check ran; redraws while the app is open. */
function LastCheck({ at }: { at: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  if (!at) return <>never</>;
  const m = Math.floor((now - at) / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  const text = m < 1 ? 'just now' : h < 1 ? say(m, 'minute') : d < 1 ? say(h, 'hour') : say(d, 'day');
  return <span title={new Date(at).toLocaleString()}>{text}</span>;
}

interface Step { id: string; title: string; state: 'passed' | 'failed' | 'not run'; why: string }
const MARK = { passed: { Icon: Check, word: 'passed' }, failed: { Icon: X, word: 'failed' }, 'not run': { Icon: Minus, word: 'not run' } };

/** V1.5.111: the five steps of the latest run. A click on an X opens that failure (its Inbox item's actions). */
function RecentChecks({ date, steps }: { date: string; steps: Step[] }) {
  const [openId, setOpenId] = useState('');
  const { rows } = useBlockers(`${date}|${steps.map((s) => s.state).join()}`);
  const step = steps.find((s) => s.id === openId), bk = rows.find((b) => b.kind === 'vault-check' && b.step === openId);
  return (
    <div className="vc-checks" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <h4>Recent checks{date ? ` · ${date}` : ''}</h4>
      <ul>
        {steps.map((s) => {
          const { Icon, word } = MARK[s.state];
          return (
            <li key={s.id}>
              {s.state === 'failed'
                ? <button type="button" className="vc-x" aria-label={`${s.title} failed. Open`} title={s.why} onClick={() => setOpenId(s.id)}><Icon size={14} aria-hidden="true" /></button>
                : <Icon size={14} className={s.state === 'passed' ? 'vc-ok' : 'vc-none'} role="img" aria-label={word} />}
              <span>{s.title}</span>
            </li>
          );
        })}
      </ul>
      <Modal open={!!step} onClose={() => setOpenId('')} title={step ? `${step.title} failed` : ''} width={480}>
        <p>{step?.why}</p>
        {bk && <BlockerRow b={bk} layout="wide" onDone={() => setOpenId('')} />}
      </Modal>
    </div>
  );
}

interface View { skip?: string;checks?: { at: number; date: string; steps: Step[] };startMin: number; ok?: boolean; qa?: string; on: boolean; head: string; last: string; next: string; runDisabled: boolean; runTitle: string }
export interface RoleInfo { canRun: boolean; why: string; waiting?: number }

/** `tick` changes whenever the vault data reloads, so the card follows the schedule live. `running` = this check is the run going now. */
export function VaultCheckLine({ tick, index, reduce, running, selected, onSelect, onInfo }: {
  tick: unknown; index?: number; reduce?: boolean; running: boolean; selected: boolean; onSelect: () => void; onInfo: (i: RoleInfo) => void;
}) {
  const [v, setV] = useState<View | null>(null);
  const load = useCallback(async () => {
    try { const r = (await api.vaultCheckView()) as View | null; setV(r && r.ok ? r : null); } catch { setV(null); }
  }, []);
  useEffect(() => { void load(); return onQueueChange(() => { void load(); }); }, [load, tick]);
  const can = !!v && !v.runDisabled, why = v ? (v.runDisabled ? v.runTitle : '') : 'Not loaded yet';
  useEffect(() => { onInfo({ canRun: can, why }); }, [can, why]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return null;
  const save = async (m: number) => { try { await api.vaultCheckSetTime(m); } finally { await load(); } };
  return (
    <CardShell title="Vault check" status={running ? 'Running' : v.on ? 'Idle' : 'Off'} statusKind={running ? 'running' : v.on ? 'idle' : 'paused'}
      index={index} reduce={reduce} accent={VAULT_COLOR} selected={selected} running={running} showUsage={false} onSelect={onSelect}
      pick="Pick the Vault check as the run dock's target"
      rows={[
        { label: 'Next run', value: <NextRun text={v.next.replace(/^Next: /, '')} startMin={v.startMin} title={v.head} onSave={(m) => { void save(m); }} /> },
        { label: 'Last check', value: <LastCheck at={v.checks?.at || 0} /> },
        ...(v.skip ?[{ label: 'Last night', value: v.skip, title: v.skip }] : []),
        ...(v.qa ? [{ label: 'App check', value: v.qa, title: 'The nightly app check (QA Reviewer, then Debugger): ' + v.qa }] : []),
      ]}>
      {v.checks && <RecentChecks date={v.checks.date} steps={v.checks.steps} />}
    </CardShell>
  );
}
