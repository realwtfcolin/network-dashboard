'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  loadVault: () => ipcRenderer.invoke('vault:load'),
  onVaultChanged: (cb) => { ipcRenderer.on('vault:changed', () => cb()); },
  onLive: (cb) => { ipcRenderer.on('live:update', (_e, msg) => cb(msg)); },
  runStart: (opts) => ipcRenderer.invoke('run:start', opts),
  publishStart: (project) => ipcRenderer.invoke('publish:start', project),
  siteOffline: (project) => ipcRenderer.invoke('site:offline', project),
  siteOnline: (project) => ipcRenderer.invoke('site:online', project),
  openRepo: (url) => ipcRenderer.invoke('open:repo', url),
  ghRefresh: (dir) => ipcRenderer.invoke('gh:refresh', dir),
  ghPush: (dir) => ipcRenderer.invoke('gh:push', dir),
  ghCommit: (dir, message) => ipcRenderer.invoke('gh:commit', dir, message),
  ghChanged: (dir) => ipcRenderer.invoke('gh:changed', dir),
  ghInit: (dir) => ipcRenderer.invoke('gh:init', dir),
  ghCliStatus: () => ipcRenderer.invoke('gh:cliStatus'),
  ghInspect: (dir) => ipcRenderer.invoke('gh:inspect', dir),
  ghCreate: (dir, name, isPublic, opts) => ipcRenderer.invoke('gh:create', dir, name, isPublic, opts),
  ghAddRemote: (dir, url) => ipcRenderer.invoke('gh:addRemote', dir, url),
  openLive: (url) => ipcRenderer.invoke('open:live', url),
  deployStart: (project) => ipcRenderer.invoke('deploy:start', project),
  runReattach: () => ipcRenderer.invoke('run:reattach'),
  runStop: (project, force) => ipcRenderer.invoke('run:stop', project, !!force),
  runStopExternal: (project, force) => ipcRenderer.invoke('run:stopExternal', project, !!force),
  runClearLock: (project) => ipcRenderer.invoke('run:clearLock', project),
  clearPause: (project) => ipcRenderer.invoke('run:clearPause', project),
  setPriority: (project, level) => ipcRenderer.invoke('priority:set', project, level),
  now: (live) => ipcRenderer.invoke('now:build', live),
  onRunLine: (cb) => { ipcRenderer.on('run:line', (_e, msg) => cb(msg)); },
  onRunExit: (cb) => { ipcRenderer.on('run:exit', (_e, r) => cb(r)); },
  setupCheck: () => ipcRenderer.invoke('setup:check'),
  setupGit: () => ipcRenderer.invoke('setup:git'),
  setupProjGit: () => ipcRenderer.invoke('setup:projgit'),
  openFolder: (dir) => ipcRenderer.invoke('open:folder', dir),
  setupFix: (name) => ipcRenderer.invoke('setup:fix', name),
  openProjectClaude: (dir) => ipcRenderer.invoke('project:openClaude', dir),
  openProjectTerminal: (dir) => ipcRenderer.invoke('project:openTerminal', dir),
  openClaude: (opts) => ipcRenderer.invoke('setup:openClaude', opts),
  copyPrompt: () => ipcRenderer.invoke('setup:copyPrompt'),
  cleanReports: (yes) => ipcRenderer.invoke('vault:cleanReports', yes === true),
  openVault: () => ipcRenderer.invoke('open:vault'),
  obsidianStatus: () => ipcRenderer.invoke('obsidian:status'),
  openObsidian: () => ipcRenderer.invoke('open:obsidian'),
  openReports: (name) => ipcRenderer.invoke('open:reports', name),
  listReports: (name) => ipcRenderer.invoke('report:list', name),
  runLogList: (name) => ipcRenderer.invoke('runlog:list', name),
  runLogDetail: (name, file) => ipcRenderer.invoke('runlog:detail', name, file),
  sendReport: (name, file) => ipcRenderer.invoke('report:send', name, file),
  debugReport: (name, file) => ipcRenderer.invoke('report:debug', name, file),
  taskAdd: (text, role) => ipcRenderer.invoke('task:add', text, role),
  vaultCheckView: () => ipcRenderer.invoke('vaultcheck:view'),
  vaultCheckQueue: () => ipcRenderer.invoke('vaultcheck:queue'),
  vaultCheckSetTime: (startMin) => ipcRenderer.invoke('vaultcheck:settime', Number(startMin)),
  debugCardList: () => ipcRenderer.invoke('debugcard:list'),
  debugCardStart: (id) => ipcRenderer.invoke('debugcard:start', id),
  installRun: (project, round, command) => ipcRenderer.invoke('install:run', String(project), String(round), String(command)),
  installStatus: (project, round) => ipcRenderer.invoke('install:status', String(project), String(round)),
  inboxAction: (key) => ipcRenderer.invoke('inbox:action', String(key)),   // V1.5.158: the action button of an Inbox message
  inboxAct: (key, shown, confirmed) => ipcRenderer.invoke('inbox:act', String(key), String(shown), confirmed === true),
  requeueCheck: (name) => ipcRenderer.invoke('requeue:check', String(name)),
  requeueRound: (name, round, allow) => ipcRenderer.invoke('requeue:round', String(name), String(round), Array.isArray(allow) ? allow.map(String) : []),
  requeueTask: (id) => ipcRenderer.invoke('requeue:task', String(id)),
  blockersList: () => ipcRenderer.invoke('blockers:list'),   // V1.5.60
  blockersResolve: (id, confirmed) => ipcRenderer.invoke('blockers:resolve', id, confirmed),
  blockersClose: (id, how, confirmed) => ipcRenderer.invoke('blockers:close', id, how, confirmed),
  blockersDebug: (id) => ipcRenderer.invoke('blockers:debug', id),
  blockersDismiss: (id, note) => ipcRenderer.invoke('blockers:dismiss', id, note),
  safecmdRun: (id) => ipcRenderer.invoke('safecmd:run', id),   // V1.5.76
  safecmdStatus: (id) => ipcRenderer.invoke('safecmd:status', id),
  handledList: () => ipcRenderer.invoke('handled:list'),   // V1.5.67
  handledMark: (key, how, text) => ipcRenderer.invoke('handled:mark', key, how, text),
  usageLog: (five, weekly) => ipcRenderer.invoke('usage:log', five, weekly),
  usageModel: () => ipcRenderer.invoke('usage:model'),
  usageSetResets: (five, week) => ipcRenderer.invoke('usage:setResets', five, week),
  usageTokens: () => ipcRenderer.invoke('usage:tokens'),
  usageOverview: () => ipcRenderer.invoke('usage:overview'),
  fanoutPlan: (input) => ipcRenderer.invoke('fanout:plan', input),               // V1.3.9: parallel workers
  fanoutStart: (input) => ipcRenderer.invoke('fanout:start', input),
  fanoutStop: () => ipcRenderer.invoke('fanout:stop'),
  fanoutStatus: () => ipcRenderer.invoke('fanout:status'),
  overviewUpdates: () => ipcRenderer.invoke('overview:updates'),                 // V1.3.5: finished-round notices
  clearUpdate: (key) => ipcRenderer.invoke('overview:clearUpdate', String(key)),
  toggleFullscreen: () => ipcRenderer.invoke('window:fullscreen'),
  hiveStatus: () => ipcRenderer.invoke('hive:status'),   // The Hive tile
  hiveLaunch: () => ipcRenderer.invoke('hive:launch'),
  liveStatus: (name) => ipcRenderer.invoke('live:status', String(name)),   // V1.5.116: is the project's site answering
  appStatus: () => ipcRenderer.invoke('app:status'),   // V1.5.76
  restartApp: () => ipcRenderer.invoke('app:restart'),
  reloadWindow: () => ipcRenderer.invoke('window:reload'),
  onRefreshKey: (cb) => { ipcRenderer.on('window:refreshKey', () => cb()); },
  onFullscreenChanged: (cb) => { ipcRenderer.on('window:fullscreenChanged', (_e, on) => cb(!!on)); },
  openReport: (name, file, archived) => ipcRenderer.invoke('report:open', name, file, archived === true),
  queueList: (full) => ipcRenderer.invoke('queue:list', full === true),                            // V1.4.4: Projects queue list
  queueRemove: (name, id, restore) => ipcRenderer.invoke('queue:remove', String(name), String(id), restore === true),   // V1.5.91
  queueTasks: () => ipcRenderer.invoke('queue:tasks'),
  queueTask: (action, ids) => ipcRenderer.invoke('queue:task', String(action), Array.isArray(ids) ? ids.map(String) : []),
  queueNext: (name) => ipcRenderer.invoke('queue:next', String(name)),
  inboxFiles: (project, files) => ipcRenderer.invoke('inbox:files', String(project || ''), Array.isArray(files) ? files.map(String) : []),   // V1.5.147
  inboxPurge: (items, confirmed) => ipcRenderer.invoke('inbox:purge', Array.isArray(items) ? items.map((x) => ({ project: String(x && x.project), file: String(x && x.file) })) : [], confirmed === true),   // V1.5.84
  queueReorder: (name, order) => ipcRenderer.invoke('queue:reorder', String(name), Array.isArray(order) ? order.map(String) : []),   // V1.5.83
  reportsAll: () => ipcRenderer.invoke('reports:all'),                            // V1.3.11: Reports tab list
  reportsRead: (name, file, archived) => ipcRenderer.invoke('reports:read', String(name), String(file), archived === true),
  brainData: () => ipcRenderer.invoke('brain:data'),                              // V1.3.14: Roles & Skills tab
  adminHistory: () => ipcRenderer.invoke('admin:history'),
  adminState: () => ipcRenderer.invoke('admin:state'),
  approveHandoff: (x, note) => ipcRenderer.invoke('handoff:approve', { date: x.date, from: x.from, to: x.to, type: x.type, text: x.text }, note),
  declineHandoff: (x, note) => ipcRenderer.invoke('handoff:decline', { date: x.date, from: x.from, to: x.to, type: x.type, text: x.text }, note),
  inboxReply: (msg, text) => ipcRenderer.invoke('inbox:reply', msg, String(text)),   // V1.5.148: msg = the message he replies to (checked in core/inboxanswer.js)
  inboxThreads: () => ipcRenderer.invoke('inbox:threads'),
  inboxRunNow: (id) => ipcRenderer.invoke('inbox:runNow', String(id)),   // V1.5.159: a reply that did not start
  inboxSendFile: (msg, name, bytes) => ipcRenderer.invoke('handoff:needFile', msg, String(name), bytes),
  handoffOpenLink: (x) => ipcRenderer.invoke('handoff:openLink', { date: x.date, from: x.from, to: x.to, type: x.type, text: x.text }),
  autoAllSummary: (st) => ipcRenderer.invoke('autoall:summary', st),   // V1.2.35
  agentsList: () => ipcRenderer.invoke('agents:list'),                      // Subagents tab: roles + what each is doing
  agentsBoard: (take) => ipcRenderer.invoke('agents:board', take),                   // V1.6.0: the Agents tab
  agentsCount: (provider, change, confirmed) => ipcRenderer.invoke('agents:count', provider, change, confirmed),   // V1.6.17
  providersStatus: (force) =>ipcRenderer.invoke('providers:status', !!force), // agent providers (Claude Code, Codex)
  providerSet: (id, enabled) => ipcRenderer.invoke('providers:set', id, !!enabled),
  remoteStatus: () => ipcRenderer.invoke('remote:status'),                 // V1.3.6: remote access (local window only)
  remoteSet: (on) => ipcRenderer.invoke('remote:set', on === true),
  remoteRotate: () => ipcRenderer.invoke('remote:rotate'),
  remoteOff: () => ipcRenderer.invoke('remote:off'),
  flash: () => ipcRenderer.send('alert:flash'),
  saveAlert: (a) => ipcRenderer.send('settings:alert', a),
  chooseVault: () => ipcRenderer.invoke('vault:choose'),
  saveLayout: (l) => ipcRenderer.send('settings:layout', l),
  savePanels: (p) => ipcRenderer.send('settings:panels', p),
  savePositions: (pos) => ipcRenderer.send('vault:savePositions', pos),
});
