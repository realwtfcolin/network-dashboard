'use strict';
// Finds and parses the vault. Plain Node, no Electron imports.
const fs = require('fs');
const path = require('path');
const { CONFIG } = require('./config');

const BRAIN_REL = path.join('Claude');
const MODES = ['Project Manager', 'Builder', 'Vault Librarian']; // V1.2.5: the Assistant's three mode hats
const read = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'); } catch { return null; } };
const slugOf = (n) => n.replace(/[^a-z0-9]/gi, '_');

// Running = lock file newer than maxMs AND the pid written in it (first number) is alive.
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return !!(e && e.code === 'EPERM'); }
}
function lockRunning(file, maxMs) {
  try {
    if (Date.now() - fs.statSync(file).mtimeMs >= maxMs) return false;
    const m = fs.readFileSync(file, 'utf8').match(/\d+/);
    const pid = m ? Number(m[0]) : 0;
    return pid > 0 && pidAlive(pid);
  } catch { return false; }
}
const paths = (vault) => {
  const BRAIN = path.join(vault, BRAIN_REL);
  return { BRAIN, AUTOMATION: path.join(BRAIN, 'Automation'), AGENTS: path.join(BRAIN, 'Agents'), PROJECTS: path.join(vault, 'Projects') };
};
const isVault = (v) => !!v && fs.existsSync(paths(v).BRAIN);

// projectDir = this app's folder; settingsVault = optional override read by the caller from userData settings.json.
function findVault(projectDir, settingsVault) {
  for (const c of [settingsVault, path.resolve(projectDir, '..', '..')]) if (c && isVault(c)) return c;
  return null;
}

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  const fm = {};
  if (m) for (const line of m[1].split('\n')) { const k = line.match(/^([A-Za-z_]+):\s*(.*)$/); if (k) fm[k[1]] = k[2].trim(); }
  return fm;
}
const section = (text, name) => {
  const m = text.match(new RegExp('(?:^|\\n)## ' + name + '[^\\n]*\\n([\\s\\S]*?)(?=\\n## |$)'));
  return m ? m[1] : '';
};

function loadAgents(dir) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((n) => n.endsWith('.md') && n !== 'Agents Index.md' && n !== 'Handoffs.md'); } catch {}
  const agents = [];
  for (const n of files) {
    const t = read(path.join(dir, n));
    if (t == null) continue;
    const fm = frontmatter(t);
    const purpose = (t.match(/\*\*Purpose:\*\*\s*(.+)/) || [, ''])[1].trim();
    agents.push({ title: fm.title || n.replace(/\.md$/, ''), model: fm.model || '', effort: fm.effort || '', purpose, handsOffText: section(t, 'Hands off to').trim(), skills: (fm.skills || '').replace(/[\[\]]/g, '') });
  }
  return agents.sort((a, b) => a.title.localeCompare(b.title));
}

const tagOf = (type) => { const t = String(type).toLowerCase(); return t.includes('lesson') ? 'lesson' : t.includes('change') ? 'change' : t.includes('finding') ? 'finding' : t.includes('note') ? 'note' : 'other'; };

// Plain summary first: "In short: ... Details: ..." or else the first sentence.
function splitSummary(text) {
  const t = String(text || '').trim();
  const m = t.match(/In short:\s*([\s\S]*?)\s*Details:\s*([\s\S]*)$/i);
  if (m) return { summary: m[1].split(/\s*(?:Title:|Asking you to(?: decide)?:|Suggested (?:decision|reply):)/i)[0].trim(), details: m[2].replace(/\s*needs Colin\.?\s*$/i, '').trim() };
  const s = t.match(/^[\s\S]*?[.!?](?=\s|$)/);
  let summary = s ? s[0] : t;
  if (summary.length > 160) summary = summary.slice(0, 160).trimEnd();
  return { summary: summary.trim(), details: t.slice(summary.length).trim() };
}

// V1.0.1: "Asking you to: ..." / "Suggested decision: Approve|Decline: reason" lines; missing parts give nulls.
function askParts(text) {
  const t = String(text || '');
  const a = t.match(/Asking you to(?: decide)?:\s*([\s\S]*?)(?=\s*(?:Suggested (?:decision|reply):|Title:|What this is|In short:|Details:|Choices:|Needs file:|Open: https|Hand step:)|$)/i);
  const d =t.match(/Suggested decision:\s*(Approve|Decline)\b[:.,\s-]*([\s\S]*?)(?=\s*(?:Suggested reply:|Title:|What this is|In short:|Details:|Choices:|Needs file:|Open: https|Hand step:)|$)/i);
  const ti = t.match(/Title:\s*([\s\S]*?)(?=\s*(?:Asking you to|Suggested (?:decision|reply):|What this is|In short:|Details:)|$)/i);
  // V1.0.10: a suggestion always exists; a missing one becomes Decline and is marked incomplete.
  return { ask: a && a[1].trim() ? a[1].trim() : null, title: ti && ti[1].trim() ? ti[1].trim() : null,
    decision: d ? d[1][0].toUpperCase() + d[1].slice(1).toLowerCase() : 'Decline',
    reason: d ? (d[2].trim() ? d[2].trim()[0].toUpperCase() + d[2].trim().slice(1) : null) : 'the sender gave no reason, so ask before approving', incomplete: !d };
}

function loadHandoffs(file) {
  const t = read(file) || '';
  const out = [];
  const re = /^-\s*(\d{4}-\d{2}-\d{2})\s*\|\s*from\s+(.+?)\s*\|\s*to\s+(.+?)\s*\|\s*([^|]+?)\s*\|\s*(.*)$/;
  for (const [name, status] of [['Open', 'open'], ['Done', 'done']]) {
    for (const line of section(t, name).split('\n')) {
      const m = line.trim().match(re);
      if (m) out.push({ date: m[1], from: m[2], to: m[3], type: m[4], tag: tagOf(m[4]), text: m[5], ...splitSummary(m[5]), ask: askParts(m[5]), status, needsColin: /needs Colin/i.test(m[5]) });
    }
  }
  return out;
}

// Result line, cost, builder round and time (from the file name "Round Report YYYY-MM-DD HHMM.md") of a Round Report.
function readReport(rd, n) {
  const t = read(require('./reports').fullTextPath(path.join(rd, n))) || '';   // V1.5.38: the raw half when there is a pair
  const m = n.match(/(\d{4}-\d{2}-\d{2}) (\d{2})(\d{2})/);
  return {
    name: n, problem: require('./failreport').isRealProblem(t),
    result: (t.match(/\*\*Result:\*\*\s*(.+)/) || [, ''])[1].trim(),
    cost: (t.match(/\*\*Estimated cost:\*\*\s*(\$[\d.,]+)/) || [, ''])[1],
    round: (t.match(/^###\s+[^:\n]*:\s*Builder (\S+)/m) || [, ''])[1],
    facts: require('./inboxmessage').reportFacts(t),   // V1.5.149: for the Report message
    date:m ? m[1] : '', time: m ? `${m[2]}:${m[3]}` : '',
  };
}

// Pending changes that still wait to be planned: the bullets under "## New" of a project's notes/Inbox.md. V1.5.62: a note that
// run-round.mjs marked `needs Colin (parked` (its planning step failed) stays listed there but is not waiting work, so Auto does
// not start the project again for it (same mark as Claude/Automation/parking.mjs).
function newNoteCount(inbox) {
  const m = String(inbox || '').match(/## New\s*\n([\s\S]*?)(?=\n## |\s*$)/);
  return m ? m[1].replace(/<!--[\s\S]*?-->/g, '').split('\n').filter((l) => /^\s*-\s*\S/.test(l) && !/\*\*needs Colin \(parked(?: \d{4}-\d{2}-\d{2})?\):\*\*/i.test(l)).length : 0;
}

function loadProjects(P) {
  let dirs = [];
  try { dirs = fs.readdirSync(P.PROJECTS, { withFileTypes: true }).filter((d) => d.isDirectory() && path.join(P.PROJECTS, d.name) !== P.BRAIN); } catch {}
  const projects = [];
  let unknown = 0;
  for (const d of dirs.sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = path.join(P.PROJECTS, d.name);
    const tweaks = read(path.join(dir, 'TWEAKS.md'));
    if (tweaks == null) continue;
    const slug = slugOf(d.name);
    const round = (tweaks.match(/\*\*CURRENT ROUND:\s*([^*]+?)\s*\*\*/) || [, null])[1];
    const inboxNew = newNoteCount(read(path.join(dir, 'notes', 'Inbox.md')));
    const pauseText = read(path.join(P.AUTOMATION, `PAUSED-${slug}.txt`));
    const running = lockRunning(path.join(P.AUTOMATION, `.lock-${slug}`), CONFIG.LOCK_MAX_MS);
    let lastReport = null, lastReportInfo = null;
    try {
      const rd = path.join(dir, 'notes', 'Reports');
      lastReport = fs.readdirSync(rd).map((n) => ({ n, k: (n.match(/^Round Report (\d{4}-\d{2}-\d{2}) (\d{4})\.md$/) || [])[0] ? n.slice(13, 28) : '' })).filter((x) => x.k).sort((a, b) => (a.k < b.k ? 1 : a.k > b.k ? -1 : 0))[0]?.n || null;   // newest by the date and time in the name; ignores Archive and other files
      if (lastReport) lastReportInfo = readReport(rd, lastReport);
    } catch {}
    const color = CONFIG.COLORS.projectByName[d.name] || CONFIG.COLORS.projectCycle[unknown++ % CONFIG.COLORS.projectCycle.length];
    const none = !round || /^none$/i.test(round);
    const nextRound = none ? require('./queueorder').openIdsOf(tweaks)[0] || '' : '';   // one queue: what Run takes when nothing is CURRENT
    const suggested = require('./priority').suggest(tweaks, none ? '' : round, inboxNew);
    const auto = require('./priority').autoPlan(tweaks, none ? '' : round, inboxNew);
    const deploy = require('./deploy').loadDeploy(dir, d.name);
    const deploying = lockRunning(path.join(P.AUTOMATION, `.lock-${slug}-deploy`), CONFIG.LOCK_MAX_MS);
    const hub = read(path.join(dir, 'notes', d.name + '.md')) || '';
    const pubm = require('./publish');
    const publish = pubm.canPublish(dir, hub) ? { can: true, liveUrl: pubm.hubLiveUrl(hub) } : null;
    const siteState = require('./sitestate').readSiteState(dir);
    const liveUrl = pubm.localLiveUrl(dir, hub);
    projects.push({ id: 'p:' + d.name, name: d.name, slug, dir, deploy, publish, siteState, liveUrl, deploying, gitVer: require('./gitversion').read(dir, hub), gh: require('./githubstatus').read(dir), currentRound: round, nextRound, roundTitle: none ? '' : require('./titles').roundTitle(tweaks, round), roundNum: none ? 'Round: N/A' : require('./roundid').roundLabel(round, require('./roundid').roundsIn(tweaks)), roundTag: none ? '' : require('./roundlabel').roundLabelOf(round, require('./roundid').roundsIn(tweaks)), lastRoundTag: lastReportInfo && lastReportInfo.round ? require('./roundlabel').roundLabelOf(lastReportInfo.round, require('./roundid').roundsIn(tweaks)) : '', lastRoundTitle: lastReportInfo && lastReportInfo.round ? require('./titles').roundTitle(tweaks, lastReportInfo.round) : '', upcoming:require('./ownerinbox').comingUp(tweaks), suggested, auto, autoCaption: require('./priority').autoCaption(auto), inboxNew, paused: pauseText != null, pauseText, running, lastReport, lastReportInfo, queuedNew: none ? 0 : require('./queued').queuedCount(tweaks, round), hasWork: inboxNew > 0 || !none || !!nextRound, color });
  }
  return projects;
}

// Work that belongs to no project: a pseudo-project (teal) backed by notes/Tasks.md and notes/Task Log.md in the hub.
function generalProject(P) {
  const g = require('./tasks').loadGeneral(P.BRAIN), slug = slugOf('General tasks');
  const pauseText = read(path.join(P.AUTOMATION, `PAUSED-${slug}.txt`));
  const running = lockRunning(path.join(P.AUTOMATION, `.lock-${slug}`), CONFIG.LOCK_MAX_MS);
  const queue = running ? (/ (general|debug|vault)\s*$/.exec(read(path.join(P.AUTOMATION, `.lock-${slug}`)) || '') || [])[1] || '' : '';
  // V1.5.136-1: one slot per queue; `running` is the General tasks slot only.
  const slots = { general: running, debug: lockRunning(path.join(P.AUTOMATION, `.lock-${slug}_debug`), CONFIG.LOCK_MAX_MS), vault: lockRunning(path.join(P.AUTOMATION, `.lock-${slug}_vault`), CONFIG.LOCK_MAX_MS) };
  // V1.5.130-1: a run in its own lane has its own lock; its queue lights the matching card too
  const laneQueues = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => path.join(P.AUTOMATION, `.lock-${slug}_lane${n}`)).filter((l) => lockRunning(l, CONFIG.LOCK_MAX_MS))
    .map((l) => (/ (general|debug|vault)\s*$/.exec(read(l) || '') || [])[1] || 'general');
  return { id: 'p:General tasks', queue, slots, laneQueues, name: 'General tasks',slug, dir: P.BRAIN, general: true, currentRound: null, suggested: null, inboxNew: 0, queuedNew: 0, paused: pauseText != null, pauseText, running,
    lastReport: null, lastReportInfo: null, hasWork: g.waiting > 0, color: '#29B6F6', waiting: g.waiting, ownWaiting: g.ownWaiting, allWaiting: g.allWaiting,vaultWaiting: g.vaultWaiting, kinds: g.kinds, tasks: g.tasks, taskLog: g.log, lastTask: g.last,
    vaultCheck: require('./vaultcheck').summarize(read(path.join(P.BRAIN, 'notes', 'Tasks.md')), read(path.join(P.BRAIN, 'notes', 'History', 'Project Timeline.md')), read(path.join(P.AGENTS, 'Handoffs.md'))) };   // V1.5.4-4: read only
}

// Parses the "Priority levels" table of the Model and Effort Guide: { "<Role>": { low: {model, effort}, medium, high } }.
function parsePriorityTable(text) {
  const out = {};
  const sec = section(text || '', 'Priority levels');
  for (const line of sec.split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const c = line.trim().replace(/^\||\|$/g, '').split('|').map((s) => s.trim());
    if (c.length < 4 || !c[0] || /^role$/i.test(c[0]) || /^[-: ]+$/.test(c[0])) continue;
    const row = {};
    ['low', 'medium', 'high'].forEach((k, i) => {
      const m = String(c[i + 1]).match(/^([A-Za-z]+)\s+([A-Za-z]+)$/);
      if (m) row[k] = { model: m[1].toLowerCase(), effort: m[2].toLowerCase() };
    });
    if (Object.keys(row).length) out[c[0]] = row;
  }
  return out;
}

function loadVault(vaultPath) {
  const P = paths(vaultPath);
  const priorityTable = parsePriorityTable(read(path.join(P.BRAIN, 'Model and Effort Guide.md')));
  const agents = loadAgents(P.AGENTS);
  const handoffs = loadHandoffs(path.join(P.AGENTS, 'Handoffs.md'));
  const projects = loadProjects(P);
  projects.unshift(generalProject(P));
  // V1.2.5: Colin -> one Assistant -> three mode hats; every other role is an on-demand specialist tool.
  const nodes = [{ id: 'Colin', type: 'colin', label: 'Colin', color: CONFIG.COLORS.colin, data: null },
    { id: 'Assistant', type: 'assistant', label: 'Assistant', color: CONFIG.COLORS.agent, data: { purpose: 'The one assistant Colin talks to. It works in three modes (Project Manager, Builder, Vault Librarian) and calls specialists when needed.' } }];
  for (const a of agents) nodes.push({ id: a.title, type: 'agent', label: a.title, color: CONFIG.COLORS.agent, data: a, mode: MODES.includes(a.title), specialist: !MODES.includes(a.title) });
  for (const p of projects) nodes.push({ id: p.id, type: 'project', label: p.name, color: p.color, data: p });
  const ids = new Set(nodes.map((n) => n.id));
  const edges = [];
  edges.push({ id: 'h:Colin>Assistant', from: 'Colin', to: 'Assistant', kind: 'handoff', label: 'Colin talks to the Assistant' });
  for (const a of agents) {
    const mode = MODES.includes(a.title);
    edges.push({ id: `h:Assistant>${a.title}`, from: 'Assistant', to: a.title, kind: 'handoff', label: mode ? `The Assistant works as ${a.title}` : `The Assistant calls ${a.title} when needed` });
  }
  const msg = new Map();
  for (const h of handoffs) {
    if (!require('./hqueue').open(h) || !ids.has(h.from) || !ids.has(h.to)) continue;   // V1.2.56-6: graph badges use the same `open` rule as the Overview
    // V1.2.19: every handoff flows through the Assistant (sender to Assistant to receiver).
    const legs = [[h.from, 'Assistant'], ['Assistant', h.to]].filter(([a, b]) => a !== b);
    for (const [f, t] of legs) {
      const k = `${f}>${t}`;
      if (!msg.has(k)) msg.set(k, { id: 'm:' + k, from: f, to: t, kind: 'message', tag: h.tag, count: 0, texts: [] });
      const e = msg.get(k); e.count++; e.texts.push(`${h.type}: ${h.text}`);
    }
  }
  for (const e of msg.values()) edges.push({ ...e, label: `${e.count} open handoff(s): ${e.texts.join(' | ').slice(0, 300)}` });
  const has = (t) => ids.has(t);
  for (const p of projects) {
    // V1.2.19: the Assistant is the only line to a project (Colin to Assistant to project); modes never connect to projects.
    edges.push({ id: `a:${p.id}`, from: 'Assistant', to: p.id, kind: 'plan', label: p.general ? 'The Assistant looks after general tasks' : `The Assistant plans and builds ${p.name}` });
  }
  const usage = require('./usage').latestUsage(read(path.join(P.PROJECTS, 'Network Dashboard', 'notes', 'Network Dashboard.md')));
  // V1.0.16: every project's hub plus the central usage log feed the usage graph.
  let usagePoints = [];
  try {
    const texts = [read(path.join(P.BRAIN, 'notes', 'Usage Log.md'))];
    for (const d of fs.readdirSync(P.PROJECTS)) texts.push(read(path.join(P.PROJECTS, d, 'notes', d + '.md')));
    usagePoints = require('./usagelog').parseAll(texts.filter(Boolean), false);
    // the central log has no heading of its own: read it whole
    const c = texts[0]; if (c && !/^##\s+Usage log\s*$/im.test(c)) usagePoints = require('./usagelog').parseAll([c], true).concat(usagePoints).sort((a, b) => a.t - b.t);
  } catch { usagePoints = []; }
  // V1.5.11-3: when dist-ui was last built (read only), so the window can say a restart shows a new UI build.
  let uiBuiltAt = 0;
  try { uiBuiltAt = fs.statSync(path.resolve(__dirname, '..', '..', 'dist-ui', 'index.html')).mtimeMs; } catch { uiBuiltAt = 0; }
  return { vaultPath, brain: P.BRAIN, automation: P.AUTOMATION, agents, projects, handoffs, nodes, edges, priorityTable, usage, usagePoints, uiBuiltAt };
}

function selfTest() {
  const f = [];
  try {
    const d = fs.mkdtempSync(path.join(require('os').tmpdir(), 'nd-lock-')), L = path.join(d, '.lock-x');
    fs.writeFileSync(L, `${process.pid} 2026-01-01T00:00:00Z`);
    if (!lockRunning(L, 60000)) f.push('live pid not running');
    fs.writeFileSync(L, '2147483600 2026-01-01T00:00:00Z');
    if (lockRunning(L, 60000)) f.push('dead pid counted as running');
    fs.writeFileSync(L, 'garbage');
    if (lockRunning(L, 60000)) f.push('malformed lock counted as running');
    if (lockRunning(path.join(d, 'missing'), 60000)) f.push('missing lock counted as running');
    fs.rmSync(d, { recursive: true, force: true });
  } catch (e) { f.push('lock test threw ' + e.message); }
  // V1.5.62: a pending change whose planning step failed is marked parked by run-round.mjs; it is listed but never waiting work.
  if (newNoteCount('# Inbox\r\n\r\n## New\r\n<!-- one bullet per idea -->\r\n- one\r\n- two **needs Colin (parked 2026-12-20):** Planning step failed\r\n  more of two\r\n-\r\n\r\n## Processed\r\n- old\r\n') !== 1) f.push('a parked pending change must not count as waiting');
  if (newNoteCount('## New\n- a\n- b\n\n## Processed\n- c\n') !== 2 || newNoteCount('') !== 0 || newNoteCount('# no sections') !== 0) f.push('pending change count');
  const vault = findVault(path.resolve(__dirname, '..', '..'), null);
  if (!vault) return ['real vault not found relative to the project'];
  const d = loadVault(vault);
  if (d.agents.length < 7) f.push(`expected at least 7 agents, found ${d.agents.length}`);
  if (!d.nodes.some((n) => n.type === 'assistant')) f.push('no Assistant node');
  for (const m of MODES) if (!d.edges.some((e) => e.from === 'Assistant' && e.to === m)) f.push(`no edge Assistant -> ${m}`);
  if (d.nodes.filter((n) => n.mode).length !== MODES.length) f.push('expected exactly 3 mode nodes');
  if (!d.edges.some((e) => e.from === 'Colin' && e.to === 'Assistant')) f.push('no edge Colin -> Assistant');
  if (d.edges.some((e) => e.kind === 'handoff' && e.from !== 'Assistant' && e.from !== 'Colin')) f.push('role-to-role handoff edge still present');
  if (!d.projects.some((p) => p.name === 'Network Dashboard')) f.push('project "Network Dashboard" missing');
  if (!d.projects.some((p) => p.general && p.slug === 'General_tasks')) f.push('General tasks card missing');
  if (d.projects.some((p) => !p.general && p.name === 'Central Information Network')) f.push('Central Information Network counted as a project');
  // R6b: every role in the real data has its own avatar (no fallback badge on the graph).
  const avatars = require('../renderer/art/avatars.js');
  for (const a of d.agents) if (!avatars.spec(a.title).known) f.push(`no avatar for role "${a.title}"`);
  const roles = Object.keys(d.priorityTable);
  if (roles.length < 7 || roles.some((r) => Object.keys(d.priorityTable[r]).length !== 3)) f.push(`priority table: expected at least 7 roles with 3 levels, got ${roles.length}`);
  const t = parsePriorityTable('## Priority levels\n| Role | Low | Medium | High |\n| --- | --- | --- | --- |\n| A | Sonnet low | bad | OPUS High |\n');
  if (!t.A || t.A.medium || t.A.high.model !== 'opus') f.push('priority table parse (malformed cell / case)');
  let s = splitSummary('In short: Plain words. Details: Tech `a.js` stuff. needs Colin');
  if (s.summary !== 'Plain words.' || s.details !== 'Tech `a.js` stuff.') f.push('splitSummary In short form');
  s = splitSummary('First one. Second part.');
  if (s.summary !== 'First one.' || s.details !== 'Second part.') f.push('splitSummary fallback');
  s = splitSummary('In short: Only this.');
  if (s.details !== '' && s.summary === '') f.push('splitSummary missing Details');
  s = splitSummary('');
  if (s.summary !== '' || s.details !== '') f.push('splitSummary empty');
  let a = askParts('Asking you to: move old notes. Suggested decision: Approve: nothing is lost. In short: x Details: y');
  if (a.ask !== 'move old notes.' || a.decision !== 'Approve' || a.reason !== 'Nothing is lost.') f.push('askParts full');
  a = askParts('Suggested decision: Approve - it is safe. Details: y');
  if (a.decision !== 'Approve' || a.reason !== 'It is safe.') f.push('askParts dash');
  a = askParts('Suggested decision: Decline, too risky. Details: y');
  if (a.decision !== 'Decline' || a.reason !== 'Too risky.') f.push('askParts comma decline');
  a = askParts('In short: x Details: y');
  if (a.ask !== null || a.decision !== 'Decline' || !a.incomplete || !/no reason/.test(a.reason)) f.push('askParts missing');
  a = askParts('In short: x Title: Move old notes Asking you to: go. Suggested decision: Approve: ok. Details: y');
  if (a.title !== 'Move old notes' || a.ask !== 'go.' || a.incomplete) f.push('askParts title');
  a = askParts('In short: x Title: T Asking you to: go. Suggested decision: Approve - ok. Suggested reply: Yes, go. Choices: A | B Details: y');   // V1.5.147
  if (a.title !== 'T' || a.ask !== 'go.' || a.reason !== 'Ok.') f.push('askParts must stop at Suggested reply');
  return f;
}

module.exports = { findVault, loadVault, isVault, paths, selfTest, parsePriorityTable, splitSummary, askParts, newNoteCount };
