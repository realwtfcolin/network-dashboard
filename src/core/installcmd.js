'use strict';
// The Install button (Colin, 2026-12-21): the only two install shapes the dashboard runs, each on his click after showing the exact command.
//  npm [--prefix <folder>] install [--save-dev] <one package>[@x.y.z]   (run in the project folder, package install scripts off)
//  winget install --id <Publisher.Name> [--exact]                        (a system tool)
// Nothing here is added to what the Builder may run. Pure: src/main-install.js does the running.
const NPM = /^npm (?:--prefix ([A-Za-z0-9_-]{1,30}) )?(?:install|i)((?: (?:--save-dev|-D))?) ((?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*)(?:@(\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?))?((?: (?:--save-dev|-D))?)$/;
const WINGET = /^winget install (?:--id )([A-Za-z0-9][A-Za-z0-9+_-]*(?:\.[A-Za-z0-9+_-]+){1,4})((?: (?:--exact|-e))?)$/;

/** { ok, command (as written), show (exactly what runs), file, args, where: 'project' | 'vault' } */
function parse(command) {
  const c = String(command == null ? '' : command).trim().replace(/\s+/g, ' ');
  let m = NPM.exec(c);
  if (m && !(m[2] && m[5])) {
    const args = [...(m[1] ? ['--prefix', m[1]] : []), 'install', ...(m[2] || m[5] ? ['--save-dev'] : []), '--ignore-scripts', m[4] ? `${m[3]}@${m[4]}` : m[3]];
    return { ok: true, command: c, kind: 'npm', file: 'npm', args, where: 'project', show: `npm ${args.join(' ')}` };
  }
  m = WINGET.exec(c);
  if (m) {
    const args = ['install', '--id', m[1], '--exact', '--source', 'winget', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity'];
    return { ok: true, command: c, kind: 'winget', file: 'winget', args, where: 'vault', show: `winget ${args.join(' ')}` };
  }
  return { ok: false, command: c };
}
/** Every install command written in backticks in a text, each once. */
const findIn = (text) => [...new Map([...String(text || '').matchAll(/`([^`]{2,170})`/g)].map((m) => parse(m[1])).filter((p) => p.ok).map((p) => [p.command, p])).values()];
/** The block says something is missing but names no command: the Debugger is asked for it. */
const needsInstall = (text) => /\bnot (?:yet )?installed\b|\bmissing (?:dependency|package|tool)\b|\bneeds? [\w@./-]+ (?:to be )?installed\b|\b(?:install|npm i) (?:is |was )?(?:a Colin ask|denied)\b/i.test(String(text || ''));
const ASK = 'Do not install anything yourself. Add one line under ## Open in Handoffs.md, `from Debugger | to Colin`, whose title is `Parked item needs you (<round>)` and that names the exact install command in backticks, `npm --prefix <folder> install --save-dev <name>@<version>` or `winget install --id <Publisher.Name> --exact`, so the dashboard shows an Install button.';

function selfTest() {
  const f = [];
  const a = parse('npm --prefix app install --save-dev axe-core@4.14.1');
  if (!a.ok || a.show !== 'npm --prefix app install --save-dev --ignore-scripts axe-core@4.14.1' || !parse('npm install -D @axe-core/playwright').ok || !parse('winget install --id GitHub.cli --exact').ok) f.push('the two install shapes');
  for (const bad of ['npm install', 'npm install a b', 'npm install -g x', 'npm install ../x', 'npm install https://x.y/z.tgz', 'npm install git+ssh://h/r', 'npm --prefix ../.. install x', 'npm install x && del y',
    'winget install gh', 'winget install --id GitHub.cli --override /x', 'pip install x', 'npm publish', 'winget uninstall --id GitHub.cli']) if (parse(bad).ok) f.push('must refuse ' + bad);
  if (findIn('run `npm run build` then `npm install axe-core` and `npm install axe-core`').length !== 1) f.push('findIn keeps installs only, once');
  if (!needsInstall('needs axe-core, which is not installed') || needsInstall('the build failed')) f.push('needsInstall');
  return f;
}
module.exports = { parse, findIn, needsInstall, selfTest, ASK };
