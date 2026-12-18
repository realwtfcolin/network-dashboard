'use strict';
// Agent provider: Claude Code (the engine every run uses today). Plain Node, no Electron.
// The dashboard does not call `claude` itself: runs are started by the Automation scripts (run-round.mjs for a
// project round, run-task.mjs for one General task), which call `claude -p`. This module only DESCRIBES the provider
// so the rest of the app can ask "who can run this, on which models" without hard-coding Claude everywhere.
const path = require('path');
const D = require('./detect');

const provider = {
  id: 'claude',
  label: 'Claude Code',
  vendor: 'Anthropic',
  builtIn: true,                       // always enabled; cannot be switched off
  models: ['haiku', 'sonnet', 'opus'], // the names runner.js and the run scripts accept today
  efforts: ['low', 'medium', 'high'],
  // What the dashboard can start with this provider, and with which fixed Automation script.
  capabilities: { round: 'run-round.mjs', task: 'run-task.mjs', delegate: true, resume: false },
  // Cheap check (no process is started): is the CLI on PATH and has it been signed in at least once?
  detect(env = process.env, platform = process.platform, has = D.exists) {
    const cli = D.findOnPath('claude', env, platform, has);
    const home = path.join(D.homeDir(env), '.claude');
    const signedIn = has(path.join(home, '.credentials.json')) || has(path.join(D.homeDir(env), '.claude.json')) || !!(env && env.ANTHROPIC_API_KEY);
    return { id: 'claude', installed: !!cli, cliPath: cli, signedIn, state: cli ? 'ready' : 'not-installed' };
  },
  // One quiet line for the status row.
  statusText(d) { return d && d.installed ? 'Claude Code: ready' : 'Claude Code: not found on PATH'; },
};

function selfTest() {
  const f = [];
  const d = provider.detect({ PATH: '/bin', HOME: '/h' }, 'linux', (p) => p === '/bin/claude');
  if (!d.installed || d.state !== 'ready') f.push('claude on PATH not detected');
  if (provider.detect({ PATH: '/bin', HOME: '/h' }, 'linux', () => false).state !== 'not-installed') f.push('missing claude reported ready');
  if (!provider.capabilities.task || !provider.capabilities.round) f.push('claude must be able to run rounds and tasks');
  return f;
}

module.exports = { provider, selfTest };
