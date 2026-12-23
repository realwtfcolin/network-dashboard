// V1.5.64: the Nightly vault check and the Debugger are run-bar targets like any project card. They run in the General tasks lane with a role,
// so the run machinery (meter, Graph node, locks, exit events) keeps using the name 'General tasks'; only the label and the task differ.
// This module holds: which role a run started from the dock belongs to (so only that card reads Running), and the one "queue then run" step.
import { useSyncExternalStore } from 'react';
import { api } from '../api';
import { onRunExitEvent } from '../graph/useLive';
import type { Project } from '../graph/model';
import { useActivity } from '../runprogress';
import stepsMod from '../../core/runsteps.js';

// V1.5.78 (Colin): the cards are named "Vault check" and "Debugging tasks" (display names only: the role is still the Debugger, the skill is still Nightly Vault Check)
export const VAULT_CARD = 'Vault check', DEBUG_CARD = 'Debugging tasks', GT = 'General tasks';
export const VAULT_ROLE = 'Vault Librarian', DEBUG_ROLE = 'Debugger';
export const roleOfCard = (name: string | null | undefined) => (name === VAULT_CARD ? VAULT_ROLE : name === DEBUG_CARD ? DEBUG_ROLE : '');

/** A run-dock target for one of the two task cards: the General tasks project plus a label and a role. */
export type RoleTarget = Project & { label: string; taskRole: string; waiting: number; canRun: boolean; runWhy: string };
export const isRoleTarget = (p: Project | undefined): p is RoleTarget => !!p && typeof (p as RoleTarget).taskRole === 'string' && !!(p as RoleTarget).taskRole;

let active = '';
const subs = new Set<() => void>();
const set = (r: string) => { if (active !== r) { active = r; subs.forEach((f) => f()); } };
onRunExitEvent((r) => { if (String(r.project || '') === GT) set(''); });
export const setActiveRole = set;
/** The role of the run the dock started from a task card ('' = none, or a run started elsewhere, e.g. by the nightly schedule). */
export const useActiveRole = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => active);

/** V1.5.128-1: which card the General tasks lane's run belongs to (runsteps.cardOfRun), for the card borders and the run bar alike. */
export function useRunCard(queue?: string): 'general' | 'debug' | 'vault' {
  const picked = useActiveRole(), run = useActivity().progress.get(GT);
  return stepsMod.cardOfRun({ role: run?.role, text: run?.task, queue, picked });
}
export const cardKind = (label: string): 'general' | 'debug' | 'vault' => (label === DEBUG_CARD ? 'debug' : label === VAULT_CARD ? 'vault' : 'general');

interface DebugRow { id: string; state: string; title: string }
export const debugRows = async (): Promise<{ rows: DebugRow[]; running: boolean } | null> => {
  try { const v = (await api.debugCardList()) as { ok?: boolean; rows?: DebugRow[]; running?: boolean } | null; return v && v.ok ? { rows: v.rows || [], running: !!v.running } : null; } catch { return null; }
};

/** Put the task for this role in the General tasks queue (the Debugger: the next waiting item). Starts nothing. */
export async function queueRole(role: string): Promise<{ ok: boolean; error?: string }> {
  try {
    if (role === VAULT_ROLE) {
      const q = (await api.vaultCheckQueue()) as { ok?: boolean; error?: string } | null;
      return q && q.ok ? { ok: true } : { ok: false, error: (q && q.error) || 'Could not queue the vault check' };
    }
    if (role === DEBUG_ROLE) {
      const d = await debugRows(), row = d && d.rows.find((r) => r.state === 'waiting');
      if (!row) return { ok: false, error: 'No debugging task is waiting' };
      const q = (await api.debugCardStart(row.id)) as { ok?: boolean; error?: string } | null;
      return q && q.ok ? { ok: true } : { ok: false, error: (q && q.error) || 'Could not queue the task' };
    }
    return { ok: false, error: 'Unknown task card' };
  } catch (e) { return { ok: false, error: (e as Error).message }; }
}
