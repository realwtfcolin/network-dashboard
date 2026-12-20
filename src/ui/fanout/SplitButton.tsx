// V1.3.9-4: "Split into parallel workers" for one task. Asks `fanout:plan`; the pop-up shows the workers, the pieces, the
// estimated usage and the gate result, or the plain refusal. Confirm starts it (the main process plans again first);
// Cancel has focus and Esc closes. A task names its pieces in its own text: "Split: name :: question :: files || ...".
import { useState } from 'react';
import { api, armConfirmed, isRemote, LOCAL_ONLY_NOTE, type FanoutPlan } from '../api';
import { Bolts } from '../components/Bolts';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';

export function SplitButton({ task, onStarted }: { task: string; onStarted?: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<FanoutPlan | null>(null);
  const [refusal, setRefusal] = useState<string[]>([]);

  const ask = async () => {
    setBusy(true); setPlan(null); setRefusal([]); setOpen(true);
    try {
      const r = await api.fanoutPlan({ task });
      if (r && r.ok) setPlan(r.plan);
      else setRefusal((r && (r.reasons || (r.error ? [r.error] : []))) || ['The splitter did not answer.']);
    } catch (e) { setRefusal([String((e as Error).message || e)]); }
    setBusy(false);
  };
  const go = async () => {
    armConfirmed();   // V1.4.1: this pop-up's Confirm is the confirm the web server asks for
    setBusy(true);
    try {
      const r = await api.fanoutStart({ task });
      if (r && r.ok) { setOpen(false); onStarted?.(); }
      else setRefusal((r && (r.reasons || (r.error ? [r.error] : []))) || ['It could not start.']);
    } catch (e) { setRefusal([String((e as Error).message || e)]); }
    setBusy(false);
  };

  // V1.4.2: starting workers stays on the PC; in the web UI the Split button is hidden and the note says why.
  if (isRemote) return <span className="fo-q" title={LOCAL_ONLY_NOTE}>Start workers on the PC</span>;
  return (
    <>
      <Button className="fo-split" onClick={() => void ask()} title="Run read-only pieces of this task as parallel workers, then merge">Split into parallel workers</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Split into parallel workers" width={460}>
        <div className="fo-body">
          {busy && !plan && refusal.length === 0 && <p>Checking the plan…</p>}
          {refusal.length > 0 && (<><p><b>Not now.</b></p><ul>{refusal.map((s, i) => <li key={i}>{s}</li>)}</ul></>)}
          {plan && (
            <>
              <p><b>{plan.count} workers</b> on “{plan.task}” ({plan.workers[0]?.model} <Bolts level={plan.workers[0]?.effort} />); merged by the {plan.mergeRole}.</p>
              <ol>{plan.workers.map((w) => <li key={w.n}><b>{w.name}</b><span className="fo-q"> {w.brief[0].replace(/^Question:\s*/, '')}</span></li>)}</ol>
              <p>Estimated usage: {plan.estFivePct == null ? 'not enough readings yet' : `about ${plan.estFivePct}% of the 5-hour window and ${plan.estWeekPct}% of the week`} (spend cap ${plan.maxCostUsd}).</p>
              <p>Gate: 5-hour {plan.gate.five ?? '?'}% (limit {plan.gate.maxFive}%), week {plan.gate.weekly ?? '?'}% (limit {plan.gate.maxWeek}%). Passed.</p>
            </>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button autoFocus onClick={() => setOpen(false)}>Cancel</Button>
          {plan && <Button variant="primary" disabled={busy} onClick={() => void go()}>Confirm</Button>}
        </div>
      </Modal>
    </>
  );
}
