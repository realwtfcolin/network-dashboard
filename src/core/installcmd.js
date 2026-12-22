'use strict';
// The Install and Download buttons (Colin, 2026-12-21/22): the only shapes the dashboard runs, each on his click after showing exactly what happens.
//  npm [--prefix <folder>] install [--save-dev] <one package>[@x.y.z]   (run in the project folder, package install scripts off)
//  the same with several packages, each then an exact name@x.y.z
//  winget install --id <Publisher.Name> [--exact]                        (a system tool)
//  download <https url> <size B|KB|MB> to <folder in the project>        (one data file, at most 25 MB; never run or unpacked)
// Nothing here is added to what the Builder may run. Pure: src/main-install.js does the running.
const NPM = /^npm (?:--prefix ([A-Za-z0-9_-]{1,30}) )?(?:install|i)((?: (?:--save-dev|-D))?)((?: (?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(?:@\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?)?){1,12})((?: (?:--save-dev|-D))?)$/;
const EXACT = /.@\d+\.\d+\.\d+/;
const WINGET = /^winget install (?:--id )([A-Za-z0-9][A-Za-z0-9+_-]*(?:\.[A-Za-z0-9+_-]+){1,4})((?: (?:--exact|-e))?)$/;
const DOWNLOAD = /^download (https:\/\/[^\s`'"<>\\|]{1,500}) (\d{1,9}(?:\.\d{1,3})?) ?(B|KB|MB) to ([A-Za-z0-9._\/-]{1,120})$/;
const MAX_BYTES = 25 * 1024 * 1024;
// data files only: anything not on this list (programs, scripts, pages, installers) is refused
const TYPES = /\.(glb|gltf|obj|mtl|stl|fbx|bin|ktx2|hdr|exr|png|jpe?g|webp|gif|mp3|wav|ogg|flac|mp4|webm|ttf|otf|woff2?|json|csv|txt|md|pdf|zip)$/i;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

const httpsUrl = (url, base) => { try { const u = new URL(url, base); return u.protocol === 'https:' && !u.username && !u.password ? u : null; } catch { return null; } };
/** Where a redirect leads, or null when it leaves https. */
const nextUrl = (from, location) => { const u = location ? httpsUrl(location, from) : null; return u ? u.href : null; };

function download(c) {
  const m = DOWNLOAD.exec(c);
  if (!m) return null;
  const [, url, num, unit, to] = m, u = httpsUrl(url), bytes = Math.floor(Number(num) * { B: 1, KB: 1024, MB: 1024 * 1024 }[unit]);
  const folder = to.replace(/\/$/, ''), parts = folder.split('/');
  if (!u || !(bytes > 0 && bytes <= MAX_BYTES) || parts.some((s) => !/^[A-Za-z0-9_]/.test(s) || s.endsWith('.') || RESERVED.test(s) || /^node_modules$/i.test(s))) return null;
  let name = '';
  try { name = decodeURIComponent(u.pathname.split('/').pop()); } catch { return null; }
  if (!/^[A-Za-z0-9_][A-Za-z0-9._ ()-]{0,100}$/.test(name) || !TYPES.test(name) || RESERVED.test(name)) return null;
  return { ok: true, command: c, kind: 'download', where: 'project', url: u.href, size: `${num} ${unit}`, bytes, folder, name, show: `download ${url} ${num} ${unit} to ${folder}` };
}
/** Why the fetched bytes are not saved ('' = fine): a program or script under a data file name. */
function bodyProblem(buf) {
  const head = buf.subarray(0, 4).toString('hex');
  if (head.startsWith('4d5a') || head === '7f454c46' || head.startsWith('2321') || /^(cafebabe|feedfac[ef]|c[ef]faedfe)$/.test(head)) return 'The file is a program or a script. Nothing was saved.';
  return '';
}
/** { dir, file } for a download, or { error }: inside the project (links followed) and never over an existing file. */
function target(projectDir, found, fs = require('fs')) {
  const path = require('path'), root = path.resolve(projectDir), dir = path.resolve(root, found.folder), file = path.join(dir, found.name);
  const inside = (base, p) => { const r = path.relative(base, p); return !r.startsWith('..') && !path.isAbsolute(r); };
  let there = dir;
  while (!fs.existsSync(there) && path.dirname(there) !== there) there = path.dirname(there);
  if (!inside(root, file) || !inside(fs.realpathSync(root), fs.realpathSync(there))) return { error: 'The target folder is outside the project.' };
  if (fs.existsSync(file)) return { error: `${found.folder}/${found.name} already exists. Nothing is overwritten.` };
  return { dir, file };
}

/** { ok, command (as written), show (exactly what runs), file, args, where: 'project' | 'vault' }; a download has url, size, folder, name */
function parse(command) {
  const c = String(command == null ? '' : command).trim().replace(/\s+/g, ' ');
  let m = NPM.exec(c);
  if (m && !(m[2] && m[4])) {
    const packages = m[3].trim().split(' '), names = new Set(packages.map((x) => x.replace(/(.)@.*$/, '$1')));
    if (names.size === packages.length && (packages.length === 1 || packages.every((x) => EXACT.test(x)))) {
      const args = [...(m[1] ? ['--prefix', m[1]] : []), 'install', ...(m[2] || m[4] ? ['--save-dev'] : []), '--ignore-scripts', ...packages];
      return { ok: true, command: c, kind: 'npm', file: 'npm', args, packages, where: 'project', show: `npm ${args.join(' ')}` };
    }
  }
  m = WINGET.exec(c);
  if (m) {
    const args = ['install', '--id', m[1], '--exact', '--source', 'winget', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity'];
    return { ok: true, command: c, kind: 'winget', file: 'winget', args, where: 'vault', show: `winget ${args.join(' ')}` };
  }
  return download(c) || { ok: false, command: c };
}
/** Every install or download command written in backticks in a text, each once. */
const findIn = (text) => [...new Map([...String(text || '').matchAll(/`([^`]{2,700})`/g)].map((m) => parse(m[1])).filter((p) => p.ok).map((p) => [p.command, p])).values()];
/** The block says something is missing but names no command: the Debugger is asked for it. */
const needsInstall = (text) => /\bnot (?:yet )?installed\b|\bmissing (?:dependency|package|tool)\b|\bneeds? [\w@./-]+ (?:to be )?installed\b|\b(?:install|npm i) (?:is |was )?(?:a Colin ask|denied)\b/i.test(String(text || ''));
const ASK = 'Do not install anything yourself. Add one line under ## Open in Handoffs.md, `from Debugger | to Colin`, whose title is `Parked item needs you (<round>)` and that names the exact install command in backticks, `npm --prefix <folder> install --save-dev <name>@<version>` or `winget install --id <Publisher.Name> --exact`, so the dashboard shows an Install button; several packages go in that one command, each as `<name>@<version>`. For a file, name `download <https url> <size> to <folder in the project>` (size as B, KB or MB, rounded up) and the dashboard shows a Download button. Never ask for either in chat.';

function selfTest() {
  const f = [];
  const a = parse('npm --prefix app install --save-dev axe-core@4.14.1');
  if (!a.ok || a.show !== 'npm --prefix app install --save-dev --ignore-scripts axe-core@4.14.1' || !parse('npm install -D @axe-core/playwright').ok || !parse('winget install --id GitHub.cli --exact').ok) f.push('the two install shapes');
  for (const bad of ['npm install', 'npm install a b', 'npm install -g x', 'npm install ../x', 'npm install https://x.y/z.tgz', 'npm install git+ssh://h/r', 'npm --prefix ../.. install x', 'npm install x && del y',
    'winget install gh', 'winget install --id GitHub.cli --override /x', 'pip install x', 'npm publish', 'winget uninstall --id GitHub.cli']) if (parse(bad).ok) f.push('must refuse ' + bad);
  const many = parse('npm --prefix app install a@1.0.0 @b/c@2.3.4');
  if (!many.ok || many.packages.length !== 2 || many.show !== 'npm --prefix app install --ignore-scripts a@1.0.0 @b/c@2.3.4') f.push('several exact packages in one command');
  for (const bad of ['npm install a@1.0.0 b', 'npm install a@1.0.0 a@2.0.0', 'npm install a@1.0.0 -g']) if (parse(bad).ok) f.push('must refuse ' + bad);
  const d = parse('download https://x.y/m/model.glb 1.4 MB to assets/models');
  if (!d.ok || d.name !== 'model.glb' || d.folder !== 'assets/models' || d.bytes !== Math.floor(1.4 * 1024 * 1024) || findIn(`get \`${d.show}\``).length !== 1) f.push('the download shape');
  for (const bad of ['http://x.y/a.glb 1 MB to assets', 'https://u:p@x.y/a.glb 1 MB to assets', 'https://x.y/a.exe 1 MB to assets', 'https://x.y/a.ps1 1 KB to assets', 'https://x.y/a.glb 26 MB to assets', 'https://x.y/a.glb 1 MB to ../out',
    'https://x.y/a.glb 1 MB to assets/../..', 'https://x.y/a.glb 1 MB to /etc', 'https://x.y/a.glb 1 MB to .claude', 'https://x.y/%2E%2E%2Fa.glb 1 MB to assets', 'https://x.y/ 1 MB to assets']) if (parse('download ' + bad).ok) f.push('must refuse download ' + bad);
  if (nextUrl('https://x.y/a', 'http://x.y/b') !== null || nextUrl('https://x.y/a', '/b') !== 'https://x.y/b') f.push('redirects stay https');
  if (!bodyProblem(Buffer.from('MZ..')) || !bodyProblem(Buffer.from('#!/bin/sh')) || bodyProblem(Buffer.from('glTF'))) f.push('programs and scripts are not saved');
  if (d.ok) {
    const path = require('path'), root = path.resolve('p'), saved = path.join(root, 'assets', 'models', 'model.glb'), linked = path.join(root, 'assets');
    const fake = (has, real = (x) => x) => ({ existsSync: (x) => has.includes(x), realpathSync: real });
    if (target(root, d, fake([root])).file !== saved) f.push('target inside the project');
    if (!target(root, d, fake([root, saved])).error) f.push('never overwrites');
    if (!target(root, d, fake([root, linked], (x) => (x === linked ? path.resolve('elsewhere') : x))).error) f.push('a linked folder outside the project is refused');
  }
  if (findIn('run `npm run build` then `npm install axe-core` and `npm install axe-core`').length !== 1) f.push('findIn keeps installs only, once');
  if (!needsInstall('needs axe-core, which is not installed') || needsInstall('the build failed')) f.push('needsInstall');
  return f;
}
module.exports = { parse, nextUrl, bodyProblem, target, MAX_BYTES, findIn, needsInstall, selfTest, ASK };
