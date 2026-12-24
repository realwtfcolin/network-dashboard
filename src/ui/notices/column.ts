// V1.5.160: the one bottom-right column (rules: core/noticecolumn.js). Cards that stay sit on top, ones that fade below,
// a thin divider between them only while both show. Toast.tsx and RunNotices.tsx portal into the two slots.
// Also the one "card or toast" rule for a run's end, used by Projects, Graph and Roles.
import mod from '../../core/noticecolumn.js';
import type { RunExit } from '../api';

export const Column = mod as {
  groupOf: (life: number) => 'stay' | 'temp';
  hasDivider: (stay: number, temp: number) => boolean;
  exitToast: (r: RunExit, carded: boolean) => string;
};

let slots: Record<'stay' | 'temp', HTMLElement> | null = null;
export function noticeSlot(group: 'stay' | 'temp'): HTMLElement {
  if (!slots) {
    const div = (cls: string) => Object.assign(document.createElement('div'), { className: cls });
    const col = div('nt-stack'), stay = div('nt-slot'), line = div('nt-div'), temp = div('nt-slot');
    col.setAttribute('aria-live', 'polite');
    line.setAttribute('aria-hidden', 'true');
    line.hidden = true;
    col.append(stay, line, temp);
    document.body.appendChild(col);
    const sync = () => { line.hidden = !Column.hasDivider(stay.childElementCount, temp.childElementCount); };
    const watch = new MutationObserver(sync);
    watch.observe(stay, { childList: true });
    watch.observe(temp, { childList: true });
    slots = { stay, temp };
  }
  return slots[group];
}

const CARD_WAIT_MS = 5000;    // the card follows the vault change, which can land after the process has ended
const CARD_FRESH_MS = 15000;  // or it was made just before the exit arrived
const carded = new Map<string, number>();
const waiting = new Map<string, () => void>();

/** RunNotices calls this when it makes a card for a run. */
export function markCard(name: string) {
  const w = waiting.get(name);
  if (w) w(); else carded.set(name, Date.now());
}

/** A run ended: show a toast only if no card says so. */
export function runExitToast(r: RunExit, show: (text: string) => void) {
  const name = String(r.project || 'Run');
  const at = carded.get(name) || 0;
  carded.delete(name);
  if (r.error || r.dryRun) { show(Column.exitToast(r, false)); return; }
  if (Date.now() - at < CARD_FRESH_MS) return;
  const done = (card: boolean) => {
    clearTimeout(timer);
    waiting.delete(name);
    const text = Column.exitToast(r, card);
    if (text) show(text);
  };
  const timer = setTimeout(() => done(false), CARD_WAIT_MS);
  waiting.set(name, () => done(true));
}
