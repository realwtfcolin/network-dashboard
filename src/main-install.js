'use strict';
// Runs one Install or Download button click (rules in src/core/installcmd.js). Local window only; never remote.
//  install:run     the command must be written in that parked round's reason or its Inbox line (read here, never trusted from the window)
//  install:status  { status: 'idle' | 'running' | 'done' | 'failed', lines, note } to poll
// spawn with shell:false and an args array; one at a time, never while a round runs, 10 minutes at most. A success is logged in
// Permissions.md and the project's Run Log, and the round is re-queued.
// V1.5.158: the action button of an Inbox message (rules: actionIn in core/inboxanswer.js). The step is read here from the message's live
// line; the window only sends the message's key, the step it showed and his confirm. Allow, Push and Publish use the code of their own buttons.
//  inbox:action    { action: null | { ok, why } | { ok, kind, button, show, project, effect, run } }
//  inbox:act       does that one step, once; the result is kept for the message and logged in Permissions.md
const { ipcMain } = require('electron');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const https = require('https');
const path = require('path');
const store = require('./services/vaultstore');
const { rewrite } = require('./services/safewrite');
const { paths } = require('./core/vault');
const I = require('./core/installcmd');
const A = require('./core/inboxanswer');
const { lastLines } = require('./core/safecmd');
const { launcher, TIME_LIMIT_MS } = require('./main-safecmd');
const blockers = require('./main-blockers');

let job = null;   // { key, status, command, lines, note }
const results = new Map();   // V1.5.158: message key -> { action, job } of the button he pressed in this session

const STEPS = {
  allow: { button: 'Allow', done: 'Allowed', effect: (p) => `Adds only this one command to the commands the Builder may run for ${p}. Nothing runs now.` },
  install: { button: 'Install', done: 'Installed', effect: (p) => (p ? `Adds it to ${p}. Package install scripts stay off.` : 'This installs a tool on your whole PC; Windows may ask you to approve it.') },
  download: { button: 'Download', done: 'Downloaded', effect: (p) => `Saves this one file in ${p}. It is never run or unpacked, and nothing is overwritten.` },
  delete: { button: 'Move to _to_delete', done: 'Moved', effect: () => 'Moves only this to the _to_delete folder. Nothing is deleted, and it can be moved back.' },
  push: { button: 'Push', done: 'Pushed', effect: (p) => `Sends the commits of ${p} on this branch to GitHub. Never a force push.` },
  publish: { button: 'Publish', done: 'Published', effect: (p) => `Builds ${p} and puts it live on Netlify.` },
};

function take(mine, text) {
  mine.lines.push(...lastLines(text, 12));
  if (mine.lines.length > 200) mine.lines.splice(0, mine.lines.length - 100);
}
// One command, shell off, 10 minutes at most; end(ok, why) once.
function runChild(mine, L, cwd, end) {
  const child = spawn(L.cmd, L.args, { cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let timed = false;
  const timer = setTimeout(() => { timed = true; try { child.kill(); } catch { /* already gone */ } }, TIME_LIMIT_MS);
  const read = (d) => take(mine, d.toString('utf8'));
  child.stdout.on('data', read); child.stderr.on('data', read);
  child.on('error', (e) => { clearTimeout(timer); end(false, String((e && e.message) || e)); });
  child.on('close', (code) => { clearTimeout(timer); end(!timed && code === 0, timed ? 'Stopped: it ran longer than 10 minutes.' : code ? `Exit code ${code}.` : ''); });
}
const installer = (found) => (found.kind === 'npm' ? launcher(found.file, found.args) : { cmd: 'winget', args: found.args });

// Into memory first (at most the stated size), so a refused file never touches the disk. https only, redirects included.
function fetchFile(url, limit, signal, hops = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { signal, headers: { 'User-Agent': 'network-dashboard', 'Accept-Encoding': 'identity' } }, (res) => {
      const code = res.statusCode;
      if (code >= 300 && code < 400) {
        res.resume();
        const next = I.nextUrl(url, res.headers.location);
        if (!next || hops >= 5) return reject(new Error(next ? 'Too many redirects.' : 'It redirects to an address that is not https.'));
        return resolve(fetchFile(next, limit, signal, hops + 1));
      }
      const tooBig = () => { reject(new Error('The file is bigger than stated. Nothing was saved.')); req.destroy(); };
      if (code !== 200) { res.resume(); return reject(new Error(`The server answered ${code}. Nothing was saved.`)); }
      if (Number(res.headers['content-length']) > limit) return tooBig();
      const chunks = [];
      let n = 0;
      res.on('data', (d) => { n += d.length; if (n > limit) tooBig(); else chunks.push(d); });
      res.on('end', () => (res.complete ? resolve(Buffer.concat(chunks)) : reject(new Error('The download was cut off. Nothing was saved.'))));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}
async function save(projectDir, found) {
  const t = I.target(projectDir, found);
  if (t.error) throw new Error(t.error);
  const body = await fetchFile(found.url, Math.min(found.bytes, I.MAX_BYTES), AbortSignal.timeout(TIME_LIMIT_MS));
  const bad = I.bodyProblem(body);
  if (bad) throw new Error(bad);
  fs.mkdirSync(t.dir, { recursive: true });
  const again = I.target(projectDir, found);   // once more: the folder exists now
  if (again.error) throw new Error(again.error);
  fs.writeFileSync(again.file, body, { flag: 'wx' });
}

function register(getVault, runs, notify) {
  const view = (key) => (job && job.key === key ? { status: job.status, command: job.command, lines: job.lines.slice(-12), note: job.note } : { status: 'idle', command: '', lines: [], note: '' });
  const add = (file, line) => { try { rewrite(file, (raw) => raw + (raw.endsWith('\n') ? '' : '\n') + line + '\n'); } catch { /* the window still shows the result */ } };
  const permFile = () => path.join(paths(getVault()).BRAIN, 'Permissions.md');
  const done = (show) => { try { return fs.readFileSync(permFile(), 'utf8').includes(`\`${show}\``); } catch { return false; } };
  ipcMain.handle('install:status', (_e, project, round) => ({ ok: true, ...view(`${project}|${round}`) }));
  ipcMain.handle('install:run', (_e, project, round, command) => {
    try {
      if (job && job.status === 'running') return { ok: false, error: 'An install is already running. Only one at a time.' };
      const v = store.loadVault(getVault());
      if ((v.projects || []).some((p) => p.running)) return { ok: false, error: 'A round is running. Install when it has finished.' };
      const p = (v.projects || []).find((x) => x.name === project && x.dir);
      const found = p && blockers.installsFor(project, round).find((x) => x.command === command);
      if (!found) return { ok: false, error: 'That command is not written for this parked round. Nothing was run.' };
      const isFile = found.kind === 'download';
      if (isFile && done(found.show)) return { ok: false, error: 'That file was already downloaded once. Nothing was downloaded.' };
      job = { key: `${project}|${round}`, status: 'running', command: found.show, lines: [], note: '' };
      const mine = job, cwd = found.where === 'vault' ? getVault() : p.dir;
      const when = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
      const finish = (ok, note) => {
        if (mine.status !== 'running') return;
        if (ok) {
          const word = isFile ? 'Downloaded' : 'Installed';
          add(permFile(), `- ${when().slice(0, 10)} | ${word} | \`${found.show}\` | ${project} ${round}, ${isFile ? 'Download' : 'Install'} button | Colin`);
          // a round that also waits for another file or package is re-queued by the last one
          const left = blockers.installsFor(project, round).filter((x) => !done(x.show)).length;
          const r = left ? null : blockers.requeueAfterInstall(project, round);
          note = !r ? `${word}. ${round} stays parked until the other ${left} on its card ${left === 1 ? 'is' : 'are'} done.`
            : r.ok ? `${word}. ${r.round === round ? round : `${round} (now ${r.round})`} is back in the queue.` : `${word}. ${round} stays parked: ${r.error}`;
        }
        mine.status = ok ? 'done' : 'failed';
        mine.note = note;
        add(path.join(p.dir, 'notes', 'History', 'Run Log.md'), `- ${when()} ${isFile ? 'Download' : 'Install'} button: ${found.show} (${mine.status})`);
      };
      if (isFile) {
        save(p.dir, found).then(() => finish(true, ''), (e) => finish(false, `${String((e && e.message) || e)} The round stays parked.`));
        return { ok: true, ...view(mine.key) };
      }
      runChild(mine, installer(found), cwd, (ok, why) => finish(ok, `${why} The round stays parked.`));
      return { ok: true, ...view(mine.key) };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  });

  // ---- V1.5.158: the action button of an Inbox message ----
  const cleanLabel = (h) => `${h.from} ${h.date}, ${require('./core/inboxmessage').fromHandoff(h).title}`.replace(/[|`\r\n]+/g, ' ').slice(0, 100).trim();
  const logged = (word, label) => {   // the date it was done with this message's button, also after a restart
    try { const l = fs.readFileSync(permFile(), 'utf8').split(/\r?\n/).find((x) => x.includes(`| ${word} |`) && x.includes(`Inbox button: ${label}`)); return l ? (/\d{4}-\d{2}-\d{2}/.exec(l) || ['an earlier day'])[0] : ''; } catch { return ''; }
  };
  const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  /** The step of a message as it can be done right now, or { ok: false, why }; null = it asks for none, or its line is closed. */
  const stepOf = (key) => {
    const h = A.lineOfKey(key), v = h && store.fresh(getVault());
    if (!h || !(v.handoffs || []).some((x) => A.sameLine(x, h))) return null;
    const a = A.actionIn(h.text, blockers.permit());
    if (!a || !a.ok) return a;
    const no = (why) => ({ ok: false, kind: a.kind, why }), list = (v.projects || []).filter((p) => p.dir && !p.general);
    const S = STEPS[a.found && a.found.kind === 'download' ? 'download' : a.kind], tool = !!a.found && a.found.where === 'vault', label = cleanLabel(h);
    const name = a.name || A.projectOf(h.text, list.map((p) => p.name));
    const p = a.kind === 'delete' ? list.find((x) => a.path.startsWith(`Projects/${path.basename(x.dir)}/`)) : list.find((x) => x.name.toLowerCase() === name.toLowerCase());
    const step = { ...a, S, p, v, label, button: S.button, project: p && !tool ? p.name : '', effect: S.effect(p && !tool ? p.name : '') };
    const day = logged(S.done, label);
    if (day) return { ...step, run: { status: 'done', command: a.show, lines: [], note: `${S.done} with this button on ${day}.` } };
    if (!p && a.kind !== 'delete' && !tool) return no('It does not say for which project.');
    if (a.kind === 'delete' && !fs.existsSync(path.join(getVault(), a.path))) return no(`\`${a.path}\` is not there (any more).`);
    if (a.kind === 'push') {
      const git = (...args) => { const r = spawnSync('git', args, { cwd: p.dir, shell: false, windowsHide: true, encoding: 'utf8', timeout: 4000 }); return r.status === 0 ? String(r.stdout).trim() : ''; };
      const top = git('rev-parse', '--show-toplevel'), branch = git('rev-parse', '--abbrev-ref', 'HEAD');
      if (!top || !same(top, p.dir) || !branch || branch === 'HEAD') return no(`${p.name} has no git repository of its own with a branch to push.`);
      if (a.branch && a.branch !== branch) return no(`It names the branch ${a.branch}, but ${p.name} is on ${branch}.`);
      step.show = `git push origin ${branch}`;
    }
    if (a.kind === 'publish') {
      if (!p.publish || !p.publish.can || p.deploy) return no(`${p.name} has no Netlify Publish in the dashboard.`);
      step.show = 'npm run build, then npx netlify-cli deploy --prod --dir=dist';
    }
    return step;
  };
  const shown = (s, mine) => (!s ? null : !s.ok ? { ok: false, kind: s.kind, why: s.why } : { ok: true, kind: s.kind, button: s.button, show: s.show, project: s.project, effect: s.effect,
    run: mine ? { status: mine.status, command: mine.command, lines: mine.lines.slice(-12), note: mine.note } : s.run || null });
  ipcMain.handle('inbox:action', (_e, key) => {
    try {
      const r = results.get(key);
      if (r && r.job.status !== 'failed') return { ok: true, action: shown(r.step, r.job) };   // running or done: the line is not read again
      const s = stepOf(key);
      return { ok: true, action: shown(s, r && s && s.ok ? r.job : null) };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  });
  ipcMain.handle('inbox:act', (_e, key, show, confirmed) => {
    try {
      if (confirmed !== true) throw new Error('Confirm it first.');
      if (job && job.status === 'running') throw new Error('Another step is still running. Only one at a time.');
      const done = results.get(key), s = stepOf(key);
      if ((done && done.job.status === 'done') || (s && s.run)) throw new Error('This was already done with this button.');
      if (!s || !s.ok) throw new Error(s ? s.why : 'That message is no longer open.');
      if (s.show !== show) throw new Error('The message has changed. Open it again and look at the new step.');
      if (s.kind !== 'allow' && (s.v.projects || []).some((x) => x.running)) throw new Error('A round is running. Do this when it has finished.');
      const mine = job = { key, status: 'running', command: s.show, lines: [], note: '' }, p = s.p;
      results.set(key, { step: s, job: mine });
      while (results.size > 50) results.delete(results.keys().next().value);
      const finish = (ok, note, already) => {
        if (mine.status !== 'running') return;
        mine.status = ok ? 'done' : 'failed';
        mine.note = [ok ? `${s.S.done}.` : `${s.button} did not work.`, lastLines(note, 1).join(' ')].filter(Boolean).join(' ');
        const day = new Date().toLocaleDateString('en-CA');
        if (!already) add(permFile(), `- ${day} | ${ok ? s.S.done : `${s.button} failed`} | \`${s.show}\` | ${s.project ? `${s.project}, ` : ''}Inbox button: ${s.label} | Colin`);
        if (p) add(path.join(p.dir, 'notes', 'History', 'Run Log.md'), `- ${new Date().toISOString().slice(0, 16).replace('T', ' ')} Inbox ${s.button} button: ${s.show} (${mine.status})`);
        store.invalidate(); if (notify) notify();
      };
      try {
        if (s.kind === 'allow') { const r = blockers.allowOne(s.entry, `Inbox button: ${s.label}`, p.name); finish(r.ok, r.ok ? (r.already ? 'It was allowed before.' : '') : r.error, r.ok); }
        else if (s.kind === 'push') { const r = require('./core/githubstatus').push(p.dir); finish(r.ok, r.message); }
        else if (s.kind === 'publish') runs.publish(p.name, { line: (l) => take(mine, l), exit: (r) => finish(r.code === 0 && !r.stopped, r.code === 0 ? r.liveUrl || '' : r.error || `Exit code ${r.code}.`) });
        else if (s.kind === 'delete') runChild(mine, launcher('node', ['Claude/Automation/move-to-delete.mjs', s.path]), getVault(), finish);
        else if (s.found.kind === 'download') save(p.dir, s.found).then(() => finish(true, ''), (e) => finish(false, String((e && e.message) || e)));
        else runChild(mine, installer(s.found), s.found.where === 'vault' ? getVault() : p.dir, finish);
      } catch (e) { finish(false, String((e && e.message) || e)); }
      return { ok: true, action: shown(s, mine) };
    } catch (e) { return { ok: false, error: `${String((e && e.message) || e)} Nothing was done.` }; }
  });
}

module.exports = { register };
