'use strict';
// Runs one Install or Download button click (rules in src/core/installcmd.js). Local window only; never remote.
//  install:run     the command must be written in that parked round's reason or its Inbox line (read here, never trusted from the window)
//  install:status  { status: 'idle' | 'running' | 'done' | 'failed', lines, note } to poll
// spawn with shell:false and an args array; one at a time, never while a round runs, 10 minutes at most. A success is logged in
// Permissions.md and the project's Run Log, and the round is re-queued.
const { ipcMain } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const https = require('https');
const path = require('path');
const store = require('./services/vaultstore');
const { rewrite } = require('./services/safewrite');
const { paths } = require('./core/vault');
const I = require('./core/installcmd');
const { lastLines } = require('./core/safecmd');
const { launcher, TIME_LIMIT_MS } = require('./main-safecmd');
const blockers = require('./main-blockers');

let job = null;   // { key, status, command, lines, note }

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

function register(getVault) {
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
      const L = found.kind === 'npm' ? launcher(found.file, found.args) : { cmd: 'winget', args: found.args };
      const child = spawn(L.cmd, L.args, { cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let timed = false;
      const timer = setTimeout(() => { timed = true; try { child.kill(); } catch { /* already gone */ } }, TIME_LIMIT_MS);
      const take = (d) => { mine.lines.push(...lastLines(d.toString('utf8'), 12)); if (mine.lines.length > 200) mine.lines.splice(0, mine.lines.length - 100); };
      child.stdout.on('data', take); child.stderr.on('data', take);
      child.on('error', (e) => { clearTimeout(timer); finish(false, String((e && e.message) || e)); });
      child.on('close', (code) => { clearTimeout(timer); finish(!timed && code === 0, timed ? 'Stopped: it ran longer than 10 minutes.' : `Exit code ${code}. The round stays parked.`); });
      return { ok: true, ...view(mine.key) };
    } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  });
}

module.exports = { register };
