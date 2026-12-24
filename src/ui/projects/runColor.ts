// V1.5.137-2: the run color in the UI (rule: core/runcolor.js). The run bar publishes what it shows; every view reads the same pick.
import { useSyncExternalStore } from 'react';
import runColorMod from '../../core/runcolor.js';
import { useRunState } from './runState';
import type { VaultData } from '../graph/model';
import { DEBUGGER_COLOR, NEUTRAL_COLOR, VAULT_COLOR, projectColor, type ProjectColor } from '../tokens';
import { DEBUG_CARD, GT, QSlots, VAULT_CARD } from './taskRole';

const rule = runColorMod as unknown as { pickRun(shown: string, running: string[]): string };

export const runLabel = (name: string) => (name === QSlots.KEYS.debug ? DEBUG_CARD : name === QSlots.KEYS.vault ? VAULT_CARD : name);
export function colorOfRun(name: string): ProjectColor {
  if (name === QSlots.KEYS.debug) return DEBUGGER_COLOR;
  if (name === QSlots.KEYS.vault) return VAULT_COLOR;
  return !name || name === GT ? NEUTRAL_COLOR : projectColor(name);
}

let shown = '';
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function setShownRun(name: string) { if (name !== shown) { shown = name; subs.forEach((f) => f()); } }

export interface RunColorState { name: string; color: ProjectColor; running: string[]; auto: boolean }
export function useRunColor(data: VaultData | null): RunColorState {
  const picked = useSyncExternalStore(subscribe, () => shown);
  const state = useRunState(data), running = state.running;
  const name = rule.pickRun(picked, running);
  const auto = !!name && state.auto(name);
  return { name, color: colorOfRun(name || picked), running, auto };
}
