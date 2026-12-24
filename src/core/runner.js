'use strict';
// Runs Automation/run-round.mjs and npm install. Plain Node, no Electron.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { CONFIG } = require('./config');
const QS = require('./qslots');

const MODELS = ['sonnet', 'opus', 'haiku'];
const EFFORTS = ['low', 'medium', 'high'];
const BAD = /["\r\n]/;
const slugOf = (n) => String(n).replace(/[^a-z0-9]/gi, '_');

// opts: { project, dryRun, rounds, builderModel, builderEffort, pmModel, pmEffort }; projects: array of discovered names.
function buildRunArgs(opts, projects) {
  // V1.5.136-1: a queue's slot key ('General tasks debug') runs the same script as 'General tasks'.
  if (opts && QS.isSlotKey(opts.project)) opts = { ...opts, queue: QS.queueFor(opts), project: 'General tasks' };
  if (!opts || typeof opts.project !== 'string' || !projects.includes(opts.project)) throw new Error('Unknown project.');
  // General tasks run the fixed run-task.mjs; only a dry-run flag and a priority level may be passed, never user text.
  if (opts.project === 'General tasks') {
    const t = ['run-task.mjs'];
    if (opts.dryRun) t.push('--dry-run');
    if (opts.priority != null && opts.priority !== '') {
      if (!['low', 'medium', 'high'].includes(opts.priority)) throw new Error('Bad priority value.');
      t.push('--priority', opts.priority);
    }
    // V1.2.34-2: kind toggles (fixed words only) pick the first waiting task of those kinds.
    const kinds = Array.isArray(opts.kinds) ? opts.kinds : [];
    if (kinds.some((k) => !['lesson', 'change', 'finding', 'note'].includes(k))) throw new Error('Bad task kind.');
    if (kinds.length) t.push('--kinds', [...new Set(kinds)].join(','));
    // Subagents tab: run the first waiting task of ONE role. Only a plain role name (letters and spaces) may pass;
    // the caller (main-run.js) also checks it against the role notes in Claude/Agents.
    if (opts.role != null && opts.role !== '') {
      if (typeof opts.role !== 'string' || !/^[A-Za-z][A-Za-z ]{0,39}$/.test(opts.role)) throw new Error('Bad role name.');
      t.push('--role', opts.role);
    }
    // V1.5.124-1: every run names its lane (Run, Auto, queued and restart all come through here). Assistant lanes go by role only.
    const queue = QS.queueFor(opts);
    if (queue) { if (!['general', 'debug', 'vault'].includes(queue)) throw new Error('Bad queue value.'); t.push('--queue', queue); }
    // V1.5.159: the one task of an Inbox reply (a generated id, never typed text).
    if (opts.reply != null && opts.reply !== '') {
      if (!/^[\w-]+$/.test(String(opts.reply))) throw new Error('Bad reply id.');
      t.push('--reply', String(opts.reply));
    }
    // V1.2.54: assistant lane 1 to 9 (own lock, Stop file and live log); a lane always names one role.
    if (opts.lane != null && opts.lane !== '') {
      if (!/^[1-9]$/.test(String(opts.lane))) throw new Error('Bad lane number.');
      if (!opts.role) throw new Error('A lane needs a role.');
      t.push('--lane', String(opts.lane));
    }
    return t;
  }
  const args = ['run-round.mjs', '--project', opts.project];
  if (opts.dryRun) args.push('--dry-run');
  if (opts.priority != null && opts.priority !== '') {
    if (!['auto', 'low', 'medium', 'high'].includes(opts.priority)) throw new Error('Bad priority value.');
    args.push('--priority', opts.priority);
  }
  if (opts.rounds != null) {
    const n = Number(opts.rounds);
    if (!Number.isInteger(n) || n < 1 || n > CONFIG.MAX_ROUNDS) throw new Error('Bad rounds value.');
    args.push('--rounds', String(n));
  }
  // V1.2.8 Run until done: the script loops and stops by its own rules; never with a rounds count.
  if (opts.untilDone) {
    if (opts.rounds != null) throw new Error('Run until done takes no rounds value.');
    args.push('--until-done');
    if (opts.fivePerDollar != null) {
      const k = Number(opts.fivePerDollar);
      if (!Number.isFinite(k) || k < 0 || k > 1000) throw new Error('Bad usage rate.');
      args.push('--five-per-dollar', String(Math.round(k * 1000) / 1000));
    }
  }
  const pairs = [['builderModel', '--builder-model', MODELS], ['builderEffort', '--builder-effort', EFFORTS], ['pmModel', '--pm-model', MODELS], ['pmEffort', '--pm-effort', EFFORTS]];
  for (const [k, flag, allowed] of pairs) {
    if (opts[k] == null || opts[k] === '') continue;
    if (!allowed.includes(opts[k])) throw new Error(`Bad value for ${flag}.`);
    args.push(flag, opts[k]);
  }
  if (args.some((a) => BAD.test(a))) throw new Error('Argument contains a quote or newline.');
  return args;
}

const jobs = new Map(); // key (project name, or 'install:<project>') -> { child, kind, project, stopped }
// pids of the jobs this dashboard started (the Subagents tab uses it to tell its own runs from outside ones).
const jobPids = () => Array.from(jobs.values()).map((j) => j.child && j.child.pid).filter((n) => Number.isInteger(n));
const laneCount = () => Array.from(jobs.keys()).filter((k) => /^General tasks lane[1-9]$/.test(k)).length;
const busy = (project) => (project == null ? jobs.size > 0 : jobs.has(project) || jobs.has('install:' + project) || jobs.has('deploy:' + project) || jobs.has('publish:' + project));

let lastJob = null; // the job spawnJob just created (read right after the call)
function lineSplit(onLine) {
  let buf = '';
  return {
    push(chunk) { buf += chunk.toString('utf8'); const parts = buf.split(/\r?\n/); buf = parts.pop(); parts.forEach((l) => onLine(l)); },
    flush() { if (buf) onLine(buf); buf = ''; },
  };
}

function spawnJob(kind, cmd, args, cwd, onLine, onExit, project) {
  const key = kind === 'install' ? 'install:' + project : kind === 'deploy' ? 'deploy:' + project : kind === 'publish' ? 'publish:' + project : project;
  if (jobs.has(key)) throw new Error(`${project} already has a job running.`);
  // Rounds, tasks and deploys run detached with output going to live-<slug>.log, so closing the dashboard never stops them.
  const detach = kind === 'run' || kind === 'deploy';
  let fd = null, logFile = null;
  if (detach) {
    logFile = path.join(cwd, `live-${slugOf(project)}${kind === 'deploy' ? '-deploy' : ''}.log`);
    try { fd = fs.openSync(logFile, 'w'); } catch { fd = null; }
  }
  let child;
  try {
    child = fd != null
      ? spawn(cmd, args, { shell: false, windowsHide: true, cwd, detached: true, stdio: ['ignore', fd, fd], env: { ...process.env, ND_LIVELOG_STDIO: '1' } })
      : spawn(cmd, args, { shell: false, windowsHide: true, cwd });
  } finally { if (fd != null) { try { fs.closeSync(fd); } catch {} } }   // audit 2026-12-18: the log handle is closed even when spawn throws
  const job = { child, kind, project, stopped: false };
  jobs.set(key, job);
  lastJob = job;
  const out = lineSplit(onLine), err = lineSplit(onLine);
  let timer = null;
  // Audit 2026-12-18: only the new bytes are read each tick (was: the whole log file every 400 ms).
  const nextLines = fd != null ? require('./reattach').fileTail(logFile) : null;
  const pump = () => { try { nextLines().forEach((l) => onLine(l)); } catch {} };
  if (fd != null) { timer = setInterval(pump, 400); child.unref(); }
  else { child.stdout.on('data', (c) => out.push(c)); child.stderr.on('data', (c) => err.push(c)); }
  let done = false;
  const end = (code, msg) => { if (done) return; done = true; if (timer) { clearInterval(timer); pump(); } out.flush(); err.flush(); if (jobs.get(key) === job) jobs.delete(key); onExit({ code, error: msg }); };
  child.on('error', (e) => end(-1, e.message));
  child.on(fd != null ? 'exit' : 'close', (code) => end(code == null ? -1 : code));
  return child.pid;
}

// V1.2.54: a lane's job key is "General tasks lane<N>" (jobs map, lock, Stop file and live log all use its slug).
const jobKey = (opts) => {
  if (!QS.isSlotKey(opts.project)) return opts.project;
  return opts.lane != null && opts.lane !== '' ? `General tasks lane${opts.lane}` : QS.keyOf(QS.queueFor(opts));   // V1.5.136-1: one slot per queue
};
function startRun(opts, projects, automationDir, onLine, onExit) {
  const args = buildRunArgs(opts, projects);
  const key = jobKey(opts);
  let ref = null;
  const wrapped = (r) => {
    const stopped = !!(ref && ref.stopped);
    try { fs.unlinkSync(path.join(automationDir, `STOP-${slugOf(key)}.txt`)); } catch {}
    if (stopped || r.code === -1) { try { cleanupStopped(automationDir, slugOf(key)); } catch {} }
    // V1.2.36: a forced stop writes its stop note from what is known before the exit is reported.
    if (stopped) forcedNote(automationDir, key, onLine, () => onExit({ ...r, stopped }));
    else onExit({ ...r, stopped });
  };
  const pid = spawnJob('run', 'node', args, automationDir, onLine, wrapped, key);
  ref = lastJob;
  return pid;
}

// Fixed args for run-deploy.mjs: only a discovered project name, never other text.
function buildDeployArgs(project, projects) {
  if (typeof project !== 'string' || !projects.includes(project) || project === 'General tasks') throw new Error('Unknown project.');
  if (BAD.test(project)) throw new Error('Argument contains a quote or newline.');
  return ['run-deploy.mjs', '--project', project];
}
function startDeploy(project, projects, automationDir, onLine, onExit) {
  const args = buildDeployArgs(project, projects);
  const wrapped = (r) => {
    try { fs.unlinkSync(path.join(automationDir, `.lock-${slugOf(project)}-deploy`)); } catch {}
    onExit({ ...r, deploy: true });
  };
  return spawnJob('deploy', 'node', args, automationDir, onLine, wrapped, project);
}

// Publish live (Netlify): fixed two steps in the project folder, array args, no user text, never touches tokens.
// projectInfo: [{ name, dir }] of discovered projects; onExit gets { code, publish: true, liveUrl }.
function startPublish(project, projectInfo, onLine, onExit) {
  const pub = require('./publish');
  const p = (projectInfo || []).find((x) => x.name === project);
  if (!p || project === 'General tasks' || BAD.test(project)) throw new Error('Unknown project.');
  const seen = [];
  let unlinked = false;
  const feed = (l) => { seen.push(l); if (pub.looksUnlinked(l)) unlinked = true; onLine(l); };
  const finish = (r) => {
    let liveUrl = null;
    if (r.code === 0) {
      liveUrl = pub.findLiveUrl(seen);
      onLine(liveUrl ? 'Live: ' + liveUrl : 'Published, but no live URL was found in the output.');
      try { if (pub.ensureGitignore(p.dir)) onLine('Added .netlify to .gitignore.'); } catch (e) { onLine('Could not update .gitignore: ' + e.message); }
    } else if (unlinked) onLine(pub.NOT_LINKED_MSG);
    onExit({ ...r, publish: true, liveUrl });
  };
  let ref1 = null;
  onLine('> Publish step 1 of 2: npm run build');
  const pid = spawnJob('publish', 'cmd.exe', ['/c', 'npm', 'run', 'build'], p.dir, feed, (r1) => {
    const stopped = !!(ref1 && ref1.stopped);
    if (r1.code !== 0 || stopped) {
      if (r1.code !== 0 && !stopped) onLine('The build failed, so nothing was published. Fix the build first.');
      return finish(r1);
    }
    onLine('> Publish step 2 of 2: netlify deploy --prod --dir=dist');
    try { spawnJob('publish', 'cmd.exe', ['/c', 'npx', 'netlify-cli', 'deploy', '--prod', '--dir=dist'], p.dir, feed, finish, project); }
    catch (e) { finish({ code: -1, error: e.message }); }
  }, project);
  ref1 = lastJob;
  return pid;
}

// Take offline: write an offline page into <project>/.netlify/offline (never dist) and deploy only that folder.
function startOffline(project, projectInfo, onLine, onExit) {
  const p = (projectInfo || []).find((x) => x.name === project);
  if (!p || project === 'General tasks' || BAD.test(project)) throw new Error('Unknown project.');
  const dir = path.join(p.dir, '.netlify', 'offline');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), require('./sitestate').offlinePageHtml(project));
  try { require('./publish').ensureGitignore(p.dir); } catch {}
  onLine('> Take offline: netlify deploy --prod --dir=.netlify/offline');
  return spawnJob('publish', 'cmd.exe', ['/c', 'npx', 'netlify-cli', 'deploy', '--prod', '--dir=.netlify/offline'], p.dir, onLine, (r) => onExit({ ...r, publish: true }), project);
}

// Only for a discovered project that has a package.json (projectInfo: [{ name, dir, hasPackage }]).
function npmInstall(projectName, projectInfo, onLine, onExit) {
  const p = projectInfo.find((x) => x.name === projectName && x.hasPackage);
  if (!p) throw new Error('Unknown project or no package.json.');
  return spawnJob('install', 'cmd.exe', ['/c', 'npm', 'install'], p.dir, onLine, onExit, projectName);
}

// ---- Stop: end the run and every process it started (Claude Code included), never by image name ----
const PS_SCRIPT = 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId),$($_.Name)" }';

// text lines "pid,ppid,name" -> [{ pid, ppid, name }]
function parseProcList(text) {
  const out = [];
  for (const l of String(text || '').split(/\r?\n/)) {
    const m = l.trim().match(/^(\d+),(\d+),(.+)$/);
    if (m) out.push({ pid: Number(m[1]), ppid: Number(m[2]), name: m[3] });
  }
  return out;
}
// Pure: every process below rootPid (the root itself is not included).
function descendantsOf(list, rootPid) {
  const found = [], seen = new Set([rootPid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of list || []) if (!seen.has(p.pid) && seen.has(p.ppid)) { seen.add(p.pid); found.push(p); grew = true; }
  }
  return found;
}
// tasklist /FO CSV /NH text -> [{ name, pid }]
function parseTasklist(text) {
  const out = [];
  for (const l of String(text || '').split(/\r?\n/)) { const m = l.match(/^"([^"]+)","(\d+)"/); if (m) out.push({ name: m[1], pid: Number(m[2]) }); }
  return out;
}
// Pure: which of the listed processes are still alive.
const leftovers = (listed, alive) => listed.filter((p) => alive.some((a) => a.pid === p.pid));

const ex = (cmd, args, cb) => execFile(cmd, args, { windowsHide: true, maxBuffer: 8e6 }, (e, out) => cb(e, String(out || '')));

function stopTree(pid, onLine, done) {
  if (!Number.isInteger(pid) || pid <= 0) { onLine('Could not stop: bad process id.'); done(); return; }
  ex('powershell.exe', ['-NoProfile', '-Command', PS_SCRIPT], (_e, out) => {
    const kids = descendantsOf(parseProcList(out), pid);
    ex('taskkill', ['/PID', String(pid), '/T', '/F'], () => {
      setTimeout(() => ex('tasklist', ['/FO', 'CSV', '/NH'], (_e2, t) => {
        const left = leftovers(kids, parseTasklist(t));
        let n = left.length;
        const finish = () => {
          if (!left.length) onLine('Stopped: the run and Claude Code were ended.');
          else left.forEach((p) => onLine(`Warning: process ${p.name} ${p.pid} may still be running.`));
          done();
        };
        if (!n) return finish();
        for (const p of left) ex('taskkill', ['/PID', String(p.pid), '/F'], () => { if (--n === 0) finish(); });
      }), 1500);
    });
  });
}

// After a stop: delete the lock and stop request the killed script could not remove.
// V1.2.36: a stop is not a failure, so no PAUSED file is written any more.
function cleanupStopped(automationDir, slug) {
  for (const f of [`.lock-${slug}`, `STOP-${slug}.txt`]) { try { fs.unlinkSync(path.join(automationDir, f)); } catch {} }
}
// V1.2.36 forced stop: stopreq.mjs writes the stop note (report, Owner Inbox, live log) from the last log line and git state.
function forcedNote(automationDir, project, onLine, done) {
  execFile('node', ['stopreq.mjs', 'note', '--project', project, '--forced'], { cwd: automationDir, windowsHide: true, timeout: 60000 }, (e, out) => {
    String(out || '').split(/\r?\n/).filter(Boolean).forEach((l) => onLine(l));
    if (e && !out) onLine('Stop note not written: ' + e.message);
    done();
  });
}
// V1.2.36 graceful stop: write the stop request the run scripts check at safe points; no process is touched.
// False when there is no run for this project (nothing to ask), or the job is a deploy or publish (those stop at once).
function requestStop(project, projects, automationDir) {
  if (typeof project !== 'string' || !projects.includes(project)) throw new Error('Unknown project.');
  const job = jobs.get(project), slug = slugOf(project);
  if (!(job && job.kind === 'run') && !fs.existsSync(path.join(automationDir, `.lock-${slug}`))) return false;
  fs.writeFileSync(path.join(automationDir, `STOP-${slug}.txt`), `Stop requested by Colin at ${new Date().toISOString()}\n`);
  if (job) job.stopReq = true;
  return true;
}

// Stop the dashboard's own run and everything under it; cleanup happens in the exit wrapper of startRun.
function stopRun(project, onLine = () => {}, done = () => {}) {
  const job = jobs.get(project) || jobs.get('deploy:' + project) || jobs.get('publish:' + project);
  if (!job || (job.kind !== 'run' && job.kind !== 'deploy' && job.kind !== 'publish')) return false;
  job.stopped = true;
  stopTree(job.child.pid, onLine, done);
  return true;
}

// Delete only that project's lock file (no process is touched).
function clearLock(project, projects, automationDir) {
  if (typeof project !== 'string' || !projects.includes(project)) throw new Error('Unknown project.');
  try { fs.unlinkSync(path.join(automationDir, `.lock-${slugOf(project)}`)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
}

// Stop a run started elsewhere: the pid comes from the lock file and must be node.exe.
function stopExternal(project, projects, automationDir, onLine, done) {
  if (typeof project !== 'string' || !projects.includes(project)) throw new Error('Unknown project.');
  const slug = slugOf(project);
  let txt = '';
  try { txt = fs.readFileSync(path.join(automationDir, `.lock-${slug}`), 'utf8'); } catch { throw new Error('No run in progress for this project.'); }
  const m = txt.trim().match(/^(\d+)\b/);
  if (!m) throw new Error('The lock file has no process id.');
  const pid = Number(m[1]);
  ex('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], (_e, out) => {
    const hit = parseTasklist(out).find((p) => p.pid === pid);
    if (!hit || !/^node\.exe$/i.test(hit.name)) {
      onLine(hit ? `Refused: process ${pid} is ${hit.name}, not node.exe.` : 'That run is already gone; clearing the stale lock.');
      if (!hit) { try { cleanupStopped(automationDir, slug); } catch {} }
      done();
      return;
    }
    stopTree(pid, onLine, () => { try { cleanupStopped(automationDir, slug); } catch (e) { onLine('Could not clear the lock: ' + e.message); } forcedNote(automationDir, project, onLine, done); });
  });
}

function selfTest() {
  const f = [];
  const P = ['Network Dashboard', 'Clip N Farm'];
  const a = buildRunArgs({ project: 'Clip N Farm', dryRun: true, rounds: 1, builderModel: 'opus', pmEffort: 'low' }, P);
  if (a.join('|') !== 'run-round.mjs|--project|Clip N Farm|--dry-run|--rounds|1|--builder-model|opus|--pm-effort|low') f.push('good args wrong: ' + a.join('|'));
  const bad = (o, why) => { try { buildRunArgs(o, P); f.push('accepted ' + why); } catch {} };
  const ta = buildRunArgs({ project: 'General tasks', dryRun: true, priority: 'high', builderModel: 'x"y' }, [...P, 'General tasks']);
  if (ta.join('|') !== 'run-task.mjs|--dry-run|--priority|high|--queue|general') f.push('task args wrong: ' + ta.join('|'));
  try { buildRunArgs({ project: 'General tasks', priority: 'max' }, [...P, 'General tasks']); f.push('accepted bad task priority'); } catch {}
  if (buildRunArgs({ project: 'General tasks', kinds: ['lesson', 'finding'] }, [...P, 'General tasks']).join('|') !== 'run-task.mjs|--kinds|lesson,finding|--queue|general') f.push('task kinds args wrong');
  try { buildRunArgs({ project: 'General tasks', kinds: ['x & calc'] }, [...P, 'General tasks']); f.push('accepted bad task kind'); } catch {}
  if (buildRunArgs({ project: 'General tasks', priority: 'low', role: 'Vault Librarian' }, [...P, 'General tasks']).join('|') !== 'run-task.mjs|--priority|low|--role|Vault Librarian') f.push('task role args wrong');
  if (buildRunArgs({ project: 'General tasks', role: 'Debugger' }, [...P, 'General tasks']).join('|') !== 'run-task.mjs|--role|Debugger|--queue|debug' || buildRunArgs({ project: 'General tasks', role: 'Vault Librarian', queue: 'vault' }, [...P, 'General tasks']).join('|') !== 'run-task.mjs|--role|Vault Librarian|--queue|vault') f.push('task lane args wrong');
  for (const r of ['Builder" & calc', 'x;y', '', 5, 'A'.repeat(60)]) { try { const a = buildRunArgs({ project: 'General tasks', role: r }, [...P, 'General tasks']); if (r !== '' && a.includes('--role')) f.push('accepted bad role ' + r); } catch {} }
  if (buildRunArgs({ project: P[0], priority: 'auto' }, P).join('|') !== `run-round.mjs|--project|${P[0]}|--priority|auto`) f.push('auto priority args wrong');
  try { buildRunArgs({ project: P[0], priority: 'max' }, P); f.push('accepted bad round priority'); } catch {}
  bad({ project: 'Nope' }, 'unknown project');
  bad({ project: 'Clip N Farm', builderModel: 'gpt' }, 'bad model');
  bad({ project: 'Clip N Farm', pmEffort: 'max' }, 'bad effort');
  bad({ project: 'Clip N Farm', rounds: 'x' }, 'bad rounds');
  const ud = buildRunArgs({ project: P[1], priority: 'auto', untilDone: true, fivePerDollar: 2.5 }, P).join('|');
  if (ud !== `run-round.mjs|--project|${P[1]}|--priority|auto|--until-done|--five-per-dollar|2.5`) f.push('until-done args wrong: ' + ud);
  bad({ project: 'Clip N Farm', untilDone: true, rounds: 2 }, 'until-done with rounds');
  bad({ project: 'Clip N Farm', untilDone: true, fivePerDollar: 'x' }, 'bad usage rate');
  const Q = ['Bad "Q"', 'Bad\nNL'];
  for (const q of Q) { try { buildRunArgs({ project: q }, [q]); f.push('accepted quote/newline name'); } catch {} }
  try { npmInstall('Nope', [{ name: 'A', dir: '.', hasPackage: true }], () => {}, () => {}); f.push('npmInstall accepted unknown project'); } catch {}
  try { npmInstall('A', [{ name: 'A', dir: '.', hasPackage: false }], () => {}, () => {}); f.push('npmInstall accepted project without package.json'); } catch {}
  const tree = parseProcList('10,1,node.exe\r\n11,10,cmd.exe\r\n12,11,claude.exe\r\n20,1,claude.exe\r\nbad line');
  if (descendantsOf(tree, 10).map((x) => x.pid).sort().join(',') !== '11,12') f.push('descendants wrong');
  if (descendantsOf([], 10).length) f.push('descendants of empty list');
  const alive = parseTasklist('"claude.exe","12","Console","1","9 K"\r\n"claude.exe","20","Console","1","9 K"');
  if (leftovers(descendantsOf(tree, 10), alive).map((x) => x.pid).join() !== '12') f.push('leftovers wrong');
  try {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'nd-stop-'));
    fs.writeFileSync(path.join(dir, '.lock-X'), '1 t');
    // V1.2.36: graceful request writes STOP-X.txt (only with a run); cleanup clears lock and request; never a PAUSED file.
    if (requestStop('X', ['X', 'Y'], dir) !== true || !fs.existsSync(path.join(dir, 'STOP-X.txt'))) f.push('stop request not written');
    if (requestStop('Y', ['X', 'Y'], dir) !== false) f.push('stop request for a project with no run');
    try { requestStop('Nope', ['X'], dir); f.push('stop request accepted unknown project'); } catch {}
    cleanupStopped(dir, 'X');
    if (fs.existsSync(path.join(dir, '.lock-X'))) f.push('lock not deleted');
    if (fs.existsSync(path.join(dir, 'STOP-X.txt'))) f.push('stop request not cleared');
    if (fs.readdirSync(dir).some((x) => /^PAUSED/i.test(x))) f.push('pause file written on stop');
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) { f.push('cleanup threw ' + e.message); }
  try { stopExternal('Nope', P, '.', () => {}, () => {}); f.push('stopExternal accepted unknown project'); } catch {}
  if (buildDeployArgs('Clip N Farm', P).join('|') !== 'run-deploy.mjs|--project|Clip N Farm') f.push('deploy args wrong');
  for (const bad of ['Nope', 'General tasks', 'Clip N Farm" & calc']) { try { buildDeployArgs(bad, P); f.push('deploy accepted ' + bad); } catch {} }
  // One job per project: two different projects may run, the same one twice is refused, stopping one leaves the other.
  try {
    const sleep = ['-e', 'setTimeout(()=>{},4000)'];
    const tmp = require('os').tmpdir();
    spawnJob('run', process.execPath, sleep, tmp, () => {}, () => {}, 'SelfA');
    spawnJob('run', process.execPath, sleep, tmp, () => {}, () => {}, 'SelfB');
    if (!busy('SelfA') || !busy('SelfB')) f.push('two projects not both busy');
    try { spawnJob('run', process.execPath, sleep, tmp, () => {}, () => {}, 'SelfA'); f.push('same project started twice'); } catch {}
    const a = jobs.get('SelfA'), b = jobs.get('SelfB');
    jobs.delete('SelfA'); // as if A ended
    if (!busy('SelfB')) f.push('stopping A affected B');
    a.child.kill(); b.child.kill(); jobs.delete('SelfB');
  } catch (e) { f.push('multi-job threw ' + e.message); }
  // V1.5.136-1: a general run and a debug run both start; stopping one leaves the other.
  try {
    const keys = Object.values(QS.KEYS), [gen, dbg, vlt] = keys;
    if (jobKey({ project: gen }) !== gen || jobKey({ project: gen, role: 'Debugger' }) !== dbg || jobKey({ project: vlt, role: 'Vault Librarian' }) !== vlt) f.push('slot keys wrong');
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'nd-slot-')), sleep = ['-e', 'setTimeout(()=>{},4000)'];
    for (const k of [gen, dbg]) spawnJob('run', process.execPath, sleep, dir, () => {}, () => {}, k);
    if (!busy(gen) || !busy(dbg) || busy(vlt)) f.push('general and debug did not both start');
    if (requestStop(dbg, keys, dir) !== true || !fs.existsSync(path.join(dir, 'STOP-General_tasks_debug.txt')) || fs.existsSync(path.join(dir, 'STOP-General_tasks.txt'))) f.push('stopping debug touched the general run');
    if (jobs.get(gen).stopReq) f.push('general marked as stopping');
    for (const k of [gen, dbg]) { jobs.get(k).child.kill(); jobs.delete(k); }
  } catch (e) { f.push('slot jobs threw ' + e.message); }
  return f;
}

module.exports = { jobKey, jobPids, buildRunArgs, buildDeployArgs, startDeploy, startPublish, startOffline, startRun, stopRun, stopExternal, requestStop, clearLock, npmInstall, busy, laneCount, slugOf, descendantsOf, parseProcList, selfTest };
