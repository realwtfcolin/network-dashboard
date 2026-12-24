// V1.5.64: the Nightly vault check and the Debugger are run-bar targets like any project card. V1.5.136-1: each has its own run slot,
// so the run machinery (meter, locks, Stop, exit events) uses the slot key (core/qslots.js) as the target's name.
// This module holds the card targets and the one "queue then run" step.
import { api } from '../api';
import type { Project } from '../graph/model';
import slotsMod from '../../core/qslots.js';

export type Queue = 'general' | 'debug' | 'vault';
export const QSlots = slotsMod as unknown as {
  KEYS: Record<Queue, string>; keyOf(q: string): string; keyOfRole(role: string): string; queueOf(name: string): Queue | ''; isSlotKey(name: string): boolean; isTaskKey(name: string): boolean;
};

// V1.5.78 (Colin): the cards are named "Vault check" and "Debugging tasks" (display names only: the role is still the Debugger, the skill is still Nightly Vault Check)
export const VAULT_CARD = 'Vault check', DEBUG_CARD = 'Debugging tasks', GT = 'General tasks';
export const VAULT_ROLE = 'Vault Librarian', DEBUG_ROLE = 'Debugger';
export const roleOfCard = (name: string | null | undefined) => (name === VAULT_CARD ? VAULT_ROLE : name === DEBUG_CARD ? DEBUG_ROLE : '');

/** A run-dock target for one of the two task cards: the General tasks project plus a label and a role. */
export type RoleTarget = Project & { label: string; taskRole: string; waiting: number; canRun: boolean; runWhy: string };
export const isRoleTarget = (p: Project | undefined): p is RoleTarget => !!p && typeof (p as RoleTarget).taskRole === 'string' && !!(p as RoleTarget).taskRole;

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
