// V1.3.15: "Open report" from Admin > History: remember which report the Reports tab should select when it opens.
let pending = '';
export const reportKey = (project: string, file: string, archived: boolean) => `${project}|${archived ? 'A' : 'R'}|${file}`;
export const jumpToReport = (project: string, file: string, archived: boolean) => { pending = reportKey(project, file, archived); };
export const takeJump = () => { const k = pending; pending = ''; return k; };
