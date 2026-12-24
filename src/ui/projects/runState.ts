// V1.5.138-1: the UI's one running-state source (rule: core/runstate.js).
import { useSyncExternalStore } from 'react';
import runStateMod from '../../core/runstate.js';
import { useTaskAuto } from '../components/taskAuto';
import { liveStore } from '../graph/useLive';
import type { VaultData } from '../graph/model';

export interface RunState { running: string[]; has(key: string): boolean; auto(key: string): boolean; node(n: { id: string; project?: { name: string } | null } | null | undefined): boolean }
const rule = runStateMod as unknown as {
  runState(i: { projects: unknown[]; mine?: Set<string>; autoRuns?: string[]; taskAuto?: Record<string, unknown>; autoOn?: Set<string>; autoOff?: Set<string> }): RunState;
};
export const runStateOf = rule.runState;

export function useRunState(data: VaultData | null, local?: { autoOn: Set<string>; autoOff: Set<string> }): RunState {
  const mine = useSyncExternalStore(liveStore.subscribe, () => liveStore.get().mine);
  const taskAuto = useTaskAuto().runs as Record<string, unknown>;
  return runStateOf({ projects: data?.projects || [], mine, autoRuns: data?.autoRuns, taskAuto, ...local });
}
