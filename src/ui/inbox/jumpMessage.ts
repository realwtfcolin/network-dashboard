// V1.6.5: "open this message": remember which one the Inbox should open when it shows (the same idea as admin/jump.ts).
let pending = '';
const subs = new Set<() => void>();
export const jumpToMessage = (key: string) => { pending = key; subs.forEach((f) => f()); };
export const peekMessage = () => pending;
export const takeMessage = () => { pending = ''; };
/** For an Inbox that is already showing. */
export const onMessageJump = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** The key of a round report's message (the same key buildItems gives it). */
export const reportMessageKey = (project: string, file: string) => `r|${project}|${file}`;
