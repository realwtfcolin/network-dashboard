'use strict';
// Agent provider: OpenAI Codex CLI. SEAM ONLY: nothing in the dashboard starts Codex yet (see
// notes/Codex Integration Plan.md). Plain Node, no Electron.
//
// Hard rule: when Codex is not installed, not signed in, or not switched on, the dashboard behaves exactly as before.
// So this module never starts a process, never throws, never reads the contents of a credential file, and reports
// one quiet status ("Codex: not connected"). `capabilities` are all false until a later phase implements a runner.
const path = require('path');
const D = require('./detect');

// Where the Codex CLI keeps its state: $CODEX_HOME, else ~/.codex (same on Windows, macOS and Linux).
const codexHome = (env = process.env) => (env && env.CODEX_HOME && String(env.CODEX_HOME).trim()) || path.join(D.homeDir(env), '.codex');

const provider = {
  id: 'codex',
  label: 'Codex',
  vendor: 'OpenAI',
  builtIn: false,                      // off unless Colin switches it on in settings (providers.codex.enabled)
  models: [],                          // filled in when the runner exists (Codex model ids are passed through, not listed here)
  efforts: ['low', 'medium', 'high'],
  capabilities: { round: false, task: false, delegate: false, resume: false },   // nothing can be started yet
  // installed: a `codex` launcher is on PATH. signedIn: a saved login file exists or an API key variable is set
  // (existence only; the file is never opened). enabled comes from settings and is passed in by the registry.
  detect(env = process.env, platform = process.platform, has = D.exists, enabled = false) {
    let cli = '', signedIn = false;
    try {
      cli = D.findOnPath('codex', env, platform, has);
      signedIn = has(path.join(codexHome(env), 'auth.json')) || !!(env && (env.CODEX_API_KEY || env.OPENAI_API_KEY));
    } catch { /* detection must never fail the app */ }
    const installed = !!cli;
    const state = !installed ? 'not-installed' : !signedIn ? 'not-signed-in' : !enabled ? 'detected' : 'enabled-no-runner';
    return { id: 'codex', installed, cliPath: cli, signedIn, enabled: !!enabled, state };
  },
  // The only Codex text the UI shows. "Connected" is never claimed while no runner exists.
  statusText(d) {
    if (!d || d.state === 'not-installed' || d.state === 'not-signed-in') return 'Codex: not connected';
    if (d.state === 'detected') return 'Codex: not connected (found on this PC, switched off)';
    return 'Codex: found and switched on, but the dashboard cannot use it yet';
  },
  // Why, in plain words (tooltip / settings line).
  detailText(d) {
    if (!d || d.state === 'not-installed') return 'The codex command was not found on PATH. Everything runs on Claude Code as before.';
    if (d.state === 'not-signed-in') return 'Codex is installed but not signed in (run "codex login" in a terminal). Everything runs on Claude Code as before.';
    if (d.state === 'detected') return 'Codex is installed and signed in. It stays unused until it is switched on and the Codex runner is built.';
    return 'Switched on, but the Codex runner is a later phase (see the Codex Integration Plan note). Everything still runs on Claude Code.';
  },
};

function selfTest() {
  const f = [];
  const env = { PATH: 'C:\\npm', USERPROFILE: 'C:\\Users\\x' };
  const none = provider.detect(env, 'win32', () => false);
  if (none.state !== 'not-installed' || provider.statusText(none) !== 'Codex: not connected') f.push('missing codex must read "Codex: not connected"');
  const cliOnly = provider.detect(env, 'win32', (p) => p === 'C:\\npm\\codex.cmd');
  if (cliOnly.state !== 'not-signed-in' || provider.statusText(cliOnly) !== 'Codex: not connected') f.push('codex without login');
  const both = (p) => p === 'C:\\npm\\codex.cmd' || p === path.join('C:\\Users\\x', '.codex', 'auth.json');
  if (provider.detect(env, 'win32', both).state !== 'detected') f.push('installed + signed in must be "detected"');
  if (provider.detect(env, 'win32', both, true).state !== 'enabled-no-runner') f.push('enabled state');
  if (/^Codex: connected/.test(provider.statusText(provider.detect(env, 'win32', both, true)))) f.push('must never claim connected without a runner');
  if (provider.detect({ PATH: 'C:\\npm', USERPROFILE: 'C:\\Users\\x', CODEX_API_KEY: 'k' }, 'win32', (p) => p === 'C:\\npm\\codex.cmd').signedIn !== true) f.push('API key variable counts as signed in');
  if (codexHome({ CODEX_HOME: 'D:\\ch' }) !== 'D:\\ch') f.push('CODEX_HOME not honoured');
  try { if (provider.detect(null, 'win32', () => { throw new Error('x'); }).state !== 'not-installed') f.push('throwing check'); } catch { f.push('detect threw'); }
  if (Object.values(provider.capabilities).some(Boolean)) f.push('codex must not advertise a capability before its runner exists');
  return f;
}

module.exports = { provider, codexHome, selfTest };
