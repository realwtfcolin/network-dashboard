'use strict';
// V1.3.0 (R7a): which page the window loads. Default: the old renderer.
// ND_UI=new and dist-ui/index.html present -> the new UI build; ND_UI=new with ND_UI_DEV=1 -> the Vite dev server.
const path = require('node:path');

const DEV_URL = 'http://localhost:5173';

/** @returns {{ kind: 'file' | 'url', target: string }} */
function pickUi(env, appDir, exists) {
  const oldUi = { kind: 'file', target: path.join(appDir, 'src', 'renderer', 'index.html') };
  if (!env || env.ND_UI !== 'new') return oldUi;
  if (env.ND_UI_DEV === '1') return { kind: 'url', target: DEV_URL };
  const built = path.join(appDir, 'dist-ui', 'index.html');
  return exists(built) ? { kind: 'file', target: built } : oldUi;
}

function selfTest() {
  const f = [];
  const dir = path.join('C:', 'app');
  const none = () => false, all = () => true;
  const old = path.join(dir, 'src', 'renderer', 'index.html');
  if (pickUi({}, dir, all).target !== old) f.push('default must load the old renderer');
  if (pickUi({ ND_UI: 'old' }, dir, all).target !== old) f.push('ND_UI other than new must load the old renderer');
  if (pickUi({ ND_UI: 'new' }, dir, none).target !== old) f.push('missing dist-ui must fall back to the old renderer');
  const n = pickUi({ ND_UI: 'new' }, dir, all);
  if (n.kind !== 'file' || n.target !== path.join(dir, 'dist-ui', 'index.html')) f.push('ND_UI=new must load dist-ui/index.html');
  const d = pickUi({ ND_UI: 'new', ND_UI_DEV: '1' }, dir, none);
  if (d.kind !== 'url' || d.target !== DEV_URL) f.push('ND_UI_DEV=1 must load the dev server');
  if (pickUi({ ND_UI_DEV: '1' }, dir, all).target !== old) f.push('ND_UI_DEV alone must not switch the UI');
  return f;
}

module.exports = { pickUi, DEV_URL, selfTest };
