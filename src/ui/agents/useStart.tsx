// V1.6.15: pick a Standby agent, then a queued card, and hold Start. What may start: core/agentstart.js, fed by the run
// dock's own gates. What starts: components/runJob.tsx, the Run button's own calls.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { useGate, useLive } from '../graph/useLive';
import { useRunState } from '../projects/runState';
import { blockFor, useBlockers } from '../blockers/useBlockers';
import { nextRun, pauseWhy, useConfirm } from '../components/RunDock';
import { runJob } from '../components/runJob';
import { HoldRun } from '../components/HoldRun';
import { Toast } from '../components/Toast';
import { useMotionPrefs } from '../motionPrefs';
import { runExitToast } from '../notices/column';
import { QSlots, DEBUG_ROLE, VAULT_ROLE } from '../projects/taskRole';
import startMod from '../../core/agentstart.js';
import type { Project } from '../graph/model';
import type { Board, Card } from './model';

type Target = Project & { label: string; taskRole: string; canRun: boolean; runWhy: string };

export function useStart(board: Board | null, refresh: () => void) {
  const [agent, setAgent] = useState<string | null>(null);
  const [cardKey, setCardKey] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const live = useLive({ onExit: (r) => runExitToast(r, setToast) });
  const { data } = live;
  const gate = useGate();
  const rs = useRunState(data);
  const { rows: blockers } = useBlockers(data);
  const { confirm, el: confirmEl } = useConfirm();
  const { reduce } = useMotionPrefs();
  const slot = board?.agents?.find((a) => a.name === agent);
  const drop = () => { setAgent(null); setCardKey(null); };

  // A selected agent that got busy (or left the list) is dropped.
  useEffect(() => { if (agent && board && (!slot || slot.key)) drop(); }, [board]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!agent) return;
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') drop(); };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [agent]);

  const levelOf = (p: Project) => (data?.priorities && data.priorities[p.general ? 'General tasks' : p.name]) || 'auto';
  const job = runJob({ data, levelOf, isRunning: (p) => rs.has(p.name), confirm, toast: setToast, markStarted: live.markStarted, markEnded: live.markEnded });

  // The same target the run dock would have for this card: a project, General tasks, or a role's own queue.
  const targetOf = (c: Card): Project | Target | undefined => {
    const list = data?.projects || [];
    if (c.round) return list.find((p) => !p.general && p.name === c.project);
    const gt = list.find((p) => p.general);
    const role = c.queue === 'debug' ? DEBUG_ROLE : c.queue === 'vault' ? VAULT_ROLE : '';
    if (!gt || !role) return gt;
    return { ...gt, name: QSlots.keyOfRole(role), label: role === DEBUG_ROLE ? 'Debugging tasks' : 'Vault check', taskRole: role, canRun: true, runWhy: '' };
  };

  const why = (c: Card, p: Project | undefined) => {
    const round = p?.currentRound && !/^none$/i.test(p.currentRound) ? p.currentRound : p?.nextRound || '';
    const running = !!p && rs.has(p.name);
    const bk = p && !p.general ? blockFor(blockers, p.name, p.currentRound && !/^none$/i.test(p.currentRound) ? p.currentRound : '') : null;
    const next = nextRun(p);
    return startMod.startBlock({
      card: c,
      first: board?.queued.find((x) => !x.round && x.queue === c.queue && !x.key.startsWith('env:'))?.key,
      gate, busy: (board?.running.length || 0) + (board?.review.length || 0), count: board?.counts?.claude || 0, usage: board?.usageStop || '',
      run: p ? { running, paused: !!p.paused && !running, pauseText: pauseWhy(p), blocked: bk?.why || '', can: next.can, why: next.why, round } : null,
    });
  };

  async function go(c: Card, p: Project) {
    if (!slot || why(c, p) || !(await job.highOk(p))) return;
    await api.agentsBoard({ key: `run:${p.name}:run`, n: slot.n }).catch(() => null);   // the run shows as this agent's
    drop();
    if ('taskRole' in p) await job.runRoleOnce(p as Target); else await job.startOne(p);
    refresh();
  }

  const button = (c: Card) => {
    const p = targetOf(c), off = why(c, p);
    return (
      <>
        <HoldRun disabled={!!off} auto={false} reduce={reduce} title={off || 'Hold to start'} ariaLabel={`Hold to start this job with ${agent}`}
          onRun={() => setToast('Hold Start to run it')} onAutoOn={() => { if (p) void go(c, p); }} onAutoOff={() => {}}>
          Start with {agent}
        </HoldRun>
        {off && <span className="ag-muted">{off}</span>}
      </>
    );
  };

  return {
    agent, card: cardKey, button,
    pickAgent: (name: string) => { setAgent((a) => (a === name ? null : name)); setCardKey(null); },
    pickCard: setCardKey,
    extras: <>{confirmEl}<Toast message={toast} onDone={() => setToast(null)} /></>,
  };
}
