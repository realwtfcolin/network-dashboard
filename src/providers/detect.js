'use strict';
// Shared, SAFE detection helpers for agent providers. Plain Node, no Electron.
// Rule: detection never starts a process and never reads a credential's contents. It only looks at file names on
// PATH and checks whether well-known files exist, so it costs a few stat calls and cannot hang or pop a window.
const fs = require('fs');
const os = require('os');
const path = require('path');

const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

// First match of `name` on PATH (Windows: also name.cmd / .exe / .bat / .ps1). Returns the full path or ''.
function findOnPath(name, env = process.env, platform = process.platform, has = exists) {
  if (!/^[\w.-]+$/.test(String(name || ''))) return '';
  const win = platform === 'win32';
  const dirs = String((env && (env.PATH || env.Path || env.path)) || '').split(win ? ';' : ':').map((d) => d.trim().replace(/^"|"$/g, '')).filter(Boolean);
  const exts = win ? ['.cmd', '.exe', '.bat', '.ps1', ''] : [''];
  const P = win ? path.win32 : path.posix;
  for (const d of dirs.slice(0, 200)) for (const e of exts) { const full = P.join(d, name + e); if (has(full)) return full; }
  return '';
}
const homeDir = (env = process.env) => (env && (env.USERPROFILE || env.HOME)) || os.homedir();

function selfTest() {
  const f = [];
  const has = (p) => ['C:\\b\\codex.cmd', '/usr/bin/claude'].includes(p);
  if (findOnPath('codex', { PATH: 'C:\\a;"C:\\b";C:\\c' }, 'win32', has) !== 'C:\\b\\codex.cmd') f.push('windows PATH lookup');
  if (findOnPath('claude', { PATH: '/bin:/usr/bin' }, 'linux', has) !== '/usr/bin/claude') f.push('posix PATH lookup');
  if (findOnPath('codex', { PATH: 'C:\\a' }, 'win32', has) !== '') f.push('missing tool must give an empty string');
  if (findOnPath('co dex & calc', { PATH: 'C:\\b' }, 'win32', () => true) !== '') f.push('unsafe tool name accepted');
  if (findOnPath('codex', {}, 'win32', has) !== '') f.push('empty PATH');
  return f;
}

module.exports = { findOnPath, homeDir, exists, selfTest };
