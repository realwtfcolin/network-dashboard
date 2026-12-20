// V1.3.15: "Open report": remember which report the reader should select when it opens.
// V1.5.34: the reader lives in Admin > History > Round reports; Admin and History peek (hasJump) to open there first.
let pending = '';
export const reportKey = (project: string, file: string, archived: boolean) => `${project}|${archived ? 'A' : 'R'}|${file}`;
const subs = new Set<() => void>();
export const jumpToReport = (project: string, file: string, archived: boolean) => { pending = reportKey(project, file, archived); subs.forEach((f) => f()); };
export const hasJump = () => pending !== '';
/** Called on each jump, for views that are already open (Admin, History, the reader). Returns the unsubscribe. */
export const onJump = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const takeJump = () => { const k = pending; pending = ''; return k; };
