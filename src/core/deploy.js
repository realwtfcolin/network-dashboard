'use strict';
// Deploy settings from a project hub note, and the Deploy Log. Plain Node, no Electron.
const fs = require('fs');
const path = require('path');

// The only deploy command the app will ever run (fixed, no user text).
const WHITELIST = ['npx netlify deploy --prod --dir=dist'];

// Hub lines "Deploy: <command>" and "Deploy folder: dist" -> { command, dir } or null (anything off the whitelist is rejected).
function parseDeploy(hubText) {
  const t = String(hubText || '').replace(/\r\n/g, '\n');
  const c = t.match(/^\s*(?:[-*]\s*)?Deploy:\s*`?(.+?)`?\s*$/mi);
  if (!c) return null;
  const command = c[1].trim().replace(/\s+/g, ' ');
  if (!WHITELIST.includes(command)) return null;
  const d = t.match(/^\s*(?:[-*]\s*)?Deploy folder:\s*`?(.+?)`?\s*$/mi);
  const dir = d ? d[1].trim() : 'dist';
  if (dir !== 'dist') return null;
  return { command, dir };
}

// "- YYYY-MM-DD HH:MM | version | rounds | result" lines, newest first as written.
function parseDeployLog(text) {
  const out = [];
  for (const l of String(text || '').replace(/\r\n/g, '\n').split('\n')) {
    const m = l.match(/^-\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*(.*)$/);
    if (m) out.push({ stamp: m[1], version: m[2], rounds: m[3], result: m[4] });
  }
  return out;
}

// Report file names "Round Report YYYY-MM-DD HHMM.md" newer than lastStamp ("YYYY-MM-DD HH:MM"); no lastStamp = all of them.
function roundsSince(names, lastStamp) {
  let n = 0;
  for (const f of names || []) {
    const m = String(f).match(/(\d{4}-\d{2}-\d{2}) (\d{2})(\d{2})/);
    if (!m) continue;
    if (!lastStamp || `${m[1]} ${m[2]}:${m[3]}` > lastStamp) n++;
  }
  return n;
}

// -> { command, dir, lastDeployed, roundsSince } or null when the hub has no (valid) Deploy line.
function loadDeploy(projectDir, projectName) {
  try {
    const hub = fs.readFileSync(path.join(projectDir, 'notes', projectName + '.md'), 'utf8');
    const d = parseDeploy(hub);
    if (!d) return null;
    let log = '';
    try { log = fs.readFileSync(path.join(projectDir, 'notes', 'Deploy Log.md'), 'utf8'); } catch {}
    const ok = parseDeployLog(log).find((e) => /^OK/i.test(e.result));
    let names = [];
    try { names = fs.readdirSync(path.join(projectDir, 'notes', 'Reports')); } catch {}
    const lastDeployed = ok ? ok.stamp : null;
    return { ...d, lastDeployed, roundsSince: roundsSince(names, lastDeployed) };
  } catch { return null; }
}

function selfTest() {
  const f = [];
  const a = parseDeploy('# Hub\nDeploy: npx netlify deploy --prod --dir=dist\nDeploy folder: dist\n');
  if (!a || a.command !== WHITELIST[0] || a.dir !== 'dist') f.push('good hub not parsed');
  if (!parseDeploy('Deploy: `npx netlify deploy --prod --dir=dist`\r\n')) f.push('backticks/CRLF not parsed');
  if (parseDeploy('Deploy: rm -rf /')) f.push('accepted a command off the whitelist');
  if (parseDeploy('Deploy: npx netlify deploy --prod --dir=dist & calc')) f.push('accepted a command with extras');
  if (parseDeploy('Deploy: npx netlify deploy --prod --dir=dist\nDeploy folder: ..')) f.push('accepted a folder other than dist');
  if (parseDeploy('no deploy line here') || parseDeploy('')) f.push('accepted a hub with no Deploy line');
  const log = parseDeployLog('---\ntitle: x\n---\n- 2026-12-16 10:00 | v1 | 5 | OK\n- 2026-12-10 09:00 | v0 | 2 | FAILED: build\nrandom');
  if (log.length !== 2 || log[0].stamp !== '2026-12-16 10:00' || log[1].result !== 'FAILED: build') f.push('deploy log parse wrong');
  const names = ['Round Report 2026-12-15 0900.md', 'Round Report 2026-12-16 1100.md', 'Round Report 2026-12-17 0100.md', 'junk.md'];
  if (roundsSince(names, '2026-12-16 10:00') !== 2) f.push('roundsSince wrong');
  if (roundsSince(names, null) !== 3) f.push('roundsSince without a deploy wrong');
  if (roundsSince([], '2026-12-16 10:00') !== 0) f.push('roundsSince empty wrong');
  return f;
}

module.exports = { WHITELIST, parseDeploy, parseDeployLog, roundsSince, loadDeploy, selfTest };
