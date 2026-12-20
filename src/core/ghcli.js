'use strict';
// V1.5.56: find the GitHub CLI (`gh`) and report its state. Fixed argument lists, no shell, no token ever read or returned.
const fs = require('fs');
const path = require('path');

const INSTALL = 'winget install --id GitHub.cli';
const LOGIN = 'gh auth login';

// PATH first (plain "gh"), then the standard install folders, so a fresh install works without a restart.
function candidates(env = process.env) {
  const list = ['gh'];
  if (env.ProgramFiles) list.push(path.join(env.ProgramFiles, 'GitHub CLI', 'gh.exe'));
  if (env.LOCALAPPDATA) list.push(path.join(env.LOCALAPPDATA, 'Programs', 'GitHub CLI', 'gh.exe'));
  return list;
}
const parseVersion = (t) => { const m = /gh version (\d+\.\d+\.\d+)/.exec(String(t || '')); return m ? m[1] : ''; };
const parseAccount = (t) => { const m = /Logged in to \S+ (?:account|as) ([A-Za-z0-9][A-Za-z0-9-]{0,38})/.exec(String(t || '')); return m ? m[1] : ''; };

// Pure: sample outputs -> state object (never holds raw output).
function toState(ver, auth) {
  if (!ver || !ver.ok) return { state: 'not-installed', version: '', account: '', hint: `Install with: ${INSTALL} then reopen this pop-up.` };
  const version = parseVersion(ver.all);
  if (!auth || !auth.ok) return { state: 'not-signed-in', version, account: '', hint: `Run this yourself in a terminal: ${LOGIN}` };
  return { state: 'ready', version, account: parseAccount(auth.all), hint: '' };
}

// run(cmd, args, cwd, timeout) -> Promise<{ ok, all }>. Returns { exe, ...state }.
async function detect(run, cwd, env) {
  for (const exe of candidates(env)) {
    if (exe !== 'gh' && !fs.existsSync(exe)) continue;
    const ver = await run(exe, ['--version'], cwd, 8000);
    if (!ver.ok) continue;
    const auth = await run(exe, ['auth', 'status'], cwd, 15000);
    return { exe, ...toState(ver, auth) };
  }
  return { exe: '', ...toState({ ok: false }, null) };
}

function selfTest() {
  const f = [];
  const ok = (all) => ({ ok: true, all });
  const a = toState(ok('gh version 2.108.0 (2026-01-01)'), ok('github.com\n  ✓ Logged in to github.com account realwtfcolin (keyring)\n  - Token: gho_************'));
  if (a.state !== 'ready' || a.account !== 'realwtfcolin' || a.version !== '2.108.0') f.push('ready state');
  if (JSON.stringify(a).includes('gho_')) f.push('token leaked into state');
  if (toState(ok('gh version 2.1.0'), { ok: false, all: 'You are not logged in' }).state !== 'not-signed-in') f.push('not-signed-in state');
  if (toState({ ok: false }, null).state !== 'not-installed') f.push('not-installed state');
  if (!/winget install/.test(toState({ ok: false }, null).hint)) f.push('install hint');
  const c = candidates({ ProgramFiles: 'C:\\P', LOCALAPPDATA: 'C:\\L' });
  if (c[0] !== 'gh' || c.length !== 3) f.push('candidates');
  return f;
}

module.exports = { candidates, toState, detect, parseVersion, parseAccount, selfTest, INSTALL, LOGIN };
