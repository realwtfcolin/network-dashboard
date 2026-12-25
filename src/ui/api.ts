// V1.3.0 (R7a): typed wrapper over `window.api` (exposed by preload.js). Keep in step with preload.js.
// Return shapes that are not obvious from the main-process handlers are `unknown` until a later round types them.
// When `window.api` is missing (plain browser, `npm run ui:dev` outside Electron) a safe stub is used instead.
import { chooseTransport } from './transport';

export type Level = 'Low' | 'Medium' | 'High' | string;
export interface HandoffRef { date: string; from: string; to: string; type: string; text: string }
export interface RunExit { code?: number | null; [k: string]: unknown }

// V1.3.2: `usage:overview` (src/main-usage.js). Times are ms since epoch; percents 0 to 100.
export interface UsagePoint { t: number; est: boolean; five: number; weekly: number; label: string; /** project named on the log line itself (V1.5.17), '' when none */ project?: string }
export interface UsageLive { five: number | null; weekly: number | null; fiveResets: number | null; weekResets: number | null; at: number; source?: string }
/** V1.5.115: one finished 5-hour window (src/core/windowreport.js). */
export interface WindowReport {
  id: number; start: number; end: number; used: number; weekly: number; summary: string;
  shares: { project: string; points: number; pct: number }[];
  runs: { name: string; project: string; role: string; outcome: string; minutes: number; used: number }[];
  biggest: { name: string; used: number; minutes: number; outcome: string } | null;
}
export interface InboxFile { path: string; name: string; folder: string; bytes: number; image: string }
/** V1.5.148: the message a reply belongs to, his replies and the role's answers (src/core/inboxanswer.js). */
export interface ReplyMessage {
  key: string; subject: string; sender: string; project: string; time: number; happened: string; need: string; details: string;
  images: string[]; files: string[]; report: { project: string; file: string } | null;
}
export interface ReplyTarget extends ReplyMessage { handoff?: HandoffRef }
export interface Reply { id: string; at: number; text: string; to: string; seen?: boolean; note?: string; answer: { date: string; ok: boolean; text: string } | null; run?: { state: 'waiting' | 'started' | 'blocked'; why: string } }
export interface ReplyThread extends ReplyMessage { replies: Reply[] }
export interface UsageOverview {
  windowReports?: WindowReport[];
  ok: true; points: UsagePoint[]; live: UsageLive | null;
  /** V1.5.40: live = fresh status-line reading, stale = older than 10 min, none = no reading yet, error = file unreadable */
  state?: 'live' | 'stale' | 'none' | 'error'; lastUpdated?: number | null; liveError?: string; lastRealAt?: number | null;
  resets: { five: number | null; week: number | null };
  /** round id (V1.2.63, R24) -> project name */
  roundProject: Record<string, string>;
  projects: string[];
}
export type UsageOverviewResult = UsageOverview | { ok: false; error: string };

// V1.3.5 (R7d): the Overview inbox and Activity tickers.
/** One handoff line as `loadVault()` gives it (Claude/Agents/Handoffs.md). */
export interface HandoffLine extends HandoffRef {
  status: string; needsColin?: boolean; summary?: string; details?: string; tag?: string;
  ask?: { title?: string | null; ask?: string | null; decision?: string | null; reason?: string | null } | null;
}
/** `runlog:list` entry (src/core/runlog.js); missing fields are 'n/a'. */
export interface RunLogEntry { date: string; stamp: string; version: string; result: string; role: string; model: string; effort: string; minutes: string; cost: string; files: string; summary: string; file: string }
/** V1.4.4 `queue:list` (src/main-queue.js): CURRENT ROUND and the open rounds of one project, in the order the runner takes them. */
export type QueueStatus = 'queued' | 'next' | 'later' | 'parked' | 'needs-colin';
/** V1.5.12-6: with `full`, each row also carries summary, priority, itemsTotal and status (src/core/queuedetail.js). */
export interface QueueRow { id: string; title: string; open: number; summary?: string; priority?: string; itemsTotal?: number; status?: QueueStatus; builder?: number; owners?: string[]; otherIds?: string[] }
export interface InstallCmd { command: string; show: string; kind: 'npm' | 'winget' | 'download'; packages?: string[]; url?: string; size?: string; folder?: string }
export interface InstallRun { status: 'idle' | 'running' | 'done' | 'failed'; command: string; lines: string[]; note: string }
export type InstallReply = ({ ok: true } & InstallRun) | { ok: false; error: string } | null;
/** V1.5.158: the one exact step an Inbox message asks for (`inbox:action`), or why there is no button for it. */
export type InboxStep = { ok: false; kind: string; why: string } | { ok: true; kind: string; button: string; show: string; project: string; effect: string; run: InstallRun | null };
export type InboxStepReply = { ok: true; action: InboxStep | null } | { ok: false; error: string } | null;
export interface Requeue { why: string; reason: string; allow?: string[]; inbox?: boolean; installs?: InstallCmd[]; askInstall?: string }
export type RequeueInfo = { ok: true; rounds: Record<string, Requeue>; tasks: Record<string, Requeue> } | { ok: false; error: string };
export interface QueueParked { id: string; title: string; parked: number; reason: string }
export interface QueueTaskRow { id: string; title: string; role: string; state: 'waiting' | 'stuck' | 'done'; handoffOnly?: boolean }
export interface QueueInfo { current: string; parkedCount?: number; total?: number; rows: QueueRow[]; parked?: QueueParked[] }

/** V1.3.11 `reports:all`: one Round Report or Archive report (src/main-reports.js). */
export interface ReportItem { key: string; project: string; file: string; archived: boolean; stamp: string; round: string; result: string; ok: boolean; problem: boolean; plain: string; needs?: string }
export type ApiResult = { ok: true; [k: string]: unknown } | { ok: false; error?: string } | null;
/** V1.3.14 `brain:data` (src/main-brain.js): roles, skills and usage estimates for the Roles & Skills tab. */
export interface BrainRole { n: string; kind: 'Mode' | 'Specialist'; d: string; me: string; sk: string; rules: string[]; hands: string[] }
export interface BrainSkill { n: string; src: 'Vault' | 'Plugin'; d: string; by: string; steps: string[] }
export interface BrainUsage {
  roles: Record<string, { pct: number; usd: number; split: Record<string, number> }>;
  skills: Record<string, { runs: number; by: Record<string, number> }>;
  totalUsd: number; reports: number; weekly: number | null;
}
export type BrainDataResult = { ok: true; roles: BrainRole[]; skills: BrainSkill[]; usage: BrainUsage; projects: string[] } | { ok: false; error: string } | null;
/** V1.3.6 `remote:status` (src/main-remote.js); links carry the token and exist only in the session that made it. */
export interface RemoteStatus {
  ok: true; on: boolean; port: number; address: string; localLink: string | null; phoneLink: string | null; linkShown: boolean;
  qr: string[] | null; command: string; tailscale: { installed: boolean; running: boolean; dnsName: string | null }; download: string;
  uiBuilt: boolean; error: string | null; note: string | null;
  lastUsed?: number | null; tokenHours?: number;   // V1.4.2: last remote request (memory only) and how long a link lasts
}
export type RemoteResult = RemoteStatus | { ok: false; error: string } | null;

/** V1.3.9 parallel workers (`fanout:*`, src/main-fanout.js); local window only. */
export interface FanoutWorkerPlan { n: number; name: string; brief: string[]; reads: string[]; writes: string; role: string; model: string; effort: string; budgetUsd: number; minutes: number }
export interface FanoutPlan { task: string; count: number; workers: FanoutWorkerPlan[]; mergeRole: string; estFivePct: number | null; estWeekPct: number | null; maxCostUsd: number; gate: { five: number | null; weekly: number | null; maxFive: number; maxWeek: number } }
export type FanoutPlanResult = { ok: true; plan: FanoutPlan } | { ok: false; reasons?: string[]; error?: string } | null;
export interface FanoutWorkerState { n: number; name: string; status: 'running' | 'done' | 'failed'; startedAt: number; endedAt?: number; line?: string }
export interface FanoutStatus { pid: number; task: string; state: 'running' | 'merging' | 'done' | 'failed' | 'stopped'; startedAt: number; endedAt?: number; workers: FanoutWorkerState[]; merge: { status: 'waiting' | 'running' | 'done' | 'failed'; startedAt?: number; endedAt?: number; line?: string; result?: string | null }; usageAfter?: string }
export type FanoutStatusResult = { ok: true; status: FanoutStatus | null } | { ok: false; error: string } | null;

/** V1.3.15 `admin:history` (src/main-admin.js). */
export interface AdminRun { project: string; stamp: string; version: string; result: string; minutes: string; cost: string; file: string; usage: number | null }
export interface AdminGroup { key: string; severity: 'failed' | 'warn' | 'parked' | 'needs'; cause: string; count: number; latest: string; reports: { project: string; file: string; archived: boolean; stamp: string }[] }
export type AdminHistoryResult = { ok: true; runs: AdminRun[]; groups: AdminGroup[]; reportsScanned: number } | { ok: false; error: string } | null;

export interface AdminProject { name: string; slug: string; general: boolean; dir: string; paused: boolean; pauseText: string | null; lock: 'none' | 'running' | 'stale' }
export type AdminStateResult = { ok: true; projects: AdminProject[] } | { ok: false; error: string } | null;

export interface DashboardApi {
  adminHistory(): Promise<AdminHistoryResult>;
  adminState(): Promise<AdminStateResult>;
  fanoutPlan(input: { task: string; pieces?: unknown[]; mergeRole?: string }): Promise<FanoutPlanResult>;
  fanoutStart(input: { task: string; pieces?: unknown[]; mergeRole?: string }): Promise<FanoutPlanResult>;
  fanoutStop(): Promise<ApiResult>;
  fanoutStatus(): Promise<FanoutStatusResult>;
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
  ghInit(dir: string): Promise<unknown>;
  ghCliStatus(): Promise<unknown>;
  ghInspect(dir: string): Promise<unknown>;
  ghCreate(dir: string, name: string, isPublic: boolean, opts?: { description?: string; confirmed?: boolean }): Promise<unknown>;
  ghAddRemote(dir: string, url: string): Promise<unknown>;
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
  openProjectTerminal(dir: string): Promise<unknown>;
  openClaude(opts?: { interview?: { name: string; idea?: string } }): Promise<unknown>;
  copyPrompt(): Promise<unknown>;
  openVault(): Promise<unknown>;
  obsidianStatus(): Promise<unknown>;
  openObsidian(): Promise<unknown>;
  openReports(name: string): Promise<unknown>;
  listReports(name: string): Promise<unknown>;
  runLogList(name: string): Promise<{ ok: true; all: RunLogEntry[] } | { ok: false; error: string } | null>;
  runLogDetail(name: string, file: string): Promise<unknown>;
  sendReport(name: string, file: string): Promise<unknown>;
  debugReport(name: string, file: string): Promise<unknown>;
  taskAdd(text: string, role: string): Promise<unknown>;
  vaultCheckView(): Promise<unknown>;
  vaultCheckQueue(): Promise<unknown>;
  vaultCheckSetTime(startMin: number): Promise<unknown>;
  debugCardList(): Promise<unknown>;
  debugCardStart(id: string): Promise<unknown>;
  installRun(project: string, round: string, command: string): Promise<InstallReply>;   // the Install button
  installStatus(project: string, round: string): Promise<InstallReply>;
  requeueCheck(name: string): Promise<RequeueInfo | null>;   // parked rounds and tasks that the queue pop-ups can re-queue
  requeueRound(name: string, round: string, allow?: string[]): Promise<{ ok: true } | { ok: false; error: string } | null>;
  requeueTask(id: string): Promise<{ ok: true } | { ok: false; error: string } | null>;
  blockersList(): Promise<unknown>;   // V1.5.60: needs-Colin blockers (local window only)
  blockersResolve(id: string, confirmed: boolean): Promise<unknown>;
  blockersClose(id: string, how: 'done' | 'remove', confirmed: boolean): Promise<unknown>;
  blockersDebug(id: string): Promise<unknown>;
  blockersDismiss(id: string, note?: string): Promise<unknown>;
  safecmdRun(id: string): Promise<unknown>;   // V1.5.76: Allow runs the one safe command (local window only)
  safecmdStatus(id: string): Promise<unknown>;
  handledList(): Promise<unknown>;   // V1.5.67: handled / read marks (local window only)
  handledMark(key: string, how: 'read' | 'handled', text?: string): Promise<unknown>;
  usageLog(five: number, weekly: number): Promise<unknown>;
  usageModel(): Promise<unknown>;
  usageSetResets(five: unknown, week: unknown): Promise<unknown>;
  usageTokens(): Promise<unknown>;
  usageOverview(): Promise<UsageOverviewResult | null>;
  toggleFullscreen(): Promise<boolean | null>;
  onFullscreenChanged(cb: (on: boolean) => void): void;
  onRefreshKey(cb: () => void): void;
  appStatus(): Promise<{ ok: boolean; uiBuild: string; mainChanged: boolean } | null>;   // V1.5.76
  restartApp(): Promise<{ ok: boolean } | null>;
  reloadWindow(): Promise<{ ok: boolean } | null>;
  hiveStatus(): Promise<{ ok: boolean; seen: boolean; running: boolean; version: string; lastChangeAt: string | null; health: { orphans: number; duplicates: number; warnings: number } | null } | null>;
  hiveLaunch(): Promise<{ ok: boolean; error?: string } | null>;
  liveStatus(name: string): Promise<{ ok: boolean; url: string | null; live: boolean } | null>;   // V1.5.116
  openReport(name: string, file: string, archived?: boolean): Promise<unknown>;
  queueRemove(name: string, id: string, restore?: boolean): Promise<{ ok: true } | { ok: false; error: string } | null>;   // V1.5.91
  queueTasks(): Promise<{ ok: true; general: QueueTaskRow[]; debug: QueueTaskRow[]; vault: QueueTaskRow[] } | { ok: false; error: string } | null>;
  queueTask(action: 'up' | 'down' | 'remove', ids: string[]): Promise<{ ok: true } | { ok: false; error: string } | null>;
  queueList(full?: boolean): Promise<{ ok: true; items: Record<string, QueueInfo> } | { ok: false; error: string } | null>;
  queueNext(name: string): Promise<{ ok: true; round: string } | { ok: false; error: string } | null>;
  /** V1.5.147: the files a message names, only those found inside the vault; `image` is a data URL (null on the phone). */
  inboxFiles(project: string, files: string[]): Promise<{ ok: true; files: InboxFile[] } | { ok: false; error: string } | null>;
  inboxPurge(items: { project: string; file: string }[], confirmed: boolean): Promise<{ ok: true; deleted: string[]; bytes: number; missing: number } | { ok: false; error: string } | null>;   // V1.5.84
  queueReorder(name: string, order: string[]): Promise<{ ok: true; changed: boolean; map?: Record<string, string>; order?: string[]; warn?: string } | { ok: false; error: string } | null>;   // V1.5.83
  reportsAll(): Promise<{ ok: true; items: ReportItem[] } | { ok: false; error: string } | null>;
  reportsRead(name: string, file: string, archived?: boolean): Promise<{ ok: true; text: string; raw?: string; paired?: boolean } | { ok: false; error: string } | null>;
  brainData(): Promise<BrainDataResult>;
  approveHandoff(x: HandoffRef, note?: string): Promise<ApiResult>;
  declineHandoff(x: HandoffRef, note?: string): Promise<ApiResult>;
  // V1.5.107, V1.5.148: reply to an Inbox message (PC only; null on the phone). Optional: the app may not be restarted yet after an update.
  inboxReply?(msg: ReplyTarget, text: string): Promise<ApiResult | null>;
  inboxThreads?(): Promise<{ ok: true; threads: ReplyThread[] } | { ok: false; error: string } | null>;
  inboxRunNow?(id: string): Promise<ApiResult | null>;   // V1.5.159
  inboxSendFile?(msg: ReplyTarget, name: string, bytes: Uint8Array): Promise<ApiResult | null>;
  inboxAction?(key: string): Promise<InboxStepReply>;   // V1.5.158: the message's action button (PC only)
  inboxAct?(key: string, shown: string, confirmed: boolean): Promise<InboxStepReply>;
  handoffOpenLink(x: HandoffRef): Promise<ApiResult | null>;
  autoAllSummary(st: unknown): Promise<unknown>;
  agentsList(): Promise<unknown>;
  agentsBoard(take?: { key: string; n: number }): Promise<unknown>;
  agentsCount?(provider: string, change: { add: true } | { remove: number }, confirmed: boolean): Promise<ApiResult | null>;   // V1.6.17: PC only
  providersStatus(force?: boolean): Promise<unknown>;
  providerSet(id: string, enabled: boolean): Promise<unknown>;
  remoteStatus(): Promise<RemoteResult>;
  remoteSet(on: boolean): Promise<RemoteResult>;
  remoteRotate(): Promise<RemoteResult>;
  remoteOff(): Promise<RemoteResult>;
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
  'onVaultChanged', 'onLive', 'onRunLine', 'onRunExit', 'onFullscreenChanged', 'onRefreshKey',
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
/** V1.3.6: the bridge, the remote web transport (src/ui/transport.ts) or the stub; the typed surface is the same. */
export const api: DashboardApi = chooseTransport(makeStub);
export { isRemote, onUnauthorized, armConfirmed, signOutNow, onConnection, getConnection } from './transport';
export type { SignOutReason, Connection } from './transport';
/** Shown where a local-only action is disabled in the remote web app. */
export const LOCAL_ONLY_NOTE = 'Only on the PC: this opens something on the dashboard computer.';
