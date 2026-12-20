'use strict';
// V1.5.21: pure helpers for "Connect GitHub" on a project card (no Electron, no shell strings, never a push, never a token).
const REPO_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const REPO_URL = /^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}(\.git)?$/;

const validRepoName = (n) => typeof n === 'string' && REPO_NAME.test(n) && !n.includes('..') && !/\.git$/i.test(n);
const validRepoUrl = (u) => typeof u === 'string' && REPO_URL.test(u) && !u.includes('..');
// Folder name -> a name the filter accepts (spaces to dashes, other marks dropped).
const suggestName = (folder) => String(folder || '').trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9._-]/g, '').replace(/^[^A-Za-z0-9]+/, '').slice(0, 100);

// Fixed argument list for `gh repo create`; never `--push`, never a shell string.
function createArgs(name, isPublic) {
  if (!validRepoName(name)) throw new Error('That repository name is not allowed. Use letters, numbers, dots, dashes and underscores.');
  return ['repo', 'create', name, isPublic ? '--public' : '--private', '--source', '.', '--remote', 'origin'];
}
const addRemoteArgs = (url) => { if (!validRepoUrl(url)) throw new Error('Use a link like https://github.com/<user>/<repo>'); return ['remote', 'add', 'origin', url]; };

// State of the row: 'no-repo' (not a git folder), 'no-remote' (repo, nothing connected), 'connected'.
const rowState = (isRepo, hasRemote) => (hasRemote ? 'connected' : isRepo ? 'no-remote' : 'no-repo');

function selfTest() {
  const f = [];
  for (const u of ['https://github.com/user/repo', 'https://github.com/user/repo.git', 'https://github.com/a-b/c_d.e']) if (!validRepoUrl(u)) f.push(`url should pass: ${u}`);
  for (const u of ['http://github.com/u/r', 'https://gitlab.com/u/r', 'https://github.com/u/r"', "https://github.com/u/r'", 'https://github.com/u/r x', 'https://github.com/../r', 'https://github.com/u/..', 'https://github.com/u/r/extra', 'git@github.com:u/r.git', '', null])
    if (validRepoUrl(u)) f.push(`url should fail: ${u}`);
  for (const n of ['my-repo', 'a', 'Net.Dash_1']) if (!validRepoName(n)) f.push(`name should pass: ${n}`);
  for (const n of ['', 'a b', '-x', '.x', 'a..b', 'a"b', 'a;b', 'x.git', null, 'a'.repeat(101)]) if (validRepoName(n)) f.push(`name should fail: ${n}`);
  if (suggestName('Network Dashboard') !== 'Network-Dashboard') f.push('suggestName');
  for (const pub of [true, false]) { const a = createArgs('x', pub); if (a.some((s) => /push/i.test(s)) || a.length !== 8 || a[0] !== 'repo') f.push('gh args wrong'); }
  try { createArgs('a b', false); f.push('createArgs accepted a bad name'); } catch { /* expected */ }
  try { addRemoteArgs('https://evil.com/u/r'); f.push('addRemoteArgs accepted another host'); } catch { /* expected */ }
  if (rowState(false, false) !== 'no-repo' || rowState(true, false) !== 'no-remote' || rowState(true, true) !== 'connected') f.push('rowState');
  return f;
}

module.exports = { validRepoName, validRepoUrl, suggestName, createArgs, addRemoteArgs, rowState, selfTest };
