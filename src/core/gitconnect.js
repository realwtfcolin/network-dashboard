'use strict';
// V1.5.21: pure helpers for "Connect GitHub" on a project card (no Electron, no shell strings, never a push, never a token).
const REPO_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const REPO_URL = /^https:\/\/github\.com\/[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}(\.git)?$/;

const validRepoName = (n) => typeof n === 'string' && REPO_NAME.test(n) && !n.includes('..') && !/\.git$/i.test(n);
const validRepoUrl = (u) => typeof u === 'string' && REPO_URL.test(u) && !u.includes('..');
// Folder name -> a name the filter accepts (spaces to dashes, other marks dropped).
const suggestName = (folder) => String(folder || '').trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9._-]/g, '').replace(/^[^A-Za-z0-9]+/, '').slice(0, 100);

// Fixed argument list for `gh repo create`; never a shell string, never --force, never a token, never a push.
// opts: { source (folder, default '.'), description (one line) }. The dashboard only creates the repository and adds origin; pushing is a separate step.
const validDescription = (d) => d === undefined || d === null || d === '' || (typeof d === 'string' && d.length <= 200 && !/[\r\n\0]/.test(d));
function createArgs(name, isPublic, opts = {}) {
  if (!validRepoName(name)) throw new Error('That repository name is not allowed. Use letters, numbers, dots, dashes and underscores.');
  if (!validDescription(opts.description)) throw new Error('The description must be one line of at most 200 characters.');
  const a = ['repo', 'create', name, isPublic ? '--public' : '--private', '--source', opts.source || '.', '--remote', 'origin'];
  if (opts.description) a.push('--description', opts.description);
  return a;
}
// A starter .gitignore, written only when the folder has none.
const GITIGNORE = ['node_modules/', 'dist/', 'dist-ui/', '.env', '*.log'];
// Plain-text lines of the confirm pop-up (also checked by selfTest). setup = { init, gitignore } says what will be set up first.
const confirmText = (owner, name, isPublic, description, folder, setup) => {
  const s = setup || {}, l = [`Repository: ${owner}/${name}`, `Visibility: ${isPublic ? 'Public (anyone can read it)' : 'Private'}`, `Description: ${description || '(none)'}`, `Folder: ${folder}`];
  if (s.init) l.push("This folder isn't a git repository yet, so it will be set up first (git init, main branch).");
  if (s.gitignore) l.push(`A .gitignore will be added first: ${GITIGNORE.join(', ')}.`);
  l.push('Nothing is committed or pushed. Pushing stays a separate step.');
  return l;
};
// Raw git or gh output -> a plain sentence with what to do next (never a command to copy).
function plainError(text) {
  const s = String(text || '');
  if (/not a git repository/i.test(s)) return "This folder isn't a git repository yet. Press Create new repository again and it will be set up first.";
  if (/name already exists|already exists on|Name already exists/i.test(s)) return 'A repository with that name already exists on your GitHub account. Pick another name and try again.';
  if (/auth|login|credentials|401|403|not logged/i.test(s)) return 'GitHub did not accept the sign-in. Sign in with the GitHub CLI again, then press Check again.';
  if (/timed? ?out|network|resolve host|could not resolve|connection/i.test(s)) return 'GitHub could not be reached. Check your internet connection and try again.';
  if (/permission|denied|read-only/i.test(s)) return 'The folder could not be changed (permission denied). Close any program using it and try again.';
  return 'GitHub could not create the repository. Try again; if it keeps happening, use the manual way (create an empty repository on github.com and paste its link).';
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
  for (const pub of [true, false]) {
    const a = createArgs('x', pub, { source: 'C:\\p', description: 'd', push: true });
    if (a.includes('--force') || a.includes('--push') || a.some((s) => /token|gh[opsu]_/i.test(s)) || a[3] !== (pub ? '--public' : '--private') || a[0] !== 'repo') f.push('gh args wrong');
  }
  if (createArgs('x', false).length !== 8) f.push('default args');
  try { createArgs('x', false, { description: 'a\nb' }); f.push('createArgs accepted a multi-line description'); } catch { /* expected */ }
  const ct = confirmText('me', 'repo', false, '', 'C:\\p', { init: true, gitignore: true }).join('\n');
  if (!/me\/repo/.test(ct) || !/Private/.test(ct) || !/isn't a git repository yet/.test(ct) || !/\.gitignore will be added/.test(ct) || !/Nothing is committed or pushed/.test(ct)) f.push('confirmText');
  if (/set up first/.test(confirmText('me', 'repo', true, '', 'C:\\p', { init: false, gitignore: false }).join('\n'))) f.push('confirmText shows the setup line for a repo');
  for (const raw of ['fatal: not a git repository', 'Name already exists on this account', 'HTTP 401', 'could not resolve host', 'zzz']) { const p = plainError(raw); if (!p || /\bgit init\b|gh auth|--/.test(p)) f.push('plainError: ' + raw); }
  try { createArgs('a b', false); f.push('createArgs accepted a bad name'); } catch { /* expected */ }
  try { addRemoteArgs('https://evil.com/u/r'); f.push('addRemoteArgs accepted another host'); } catch { /* expected */ }
  if (rowState(false, false) !== 'no-repo' || rowState(true, false) !== 'no-remote' || rowState(true, true) !== 'connected') f.push('rowState');
  return f;
}

module.exports = { GITIGNORE, plainError, validDescription, confirmText, validRepoName, validRepoUrl, suggestName, createArgs, addRemoteArgs, rowState, selfTest };
