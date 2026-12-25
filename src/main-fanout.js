'use strict';
// V1.3.9-3: IPC for parallel workers (Fan Out). Local window only: none of these channels is remote: true.
// fanout:plan   ask the safe splitter (src/core/fanout.js); returns { ok, plan } or { ok:false, reasons }
// fanout:start  plans again (never trusts the preview), writes the input file and starts Claude/Automation/fan-out.mjs
// fanout:stop   asks the runner to stop (its Stop file); if it does not, ends the runner and its workers
// fanout:status the runner's status file (workers, merge, elapsed), with a dead runner shown as stopped
// A task names its pieces in its own text:  Split: <name> :: <question> :: <file>, <file> || <name> :: <question> :: <file>
const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { paths } = require('./core/vault');
const F = require('./core/fanout');

// Pieces from the task text (plain parsing; a task without a "Split:" part has no pieces, so the planner refuses it).
function piecesFromTask(text) {
  const m = /\bSplit:\s*([\s\S]+)$/i.exec(String(text || ''));
  if (!m) return [];
  return m[1].split('||').map((seg) => {
    const [name, question, files] = seg.split('::').map((s) => (s || '').trim());
    const reads = (files || '').split(',').map((s) => s.trim()).filter(Boolean);
    return { name, question, reads, writes: '', readHeavy: true, role: 'Researcher' };
  }).filter((p) => p.name || p.question);
}
const taskTitle = (text) => String(text || '').replace(/\bSplit:[\s\S]*$/i, '').replace(/\s+/g, ' ').trim();

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

function register(getVault) {
  const P = () => paths(getVault());
  const statusFile = () => path.join(P().BRAIN, 'notes', 'fan-out-status.json');
  const safe = (fn) => { try { return fn(); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } };
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

  // The planner's input: pieces get their own temp file as the file they write (so no two share one).
  function buildInput(raw) {
    const x = raw || {};
    const pieces = (Array.isArray(x.pieces) && x.pieces.length ? x.pieces : piecesFromTask(x.task)).map((p, i) => Object.assign({}, p, { writes: F.workerFile(taskTitle(x.task), i + 1) }));
    let usage = null;
    const j = readJson(path.join(P().BRAIN, 'notes', 'usage-live.json'));
    if (j && Number.isFinite(Number(j.at))) usage = { five: j.five, weekly: j.weekly, at: j.at };
    const A = P().AUTOMATION, has = (n) => fs.existsSync(path.join(A, n));
    let model = null;
    try { const U = require('./main-usage'), pts = require('./services/vaultstore').loadVault(getVault()).usagePoints || []; model = U.scaledModel(pts); } catch { model = null; }
    return { task: taskTitle(x.task), pieces, maxWorkers: require('./core/agentcount').read(A), mergeRole: x.mergeRole || 'Project Manager', usage, model,
      paused: has('PAUSED-Fan_out.txt') || has('PAUSED-General_tasks.txt'), locked: has('.lock-Fan_out') || ['', '_debug', '_vault'].some((q) => has(`.lock-General_tasks${q}`)) };
  }

  ipcMain.handle('fanout:plan', (_e, raw) => safe(() => F.plan(buildInput(raw))));

  ipcMain.handle('fanout:start', (_e, raw) => safe(() => {
    const input = buildInput(raw);
    const r = F.plan(input);
    if (!r.ok) return r;
    const rel = 'Claude/notes/fan-out-input.json';
    fs.writeFileSync(path.join(getVault(), rel), JSON.stringify({ task: input.task, pieces: input.pieces, mergeRole: input.mergeRole, model: input.model }), 'utf8');
    const child = spawn('node', ['Claude/Automation/fan-out.mjs', '--input', rel], { cwd: getVault(), detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    return { ok: true, plan: r.plan };
  }));

  ipcMain.handle('fanout:stop', () => safe(() => {
    const st = readJson(statusFile());
    fs.writeFileSync(path.join(P().AUTOMATION, 'STOP-Fan_out.txt'), `Stop requested ${new Date().toISOString()}\n`, 'utf8');
    // Backstop: if the runner has not stopped itself in 8 seconds, end it and every process under it.
    if (st && st.pid) setTimeout(() => { if (alive(st.pid)) { try { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(st.pid), '/T', '/F'], { windowsHide: true }); else process.kill(st.pid, 'SIGKILL'); } catch {} } }, 8000);
    return { ok: true };
  }));

  ipcMain.handle('fanout:status', () => safe(() => {
    const st = readJson(statusFile());
    if (!st) return { ok: true, status: null };
    if ((st.state === 'running' || st.state === 'merging') && st.pid && !alive(st.pid)) st.state = 'stopped';
    return { ok: true, status: st };
  }));
}

module.exports = { register, piecesFromTask, taskTitle };
