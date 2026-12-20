// V1.5.20: writes the run column's real size on the view that holds it, so the legend, detail sheet, worker chips, toast
// and the Projects scroll area leave room for it: --dock-h (dock height), --dock-w (dock width), --dock-stack (meter + gap + dock).
import { useEffect, type RefObject } from 'react';

const VARS = ['--dock-h', '--dock-w', '--dock-stack'];

export function useDockSize(stack: RefObject<HTMLElement | null>, dock: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const s = stack.current, d = dock.current, host = s?.parentElement;
    if (!s || !d || !host || typeof ResizeObserver === 'undefined') return;
    const write = () => {
      host.style.setProperty('--dock-h', `${d.offsetHeight}px`);
      host.style.setProperty('--dock-w', `${d.offsetWidth}px`);
      host.style.setProperty('--dock-stack', `${s.offsetHeight || d.offsetHeight}px`);   // phone: the column is display: contents
    };
    const ro = new ResizeObserver(write);
    ro.observe(s); ro.observe(d);
    write();
    return () => { ro.disconnect(); for (const v of VARS) host.style.removeProperty(v); };
  }, [stack, dock]);
}
