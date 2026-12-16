'use strict';
// Setup checks and the "open Claude in the vault" command builder. Plain Node, no Electron.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { CONFIG } = require('./config');
const { loadVault, paths } = require('./vault');

const BAD_PROMPT = /["&|<>^%]/;

// Run a tool; on Windows .cmd tools go through cmd.exe /c with array args.
function tool(cmd, args) {
  const win = process.platform === 'win32';
  const file = win ? 'cmd.exe' : cmd;
  const a = win ? ['/c', cmd, ...args] : args;
  return execFileSync(file, a, { stdio: 'pipe', timeout: 15000, windowsHide: true }).toString().trim().split(/\r?\n/)[0];
}

function checkSetup(vault, run = tool) {
  const rows = [];
  const add = (id, label, ok, detail, fix) => rows.push({ id, label, ok: !!ok, detail: detail || '', fix: fix || null });
  const has = (p) => { try { return fs.existsSync(p); } catch { return false; } };
  const vaultOk = !!vault && has(vault);
  add('vault', 'Vault found', vaultOk, vault || 'not found');
  if (!vaultOk) return rows;
  const P = paths(vault);
  add('claudemd', 'Root CLAUDE.md', has(path.join(vault, 'CLAUDE.md')), 'CLAUDE.md');
  add('home', 'Claude Home note', has(path.join(P.BRAIN, 'Claude Home.md')), 'Projects/Central Information Network/Claude Home.md');
  add('runround', 'Automation/run-round.mjs', has(path.join(P.AUTOMATION, 'run-round.mjs')), 'Automation/run-round.mjs');
  for (const [id, label, cmd] of [['node', 'Node available', 'node'], ['claude', 'Claude Code available', 'claude']]) {
    try { add(id, label, true, run(cmd, ['--version'])); } catch (e) { add(id, label, false, `${cmd} --version failed`); }
  }
  let projects = [];
  try { projects = loadVault(vault).projects; } catch {}
  for (const p of projects) {
    if (!has(path.join(p.dir, 'package.json'))) continue;
    const ok = has(path.join(p.dir, 'node_modules'));
    add('deps:' + p.name, `${p.name}: node_modules`, ok, ok ? 'installed' : 'missing', ok ? null : 'npm-install');
  }
  return rows;
}

// cmd.exe args for a new visible terminal in the vault running claude with the fixed prompt.
function openClaudeArgs(vault, prompt = CONFIG.STARTUP_PROMPT) {
  if (!vault || vault.includes('"')) throw new Error('Bad vault path.');
  if (BAD_PROMPT.test(prompt)) throw new Error('Startup prompt contains a forbidden character.');
  return ['/c', 'start', 'Claude in Colins Dome', '/D', vault, 'cmd', '/k', 'claude', prompt];
}

function selfTest() {
  const f = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nd-setup-'));
  try {
    const mk = (...p) => fs.mkdirSync(path.join(tmp, ...p), { recursive: true });
    const wr = (rel, t = 'x') => fs.writeFileSync(path.join(tmp, ...rel.split('/')), t);
    mk('Projects', 'Central Information Network', 'Agents'); mk('Projects', 'Central Information Network', 'Automation'); mk('Projects', 'Demo');
    wr('CLAUDE.md'); wr('Projects/Central Information Network/Claude Home.md'); wr('Projects/Central Information Network/Automation/run-round.mjs');
    wr('Projects/Demo/package.json', '{}'); wr('Projects/Demo/TWEAKS.md', '**CURRENT ROUND: R1**');
    const ok = () => '1.0.0';
    let rows = checkSetup(tmp, ok);
    const row = (id) => rows.find((r) => r.id === id);
    for (const id of ['vault', 'claudemd', 'home', 'runround', 'node', 'claude']) if (!row(id) || !row(id).ok) f.push('expected ok: ' + id);
    const d = row('deps:Demo');
    if (!d || d.ok || d.fix !== 'npm-install') f.push('missing node_modules not flagged');
    mk('Projects', 'Demo', 'node_modules');
    rows = checkSetup(tmp, ok);
    if (!row('deps:Demo') || !row('deps:Demo').ok) f.push('node_modules present not ok');
    rows = checkSetup(tmp, () => { throw new Error('x'); });
    if (row('node').ok || row('claude').ok) f.push('failing tool reported ok');
    if (checkSetup(path.join(tmp, 'nope'), ok)[0].ok) f.push('missing vault reported ok');
  } catch (e) { f.push('selfTest error: ' + e.message); }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  if (BAD_PROMPT.test(CONFIG.STARTUP_PROMPT || '')) f.push('STARTUP_PROMPT has forbidden character');
  if (!CONFIG.STARTUP_PROMPT) f.push('STARTUP_PROMPT missing');
  try { openClaudeArgs('C:\\a"b'); f.push('quote in vault accepted'); } catch {}
  try { openClaudeArgs('C:\\v', 'a & b'); f.push('bad prompt accepted'); } catch {}
  return f;
}

module.exports = { checkSetup, openClaudeArgs, selfTest };
