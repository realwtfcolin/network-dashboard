'use strict';
// The one list of every IPC channel between the window (preload.js) and the main process. Plain Node, no Electron.
//   kind 'invoke': window asks, main answers  (ipcRenderer.invoke  <->  ipcMain.handle)
//   kind 'send'  : window tells main          (ipcRenderer.send    <->  ipcMain.on)
//   kind 'event' : main tells the window      (webContents.send    <->  ipcRenderer.on)
// preload.js runs sandboxed and cannot require this file, so the names are still typed there by hand. selfTest()
// (run by `npm run build`) reads preload.js and the main-process files and fails when a channel is used on one side
// only, or is missing from this list. To add a feature: add its channels here first, then the handler, then preload.
const CHANNELS = {
  // vault and settings (main.js)
  'vault:load': { remote: true, kind: 'invoke', owner: 'main.js', does: 'Load and parse the vault (the full data the window draws).' },
  'vault:choose': { kind: 'invoke', owner: 'main.js', does: 'Folder dialog to pick another vault.' },
  'vault:savePositions': { kind: 'send', owner: 'main.js', does: 'Save graph node positions.' },
  'vault:changed': { remote: true, kind: 'event', owner: 'main.js', does: 'Something in the vault changed: reload.' },
  'live:update': { remote: true, kind: 'event', owner: 'main.js', does: 'New run-log events and the current lock files.' },
  'now:build': { remote: true, kind: 'invoke', owner: 'main.js', does: 'Lines of the Right now panel.' },
  'priority:set': { remote: true, kind: 'invoke', owner: 'main.js', does: 'Save a project\'s Low / Medium / High / Auto level.' },
  'settings:panels': { kind: 'send', owner: 'main.js', does: 'Save the console open/closed state.' },
  'settings:layout': { kind: 'send', owner: 'main.js', does: 'Save panel sizes.' },
  'settings:alert': { kind: 'send', owner: 'main.js', does: 'Save the finished-run sound settings.' },
  'alert:flash': { kind: 'send', owner: 'main.js', does: 'Flash the taskbar button.' },
  // runs (src/main-run.js, src/main-reattach.js)
  'run:start': { remote: true, kind: 'invoke', owner: 'src/main-run.js', does: 'Start a round, a run-until-done, or one General task.' },
  'run:stop': { remote: true, kind: 'invoke', owner: 'src/main-run.js', does: 'Ask a dashboard run to stop (graceful, or forced).' },
  'run:stopExternal': { remote: true, kind: 'invoke', owner: 'src/main-run.js', does: 'Stop a run started outside the dashboard.' },
  'run:clearLock': { kind: 'invoke', owner: 'src/main-run.js', does: 'Delete a stale lock file.' },
  'run:clearPause': { remote: true, kind: 'invoke', owner: 'src/main-run.js', does: 'Resume: delete the PAUSED file.' },
  'run:reattach': { kind: 'invoke', owner: 'src/main-reattach.js', does: 'Pick up runs that kept going while the dashboard was closed.' },
  'run:line': { remote: true, kind: 'event', owner: 'src/main-run.js', does: 'One console line of a run.' },
  'run:exit': { remote: true, kind: 'event', owner: 'src/main-run.js', does: 'A run ended.' },
  'deploy:start': { kind: 'invoke', owner: 'src/main-run.js', does: 'Run the project\'s deploy script.' },
  'publish:start': { kind: 'invoke', owner: 'src/main-run.js', does: 'Build and publish to Netlify.' },
  'site:offline': { kind: 'invoke', owner: 'src/main-run.js', does: 'Replace the live site with an offline page.' },
  'site:online': { kind: 'invoke', owner: 'src/main-run.js', does: 'Publish the site again.' },
  // setup, openers, git, reports (src/main-setup.js)
  'setup:check': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Check status rows.' },
  'setup:git': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Is Git installed.' },
  'setup:projgit': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Per-project git facts.' },
  'setup:fix': { kind: 'invoke', owner: 'src/main-setup.js', does: 'npm install in a project.' },
  'setup:openClaude': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Open Claude Code in the vault.' },
  'vault:cleanReports': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Clean old reports: dry run or delete via delete-old.mjs.' },
  'setup:copyPrompt':{ kind: 'invoke', owner: 'src/main-setup.js', does: 'Copy the startup prompt.' },
  'project:openClaude': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Open Claude Code in a project folder.' },
  'project:openTerminal': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Open a plain terminal in a project folder.' },
  'open:folder': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Open a folder inside the vault in Explorer.' },
  'open:vault': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Open the vault folder.' },
  'open:obsidian': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Open the vault in Obsidian.' },
  'open:repo': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Open a github.com repo link.' },
  'open:live': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Open a netlify.app link.' },
  'open:reports': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Open a project\'s Reports folder.' },
  'obsidian:status': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Is Obsidian running with this vault.' },
  'gh:refresh': { kind: 'invoke', owner: 'src/main-setup.js', does: 'git fetch and re-read the status.' },
  'gh:push': { kind: 'invoke', owner: 'src/main-setup.js', does: 'git push the current branch.' },
  'gh:commit': { kind: 'invoke', owner: 'src/main-setup.js', does: 'git add -A and commit in a project.' },
  'gh:changed': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Count uncommitted files.' },
  'gh:init': { kind: 'invoke', owner: 'src/main-gitconnect.js', does: 'Create local git history in a project (git-manage init, no remote).' },
  'gh:cliStatus': { kind: 'invoke', owner: 'src/main-gitconnect.js', does: 'Is the GitHub CLI installed and signed in (no token read).' },
  'gh:inspect': { kind: 'invoke', owner: 'src/main-gitconnect.js', does: 'Read only: is the folder a git repository, is origin set, is there a .gitignore.' },
  'gh:create': { kind: 'invoke', owner: 'src/main-gitconnect.js', does: 'After the confirm: git init if needed, a starter .gitignore, gh repo create (private or public) and set origin; never commits or pushes.' },
  'gh:addRemote': { kind: 'invoke', owner: 'src/main-gitconnect.js', does: 'git remote add origin with a checked github.com link.' },
  'report:list': { kind: 'invoke', owner: 'src/main-setup.js', does: 'List a project\'s Round Reports.' },
  'report:send': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Add a failure report line to the Inbox.' },
  'report:open': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Open one report.' },
  'report:debug': { kind: 'invoke', owner: 'src/main-setup.js', does: 'Queue a Fix a Report General task for the Debugger.' },
  // tasks, history, usage, handoffs
  'task:add': { remote: true, kind: 'invoke', owner: 'src/main-tasks.js', does: 'Queue one General task for a role.' },
  'vaultcheck:view': { kind: 'invoke', owner: 'src/main-tasks.js', does: 'Read the nightly settings for the Nightly vault check line (read only).' },
  'vaultcheck:queue': { kind: 'invoke', owner: 'src/main-tasks.js', does: 'Queue the Vault check (one waiting line at most); during a run, one more starts after it.' },
  'vaultcheck:settime': { kind: 'invoke', owner: 'src/main-tasks.js', does: 'Save the start time of the nightly check in the app settings (local window only).' },
  'debugcard:list': { kind: 'invoke', owner: 'src/main-tasks.js', does: 'Open debugging tasks for the Debugger card (read only).' },
  'debugcard:start': { kind: 'invoke', owner: 'src/main-tasks.js', does: 'Queue the one General task for a Debugger row once (never a second).' },
  // V1.5.60: needs-Colin blockers (local window only; never remote: true)
  'blockers:list': { kind: 'invoke', owner: 'src/main-blockers.js', does: 'Open blockers (pause, stop, failed build, parked, permission) and the recent action log (read only).' },
  'blockers:resolve': { kind: 'invoke', owner: 'src/main-blockers.js', does: 'Resolve after a confirm: delete only that project\'s PAUSED- or STOP- file in Claude/Automation, never while it runs.' },
  'blockers:close': { kind: 'invoke', owner: 'src/main-blockers.js', does: 'Close a parked item after a confirm: Mark done or Remove, written into its own TWEAKS.md line; nothing runs or is deleted.' },
  'blockers:debug': { kind: 'invoke', owner: 'src/main-blockers.js', does: 'Send to Debugger: queue the one Debugger task for a blocker (never a second); deletes nothing.' },
  // V1.5.76: Allow runs the one safe command (local window only; never remote: true)
  'safecmd:run': { kind: 'invoke', owner: 'src/main-safecmd.js', does: 'Run the exact command Allow just added, once, only if it is one of five exact shapes (npm run, npm test, npm --prefix, node Claude/Automation); shell off, one at a time, never during a round.' },
  'safecmd:status': { kind: 'invoke', owner: 'src/main-safecmd.js', does: 'Status and the last output lines of that run (read only).' },
  'blockers:dismiss': { kind: 'invoke', owner: 'src/main-blockers.js', does: 'Dismiss: mark a blocker handled with an optional note; deletes nothing.' },
  // V1.5.67: the one handled / read state (local window only)
  'handled:list': { kind: 'invoke', owner: 'src/main-handled.js', does: 'Every handled or read mark (item key, how, time), read only.' },
  'handled:mark': { kind: 'invoke', owner: 'src/main-handled.js', does: 'Mark one item key read or handled after the action itself worked; changes no vault file.' },
  'runlog:list': { remote: true, kind: 'invoke', owner: 'src/main-runlog.js', does: 'Run history list.' },
  'runlog:detail': { remote: true, kind: 'invoke', owner: 'src/main-runlog.js', does: 'One run\'s summary.' },
  'usage:log': { kind: 'invoke', owner: 'src/main-usage.js', does: 'Save a real usage reading.' },
  'usage:model': { kind: 'invoke', owner: 'src/main-usage.js', does: 'Refit and return the usage model.' },
  'usage:setResets': { kind: 'invoke', owner: 'src/main-usage.js', does: 'Save the reset times.' },
  'usage:tokens': { kind: 'invoke', owner: 'src/main-usage.js', does: 'Real token counts per day, session and project from the Claude Code session logs (read-only).' },
  'window:fullscreen': { kind: 'invoke', owner: 'src/main-window.js', does: 'Toggle full screen (new UI) and return the new state.' },
  'window:fullscreenChanged': { kind: 'event', owner: 'src/main-window.js', does: 'Full screen turned on or off (button, F11 or system).' },
  'window:refreshKey': { kind: 'event', owner: 'src/main-window.js', does: 'F5 or Ctrl+R was pressed: the window refreshes its data in place (no reload).' },
  'usage:overview': { remote: true, kind: 'invoke', owner: 'src/main-usage.js', does: 'Usage numbers for the new Overview page: gauges, live chart and per-round bars.' },
  'overview:updates': { remote: true, kind: 'invoke', owner: 'src/main-overview.js', does: 'Finished-round notices for the new Overview inbox (minus the cleared ones).' },
  'overview:clearUpdate': { remote: true, kind: 'invoke', owner: 'src/main-overview.js', does: 'Remember one finished-round notice as cleared ("Got it").' },
  'queue:list': { kind: 'invoke', owner: 'src/main-queue.js', does: 'Open rounds per project for the Projects queue list (read-only, local window only).' },
  'hive:status': { kind: 'invoke', owner: 'src/main-hive.js', does: 'The Hive app heartbeat for its project card tile (read only).' },
  'hive:launch': { kind: 'invoke', owner: 'src/main-hive.js', does: 'Start The Hive app (or bring its window to the front). Local window only.' },
  'live:status': { kind: 'invoke', owner: 'src/main-live.js', does: 'Whether a project\'s recorded netlify.app site answers (read only, cached a few minutes).' },
  'app:status': { kind: 'invoke', owner: 'src/main-appstatus.js', does: 'Newest UI build id on disk and whether the app\'s own code changed since it started (read only).' },
  'app:restart': { kind: 'invoke', owner: 'src/main-appstatus.js', does: 'Close the app and open it again (the Restart to update button). Local window only.' },
  'window:reload': { kind: 'invoke', owner: 'src/main-appstatus.js', does: 'Reload the whole window from the built UI. Local window only.' },
  'inbox:files': { kind: 'invoke', owner: 'src/main-inbox.js', does: 'The files an Inbox message names, found only inside the vault: name, folder and size, and the picture itself for an image (read only, local window only).' },
  'inbox:purge': { kind: 'invoke', owner: 'src/main-inbox.js', does: 'Inbox Delete forever: deletes ONLY a Round Report and its (raw) twin in the project\'s notes/Reports, after the window\'s confirm pop-up (confirmed must be true); one line per file in Claude/notes/Deleted Log.md. Local window only.' },
  'queue:reorder': { kind: 'invoke', owner: 'src/main-queue.js', does: 'Drag to reorder the open queue: the open rounds are put in the given order and renumbered to match (src/core/queueorder.js); Handoffs, Tasks and Inbox lines that name them follow. Never while the project runs. Local window only.' },
  'install:run': { kind: 'invoke', owner: 'src/main-install.js', does: 'The Install and Download buttons: runs one npm or winget install, or saves one named https file, written for a parked round, then re-queues it. Local window only.' },
  'install:status': { kind: 'invoke', owner: 'src/main-install.js', does: 'Progress and last lines of the Install button run (read only).' },
  'inbox:action': { kind: 'invoke', owner: 'src/main-install.js', does: 'The one exact step an Inbox message asks for (allow, install, move to _to_delete, push, publish), read from its live line, and the state of its run (read only). Local window only.' },
  'inbox:act': { kind: 'invoke', owner: 'src/main-install.js', does: 'The action button of an Inbox message, after the window\'s confirm (confirmed must be true): does that one exact step, read again from the live line, once, and logs it in Permissions.md. Local window only.' },
  'requeue:check': { kind: 'invoke', owner: 'src/main-blockers.js', does: 'Which parked rounds and tasks the queue pop-ups can re-queue, and why not (read only).' },
  'requeue:round': { kind: 'invoke', owner: 'src/main-blockers.js', does: 'Re-queue a parked round from the queue pop-up: its parked marks come off in TWEAKS.md. A missing command is allowed first only after a confirm that names it; refused for an unchanged reason or a command the app cannot allow. Local window only.' },
  'requeue:task': { kind: 'invoke', owner: 'src/main-blockers.js', does: 'Re-queue a parked task: its parked mark comes off in Tasks.md, under the same rules. Local window only.' },
  'queue:remove': { kind: 'invoke', owner: 'src/main-queue.js', does: 'Take a round out of the queue (or restore it): its unfinished items are marked Removed in TWEAKS.md. Local window only.' },
  'queue:tasks': { kind: 'invoke', owner: 'src/main-queue.js', does: 'The General, Debugging and Vault check queues in run order (read-only, local window only).' },
  'queue:task': { kind: 'invoke', owner: 'src/main-queue.js', does: 'Move a waiting task up or down, or remove entries from a task queue (closes the handoff line behind them). Local window only.' },
  'queue:next': { kind: 'invoke', owner: 'src/main-queue.js', does: 'Queue the next open round: set CURRENT ROUND in TWEAKS.md (safe-write). Starts no run. Local window only.' },
  'reports:all': { remote: true, kind: 'invoke', owner: 'src/main-reports.js', does: 'Round Reports and Archive reports across projects for the new Reports tab (read-only, also over the web).' },
  'reports:read': { remote: true, kind: 'invoke', owner: 'src/main-reports.js', does: 'Text of one Round Report or Archive report for the new Reports reader (read-only, also over the web).' },
  'brain:data': { remote: true, kind: 'invoke', owner: 'src/main-brain.js', does: 'Roles, vault and plugin skills, and usage estimates for the new Roles & Skills tab (read-only, also over the web).' },
  'admin:history': { remote: true, kind: 'invoke', owner: 'src/main-admin.js', does: 'Run timeline and the WARN, FAILED, parked and needs-you lines of the reports, grouped by cause, for the new Admin History tab (read-only, also over the web).' },
  'admin:state': { remote: true, kind: 'invoke', owner: 'src/main-admin.js', does: 'Per project: running, stale lock or none, and paused, for the new Admin Controls tab (read-only, also over the web).' },
  // V1.3.9 parallel workers (Fan Out): V1.4.2: only status (read) and stop (needs confirmed: true) work over the web; plan and start stay on the PC
  'fanout:plan': { kind: 'invoke', owner: 'src/main-fanout.js', does: 'Ask the safe splitter for a plan (or the plain refusal) for a task split into parallel workers.' },
  'fanout:start': { kind: 'invoke', owner: 'src/main-fanout.js', does: 'Start the parallel workers after the planner accepts (plans again first).' },
  'fanout:stop': { remote: true, kind: 'invoke', owner: 'src/main-fanout.js', does: 'Stop all parallel workers and the merge.' },
  'fanout:status': { remote: true, kind: 'invoke', owner: 'src/main-fanout.js', does: 'Workers, merge step and times of the current or last fan-out.' },
  'handoff:approve': { remote: true, kind: 'invoke', owner: 'src/main-handoff.js', does: 'Approve a needs-Colin handoff.' },
  'handoff:decline': { remote: true, kind: 'invoke', owner: 'src/main-handoff.js', does: 'Decline a needs-Colin handoff.' },
  'inbox:reply': { kind: 'invoke', owner: 'src/main-answer.js', does: 'Colin\'s reply to an Inbox message: written on the needs-Colin line, which goes back to the role that asked, or queued as one task for the role that wrote the report. Never an approval, permission, install, delete, push or publish. Local window only.' },
  'inbox:threads': { kind: 'invoke', owner: 'src/main-answer.js', does: 'The replies sent from the Inbox, each with its state in the queue and the role\'s answer (local window only).' },
  'inbox:runNow': { kind: 'invoke', owner: 'src/main-answer.js', does: 'Run now for a reply whose task did not start: the same one-task run, no extra permission (local window only).' },
  'handoff:needFile': { kind: 'invoke', owner: 'src/main-answer.js', does: 'Copy the file Colin picked into that project\'s notes/Attachments and write its path on the line.' },
  'handoff:openLink': { kind: 'invoke', owner: 'src/main-answer.js', does: 'Open the https link named on a needs-Colin line in the browser.' },
  // V1.3.6 remote access: local window only (never remote: true; src/core/remote.js refuses the whole remote: area)
  'remote:status': { kind: 'invoke', owner: 'src/main-remote.js', does: 'Remote access state: on/off, address, link with token (this session only), Tailscale state, QR.' },
  'remote:set': { kind: 'invoke', owner: 'src/main-remote.js', does: 'Switch remote access on or off (starts or stops the 127.0.0.1 server).' },
  'remote:rotate': { kind: 'invoke', owner: 'src/main-remote.js', does: 'New token; the old one stops working at once.' },
  'remote:off': { kind: 'invoke', owner: 'src/main-remote.js', does: 'Kill switch: stop the server and revoke the token.' },
  'autoall:summary': { kind: 'invoke', owner: 'src/main-autoall.js', does: 'Write the Auto run summary line.' },
  // Subagents tab and agent providers (src/main-agents.js)
  'agents:list': { remote: true, kind: 'invoke', owner: 'src/main-agents.js', does: 'Roles, what each is doing, running work, provider status.' },
  'agents:count': { kind: 'invoke', owner: 'src/main-agents.js', does: 'Add or remove one of a provider’s agents (at most 5; above 3 needs confirmed).' },
  'agents:board': { remote: true, kind: 'invoke', owner: 'src/main-agents.js', does: 'Agents tab: in-queue, running, review and failed cards (read only).' },
  'providers:status': { remote: true, kind: 'invoke', owner: 'src/main-agents.js', does: 'Status of every agent provider (Claude Code, Codex).' },
  'providers:set': { kind: 'invoke', owner: 'src/main-agents.js', does: 'Switch an optional provider on or off.' },
};

const names = (kind) => Object.keys(CHANNELS).filter((n) => !kind || CHANNELS[n].kind === kind);

// Static check of the real files (no Electron needed).
function selfTest() {
  const f = [];
  const fs = require('fs'), path = require('path');
  const root = path.resolve(__dirname, '..', '..');
  const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
  const preload = read(path.join(root, 'preload.js'));
  if (preload == null) return ['preload.js not found'];
  let main = read(path.join(root, 'main.js')) || '';
  try { for (const n of fs.readdirSync(path.join(root, 'src'))) if (/^main-.*\.js$/.test(n)) main += '\n' + read(path.join(root, 'src', n)); } catch { f.push('src folder not readable'); }
  const all = (text, re) => { const out = new Set(); let m; while ((m = re.exec(text))) out.add(m[1]); return out; };
  const used = {
    invoke: all(preload, /ipcRenderer\.invoke\('([^']+)'/g), send: all(preload, /ipcRenderer\.send\('([^']+)'/g), event: all(preload, /ipcRenderer\.on\('([^']+)'/g),
  };
  const served = { invoke: all(main, /ipcMain\.handle\('([^']+)'/g), send: all(main, /ipcMain\.on\('([^']+)'/g), event: all(main, /\bsend\('([^']+)'/g) };
  for (const kind of ['invoke', 'send', 'event']) {
    const listed = new Set(names(kind));
    for (const n of used[kind]) { if (!listed.has(n)) f.push(`preload.js uses ${kind} "${n}" that is not in src/ipc/channels.js`); if (!served[kind].has(n)) f.push(`preload.js uses ${kind} "${n}" but the main process has no ${kind === 'event' ? 'sender' : 'handler'} for it`); }
    for (const n of served[kind]) { if (!listed.has(n)) f.push(`main process has ${kind} "${n}" that is not in src/ipc/channels.js`); if (!used[kind].has(n)) f.push(`main process has ${kind} "${n}" that preload.js never exposes`); }
    for (const n of listed) if (!used[kind].has(n) && !served[kind].has(n)) f.push(`channels.js lists ${kind} "${n}" that nothing uses`);
  }
  for (const [n, c] of Object.entries(CHANNELS)) {
    if (!/^[a-z]+:[A-Za-z]+$/.test(n)) f.push(`channel name "${n}" must look like area:action`);
    if (!['invoke', 'send', 'event'].includes(c.kind) || !c.owner || !c.does) f.push(`channel "${n}" needs kind, owner and does`);
    else if (!fs.existsSync(path.join(root, c.owner))) f.push(`channel "${n}": owner file ${c.owner} not found`);
  }
  return f;
}

module.exports = { CHANNELS, names, selfTest };
