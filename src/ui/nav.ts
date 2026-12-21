// V1.5.23: a tiny shared "go to this view" hook. App registers its setView; views call goTo (like Admin > History does through a prop).
let go: ((view: string) => void) | null = null, cur: (() => string) | null = null;
export const registerNav = (f: ((view: string) => void) | null, get?: () => string) => { go = f; cur = f ? get || null : null; };
// V1.5.76: Refresh that loads a new build reloads the window; the open tab is kept through sessionStorage.
const KEEP = 'nd-view-after-reload';
export const saveViewForReload = () => { try { if (cur) sessionStorage.setItem(KEEP, cur()); } catch { /* not kept */ } };
export const takeSavedView = (): string => { try { const v = sessionStorage.getItem(KEEP) || ''; sessionStorage.removeItem(KEEP); return v; } catch { return ''; } };
export const goTo = (view: string) => { if (go) go(view); };
