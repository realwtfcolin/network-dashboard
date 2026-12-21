// V1.5.81: foldable cards. ONE fold state for every card on the Projects tab (project cards and the three task cards), remembered between restarts.
// Folded = the header only: avatar, name, status line, version badge and the chevron. The card is still selectable (run bar target) and still lights up while it runs.
import { useSyncExternalStore } from 'react';
import { ChevronDown } from 'lucide-react';

const KEY = 'nd-pj-folded';
const load = (): Set<string> => { try { const a = JSON.parse(localStorage.getItem(KEY) || '[]'); return new Set(Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []); } catch { return new Set(); } };
let folded = load();
const subs = new Set<() => void>();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify([...folded])); } catch { /* kept in memory only */ } subs.forEach((f) => f()); };

export const isFolded = (name: string) => folded.has(name);
export function setFolded(names: string[], value: boolean) { const next = new Set(folded); for (const n of names) { if (value) next.add(n); else next.delete(n); } folded = next; save(); }
export const toggleFold = (name: string) => setFolded([name], !folded.has(name));
/** Re-read the saved set (tests, and another window). */
export const reloadFolded = () => { folded = load(); subs.forEach((f) => f()); };
/** True while this card is folded. */
export const useFolded = (name: string): boolean => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => folded.has(name));
/** True when every one of these cards is folded (the Fold all / Unfold all button flips between the two). */
export const useAllFolded = (names: string[]): boolean => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => names.length > 0 && names.every((n) => folded.has(n)));

/** The small chevron in a card's header. It never starts the card's own click (selecting the run bar target). */
export function FoldButton({ name, folded: isF }: { name: string; folded: boolean }) {
  return (
    <button type="button" className={`pcard-fold${isF ? ' on' : ''}`} aria-expanded={!isF} aria-label={`${isF ? 'Unfold' : 'Fold'} ${name}`} title={isF ? 'Unfold the card' : 'Fold the card to its header'}
      onClick={(e) => { e.stopPropagation(); toggleFold(name); }} onKeyDown={(e) => e.stopPropagation()}>
      <ChevronDown size={16} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}

let ver = 0;
const tickSubs = new Set<() => void>();
subs.add(() => { ver++; tickSubs.forEach((f) => f()); });
/** A number that changes whenever any card is folded or unfolded: call it once in a component that draws many cards with `isFolded(name)`. */
export const useFoldTick = (): number => useSyncExternalStore((f) => { tickSubs.add(f); return () => { tickSubs.delete(f); }; }, () => ver);
