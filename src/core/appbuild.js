'use strict';
// V1.5.76: "is there a newer build than the one this window loaded?" (pure helpers + two small file reads; no Electron).
//  uiBuildId(html)        the module script name Vite put in dist-ui/index.html, e.g. "index-BYr9rBUi.js": it changes with every `npm run ui:build` that changed the UI.
//  currentUiBuild(dir)    that id from the dist-ui folder on disk now ('' when it is not built).
//  mainSignature(root)    a signature of the files the MAIN process loaded at start (main.js, preload.js, src/*.js, src/core, src/services, src/ipc): when it differs from
//                         the one taken at launch, the app's own code changed and only a restart picks it up ("Restart to update").
const fs = require('fs');
const path = require('path');

const uiBuildId = (html) => { const m = /<script[^>]+type="module"[^>]+src="[^"]*?\/?(index-[A-Za-z0-9_-]+\.js)"/.exec(String(html || '')); return m ? m[1] : ''; };
function currentUiBuild(distDir) { try { return uiBuildId(fs.readFileSync(path.join(distDir, 'index.html'), 'utf8')); } catch { return ''; } }

function mainSignature(root) {
  let n = 0, newest = 0;
  const visit = (dir, re) => { try { for (const f of fs.readdirSync(dir)) if (re.test(f)) { const st = fs.statSync(path.join(dir, f)); if (st.isFile()) { n++; if (st.mtimeMs > newest) newest = st.mtimeMs; } } } catch { /* folder missing */ } };
  visit(root, /^(main|preload)\.js$/);
  for (const d of ['src', path.join('src', 'core'), path.join('src', 'services'), path.join('src', 'ipc'), path.join('src', 'providers')]) visit(path.join(root, d), /\.js$/);
  return `${n}:${Math.round(newest)}`;
}

function selfTest() {
  const f = [], os = require('os'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'appbuild-'));
  try {
    const html = '<script type="module" crossorigin src="./assets/index-BYr9rBUi.js"></script><link rel="stylesheet" href="./assets/index-B8zar3hk.css">';
    if (uiBuildId(html) !== 'index-BYr9rBUi.js') f.push('uiBuildId reads the module script name: ' + uiBuildId(html));
    if (uiBuildId('<html></html>') !== '' || uiBuildId('') !== '' || uiBuildId(null) !== '') f.push('no script = empty id (the dev server never reloads)');
    fs.mkdirSync(path.join(tmp, 'dist-ui')); fs.writeFileSync(path.join(tmp, 'dist-ui', 'index.html'), html);
    if (currentUiBuild(path.join(tmp, 'dist-ui')) !== 'index-BYr9rBUi.js' || currentUiBuild(path.join(tmp, 'nope')) !== '') f.push('currentUiBuild reads the folder, missing folder = empty');
    fs.mkdirSync(path.join(tmp, 'src', 'core'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'main.js'), '1'); fs.writeFileSync(path.join(tmp, 'src', 'main-x.js'), '1'); fs.writeFileSync(path.join(tmp, 'src', 'core', 'a.js'), '1');
    const a = mainSignature(tmp);
    if (mainSignature(tmp) !== a) f.push('a signature must be stable when nothing changed');
    const later = new Date(Date.now() + 5000); fs.utimesSync(path.join(tmp, 'src', 'main-x.js'), later, later);
    if (mainSignature(tmp) === a) f.push('a changed main-process file must change the signature');
    const b = mainSignature(tmp); fs.writeFileSync(path.join(tmp, 'src', 'new.js'), '1');
    if (mainSignature(tmp) === b) f.push('a new main-process file must change the signature');
    const c = mainSignature(tmp); fs.mkdirSync(path.join(tmp, 'src', 'ui')); fs.writeFileSync(path.join(tmp, 'src', 'ui', 'x.js'), '1');
    if (mainSignature(tmp) !== c) f.push('files under src/ui are the window code, not the main process: they must not ask for a restart');
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} }
  return f;
}

module.exports = { uiBuildId, currentUiBuild, mainSignature, selfTest };
