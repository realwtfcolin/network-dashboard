// V1.3.0 (R7a): typed wrapper over `window.api` (exposed by preload.js). Keep in step with preload.js.
// Return shapes that are not obvious from the main-process handlers are `unknown` until a later round types them.
// When `window.api` is missing (plain browser, `npm run ui:dev` outside Electron) a safe stub is used instead.

export type Level = 'Low' | 'Medium' | 'High' | string;
export interface HandoffRef { date: string; from: string; to: string; type: string; text: string }
export interface RunExit { code?: number | null; [k: string]: unknown }

export interface DashboardApi {
  loadVault(): Promise<unknown>;
  onVaultChanged(cb: () => void): void;
  onLive(cb: (msg: unknown) => void): void;
  runStart(opts: unknown): Promise<unknown>;
  publishStart(project: string): Promise<unknown>;
  siteOffline(project: string): Promise<unknown>;
  siteOnline(project: string): Promise<unknown>;
  openRepo(url: string): Promise<unknown>;
  ghRefresh(dir: string): Promise<unknown>;
  ghPush(dir: string): Promise<unknown>;
  ghCommit(dir: string, message: string): Promise<unknown>;
  ghChanged(dir: string): Promise<unknown>;
  openLive(url: string): Promise<unknown>;
  deployStart(project: string): Promise<unknown>;
  runReattach(): Promise<unknown>;
  runStop(project: string, force?: boolean): Promise<unknown>;
  runStopExternal(project: string, force?: boolean): Promise<unknown>;
  runClearLock(project: string): Promise<unknown>;
  clearPause(project: string): Promise<unknown>;
  setPriority(project: string, level: Level): Promise<unknown>;
  now(live: unknown): Promise<unknown>;
  onRunLine(cb: (msg: unknown) => void): void;
  onRunExit(cb: (r: RunExit) => void): void;
  setupCheck(): Promise<unknown>;
  setupGit(): Promise<unknown>;
  setupProjGit(): Promise<unknown>;
  openFolder(dir: string): Promise<unknown>;
  setupFix(name: string): Promise<unknown>;
  openProjectClaude(dir: string): Promise<unknown>;
  openClaude(): Promise<unknown>;
  copyPrompt(): Promise<unknown>;
  openVault(): Promise<unknown>;
  obsidianStatus(): Promise<unknown>;
  openObsidian(): Promise<unknown>;
  openReports(name: string): Promise<unknown>;
  listReports(name: string): Promise<unknown>;
  runLogList(name: string): Promise<unknown>;
  runLogDetail(name: string, file: string): Promise<unknown>;
  sendReport(name: string, file: string): Promise<unknown>;
  debugReport(name: string, file: string): Promise<unknown>;
  taskAdd(text: string, role: string): Promise<unknown>;
  usageLog(five: number, weekly: number): Promise<unknown>;
  usageModel(): Promise<unknown>;
  usageSetResets(five: unknown, week: unknown): Promise<unknown>;
  usageEstCosts(costs: unknown): Promise<unknown>;
  usageEstRun(name: string): Promise<unknown>;
  usagePreview(name: string): Promise<unknown>;
  openReport(name: string, file: string): Promise<unknown>;
  approveHandoff(x: HandoffRef, note?: string): Promise<unknown>;
  declineHandoff(x: HandoffRef, note?: string): Promise<unknown>;
  autoAllSummary(st: unknown): Promise<unknown>;
  agentsList(): Promise<unknown>;
  providersStatus(force?: boolean): Promise<unknown>;
  providerSet(id: string, enabled: boolean): Promise<unknown>;
  flash(): void;
  saveAlert(a: unknown): void;
  chooseVault(): Promise<unknown>;
  saveLayout(l: unknown): void;
  savePanels(p: unknown): void;
  savePositions(pos: unknown): void;
}

declare global {
  interface Window { api?: DashboardApi }
}

// Methods that are fire-and-forget (ipcRenderer.send) or event listeners: the stub does nothing for them.
const VOID_METHODS = new Set<keyof DashboardApi>([
  'onVaultChanged', 'onLive', 'onRunLine', 'onRunExit',
  'flash', 'saveAlert', 'saveLayout', 'savePanels', 'savePositions',
]);

/** Browser-safe stand-in: invoke-style calls resolve to null, listeners and sends do nothing. */
function makeStub(): DashboardApi {
  return new Proxy({} as DashboardApi, {
    get: (_t, prop) => (VOID_METHODS.has(prop as keyof DashboardApi) ? () => undefined : () => Promise.resolve(null)),
  });
}

/** True when running inside the Electron window with the real preload bridge. */
export const hasBridge = typeof window !== 'undefined' && !!window.api;
export const api: DashboardApi = (typeof window !== 'undefined' && window.api) || makeStub();
