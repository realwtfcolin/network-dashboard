// V1.5.24-1: the notice slot in the middle of the top bar. App owns the element; notices and toasts render into it
// through a portal. With no slot (not mounted yet) they fall back to the old place.
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Slot { el: HTMLElement | null; setEl: (e: HTMLElement | null) => void }
export const NoticeSlotContext = createContext<Slot>({ el: null, setEl: () => undefined });

/** The element in the top bar. `-webkit-app-region: no-drag` on this element only; min-width 0 so the chips never move. */
export function NoticeSlot() {
  const { setEl } = useContext(NoticeSlotContext);
  return <div className="app-notice" ref={setEl} />;
}

/** Render `children` in the top-bar slot, or in place (fallback) when there is no slot. */
export function InSlot({ children }: { children: ReactNode }) {
  const { el } = useContext(NoticeSlotContext);
  return el ? createPortal(children, el) : <>{children}</>;
}

export const useHasSlot = () => !!useContext(NoticeSlotContext).el;
