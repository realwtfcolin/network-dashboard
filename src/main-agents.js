'use strict';
// IPC for the Subagents tab and the agent provider status (Electron side). Read-only except `providers:set`, which
// saves one on/off flag in settings.json. Nothing here starts a process: deploying a role goes through the existing
// task:add + run:start path, and provider detection only looks at file names (see src/providers/detect.js).
const { ipcMain, app } = require('electron');
const AC = require('./core/agentcount');
const Lanes = require('./core/lanes');
const usagelog = require('./core/usagelog');
const { createStore } = require('./services/jsonstore');
const fs = require('fs');
const path = require('path');
const agentboard = require('./core/agentboard');
const store = require('./services/vaultstore');
const roster = require('./services/roster');
const registry = require('./providers/registry');
const bus = require('./services/bus');
const runner = require('./core/runner');
const { queueOf, tagsOf, automation } = require('./main-queue');
const QE = require('./core/queuedit');
const { parseTasks } = require('./core/tasks');

const TAGS_TTL_MS = 60000;     // git tags per project, so the 5-second poll does not start git every time
const STATUS_TTL_MS = 30000;   // provider detection result is reused for 30 s (it is a PATH scan, cheap but not free)

// settings: { read(): object, update(fn) }, the shared settings.json store from main.js.
function register(getVault, settings) {
  let cached = null;   // { at, list }
  const provSettings = () => { try { return (settings.read() || {}).providers || {}; } catch { return {}; } };
  const statuses = (force) => {
    if (!force && cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.list;
    let list = [];
    try { list = registry.statusAll(provSettings()); } catch { list = []; }   // detection can never break the tab
    cached = { at: Date.now(), list };
    return list;
  };
  const fail = (e) => ({ ok: false, error: String((e && e.message) || e) });

  // Every role note plus what each role is doing right now (see services/roster.js).
  ipcMain.handle('agents:list', () => {
    try {
      const v = getVault();
      if (!v) return { ok: false, error: 'No vault folder chosen.' };
      // peek(): the copy the window already loaded (a lock or note change reloads it through the file watchers), so the
      // 5-second poll of this tab never re-reads the whole vault. The live logs and Tasks.md are read fresh every time.
      const data = store.peek() && store.peek().vaultPath === v ? store.peek() : store.loadVault(v);
      return roster.buildRoster(data, roster.collectRuns(data, new Set(runner.jobPids())), statuses(false), Date.now(), roster.waitingTasks(data));
    } catch (e) { return fail(e); }
  });

  // V1.6.0-1: the Agents board (core/agentboard.js). Read-only: lock files, live logs, parked marks, the mailbox.
  const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
  const logOf = (A, slug, kind) => roster.tailText(path.join(A, `live-${slug}${kind === 'deploy' ? '-deploy' : ''}.log`), 16 * 1024).split(/\r?\n/).filter(Boolean).slice(-60);
  // V1.6.2-2: what has not started yet, in the queue's order: each project's open rounds, then the waiting tasks.
  const tagCache = new Map();
  const tags = (dir) => {
    const c = tagCache.get(dir);
    if (c && Date.now() - c.at < TAGS_TTL_MS) return c.list;
    const list = tagsOf(dir);
    tagCache.set(dir, { at: Date.now(), list });
    return list;
  };
  const queuedJobs = async (v, data, projects) => {
    const out = [];
    const { pendingRounds, openItems, otherRoleItems } = await automation(v, 'parking.mjs');
    for (const p of projects) {
      try {
        const q = queueOf(read(path.join(p.dir, 'TWEAKS.md')), tags(p.dir), pendingRounds, true, { openItems, otherRoleItems });
        for (const r of q.rows) out.push({ round: true, project: p.name, id: r.id, title: r.title, current: r.id === q.current,
          role: r.builder || !r.owners?.length ? 'Builder' : r.owners[0], text: [`${r.id}: ${r.title || ''}`, r.summary].filter(Boolean).join(' · ') });
      } catch { /* one unreadable project never hides the board */ }
    }
    const lists = QE.view(read(path.join(data.brain, 'notes', 'Tasks.md')).replace(/\r\n/g, '\n'), data.handoffs || []);
    for (const [queue, e] of ['general', 'debug', 'vault'].flatMap((k) => lists[k].map((x) => [k, x]))) {
      if (e.state !== 'waiting') continue;   // finished and parked entries are not waiting
      const full = e.handoffOnly ? null : parseTasks(`## New\n${e.id}`)[0];
      out.push({ project: 'General tasks', queue, id: e.id, role: e.role, title: e.title, text: full ? full.text : e.title });
    }
    return out;
  };
  // V1.6.12: every minute, note how many agents are at work (live lock files), so the usage rate can be learned.
  let sampleStore = null;
  const samples = () => sampleStore || (sampleStore = createStore(path.join(app.getPath('userData'), 'agent-samples.json')));
  const atWork = (dir) => fs.readdirSync(dir).filter((f) => {
    if (!f.startsWith('.lock-') || /-(role|task)-/.test(f)) return false;
    const pid = Number((/^(\d+)/.exec(read(path.join(dir, f))) || [])[1]);
    if (!pid) return false;
    try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
  }).length;
  const sample = () => {
    try {
      const v = getVault();
      if (!v) return;
      const now = Date.now(), n = atWork((store.peek() || store.loadVault(v)).automation);
      samples().update((s) => { s.list = (s.list || []).filter((x) => now - x.t < AC.AGENTS.KEEP_MS).concat({ t: now, n }); });
    } catch { /* a missed sample only means that stretch is not counted */ }
  };
  setInterval(sample, AC.AGENTS.SAMPLE_MS).unref?.();
  const usageTable = (data) => AC.matrix(AC.learnRate(usagelog.parseAll([read(path.join(data.brain, 'notes', 'Usage Log.md'))], true), samples().read().list || []));

  // V1.6.17: add or remove one agent. PC only; going above 3 needs the confirmation the window shows.
  const connected = agentboard.PROVIDERS.filter((p) => p.connected).map((p) => p.id);
  const agentLists = (dir) => Object.fromEntries(connected.map((id) => [id, AC.readList(dir, id)]));
  ipcMain.handle('agents:count', (_e, provider, what, confirmed) => {
    try {
      const v = getVault();
      if (!v) return { ok: false, error: 'No vault folder chosen.' };
      const dir = (store.peek() && store.peek().vaultPath === v ? store.peek() : store.loadVault(v)).automation;
      const next = AC.change(agentLists(dir), provider, what);
      if (next.error) throw new Error(next.error);
      if (what.add && next.list.length > AC.AGENTS.ASK_ABOVE && confirmed !== true) throw new Error('More than 3 agents needs a confirmation.');
      if (!createStore(AC.file(dir)).update((s) => { s[provider] = next.list; })) throw new Error('The agents could not be saved.');
      return { ok: true };
    } catch (e) { return fail(e); }
  });

  let held = {};   // V1.6.11-2: which agent has which card, while the app runs
  // V1.6.15-1: `take` = { key, n }: Start was held for agent n, so the run that appears under that key is that agent's.
  const taken = {};
  const TAKE_MS = 60000;
  ipcMain.handle('agents:board', async (_e, take) => {
    try {
      if (take && /^run:.+:run$/.test(String(take.key)) && Number.isInteger(take.n) && take.n >= 1) taken[take.key] = { provider: 'claude', n: take.n, at: Date.now() };
      const v = getVault();
      if (!v) return { ok: false, error: 'No vault folder chosen.' };
      const data = store.peek() && store.peek().vaultPath === v ? store.peek() : store.loadVault(v);
      const projects = data.projects.filter((p) => !p.general);
      const runs = roster.collectRuns(data, new Set(runner.jobPids())).map((r) => ({ ...r, log: logOf(data.automation, r.slug, r.kind),
        title: (projects.find((p) => p.name === r.project) || {}).roundTitle || '' }));
      for (const p of projects) for (const item of agentboard.parkedItems(read(path.join(p.dir, 'TWEAKS.md')))) runs.push({ project: p.name, parked: item });
      for (const t of (roster.waitingTasks(data) || []).filter((x) => x.parked)) runs.push({ project: 'General tasks', parked: { role: t.role, text: t.text } });
      const box = path.join(data.automation, 'mailbox');
      let names = [];
      try { names = fs.readdirSync(box).filter((f) => /^env-.*\.json$/.test(f)); } catch { /* no mailbox yet */ }
      const envelopes = agentboard.readEnvelopes(names.map((name) => ({ name, text: read(path.join(box, name)) })));
      // V1.6.1-2: a queued hand-off with a live lock is running (its slug: handoff.mjs envSlug).
      for (const e of envelopes) {
        const slug = `Handoff_${String(e.id).replace(/[^a-z0-9]/gi, '_')}`, m = /^(\d+) (\S+)/.exec(read(path.join(data.automation, `.lock-${slug}`)));
        if (!m) continue;
        try { process.kill(Number(m[1]), 0); } catch (err) { if (err.code !== 'EPERM') continue; }
        const log = logOf(data.automation, slug, 'run');
        e.live = { startedAt: Date.parse(m[2]) || null, log, model: (/\((haiku|sonnet|opus)\b/.exec(log.join('\n')) || [])[1] || '' };
      }
      const queued = await queuedJobs(v, data, projects);
      const lists = agentLists(data.automation);
      const result = agentboard.board({ runs, queued, envelopes, held: { ...taken, ...held }, lists, now: Date.now() });
      held = result.held;
      for (const k of Object.keys(taken)) if (held[k] || Date.now() - taken[k].at > TAKE_MS) delete taken[k];
      // The 90% stop, by the gate an assistant Deploy already uses (only its limit refusal, not its old-reading one).
      const points = data.usagePoints || [], gateWhy = Lanes.usageGate(points[points.length - 1] || null, Date.now());
      const usageStop = /limit about/.test(gateWhy) ? gateWhy.replace(' No new assistant is started.', '') : '';
      const counts = Object.fromEntries(connected.map((id) => [id, lists[id].length]));
      const lastWhy = Object.values(counts).reduce((a, b) => a + b, 0) <= 1 ? AC.AGENTS.LAST_WHY : '';
      return { ok: true, ...result, usageStop, providers: agentboard.PROVIDERS, counts, lastWhy, usageTables: { claude: usageTable(data) } };
    } catch (e) { return fail(e); }
  });

  ipcMain.handle('providers:status',(_e, force) => { try { return { ok: true, providers: statuses(!!force) }; } catch (e) { return fail(e); } });

  // Switch an optional provider on or off. Built-in providers (Claude Code) cannot be switched.
  ipcMain.handle('providers:set', (_e, id, enabled) => {
    try {
      const p = typeof id === 'string' ? registry.get(id) : null;
      if (!p || p.builtIn) throw new Error('That provider cannot be switched.');
      settings.update((s) => { s.providers = { ...(s.providers || {}), [p.id]: { ...((s.providers || {})[p.id] || {}), enabled: enabled === true } }; });
      cached = null;
      bus.emit('providers:changed', { id: p.id, enabled: enabled === true });
      return { ok: true, providers: statuses(true) };
    } catch (e) { return fail(e); }
  });
}

module.exports = { register };
